import {
  type EdgeExecutionContext,
  type MuseEdgeEnv,
  escapeHtml,
  getClientRateKey,
  jsonResponse,
} from "./museEdgeCore";

export interface StoredPinConfig {
  saltHex: string;
  pinHashHex: string;
  secretKeyHex: string;
  updatedAt: string;
}

export interface CloudWorkspacePayload {
  version: string;
  updatedAtMs: number;
  updatedAtIso: string;
  syncNotesToCloud?: boolean;
  accounts: unknown[];
  bridges: unknown[];
  sharedCortex: Record<string, unknown>;
  promptTemplates?: unknown[];
  operatorNotes?: unknown[];
  projectWorkspaces?: unknown[];
  skillVault?: unknown[];
  capabilityLedger?: unknown[];
  obsidianNotes?: unknown[];
}

const PIN_KV_KEY = "security:pin_config";
const WORKSPACE_KV_KEY = "workspace:v5_state";
const DOM_SELECTORS_KV_KEY = "config:muse_dom_selectors";
const AUTH_COOKIE_NAME = "musehub_auth";
const AUTH_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const AUTH_SESSION_MAX_AGE_SEC = 30 * 24 * 60 * 60;
const PBKDF2_ITERATIONS = 100_000;
const MAX_WORKSPACE_BYTES = 750_000;
const PIN_L1_CACHE_TTL_MS = 60_000;
const VERIFIED_TOKEN_L1_TTL_MS = 60_000;

const PIN_RATE_WINDOW_MS = 60_000;
const PIN_RATE_MAX_ATTEMPTS = 8;
const pinAttemptWindowByClient = new Map<string, number[]>();

let memoryPinFallback: StoredPinConfig | null = null;
const pinConfigL1ByKv = new WeakMap<
  object,
  { cfg: StoredPinConfig | null; expiresAt: number }
>();
const verifiedSessionTokenCache = new Map<string, number>();

let memoryWorkspaceFallback: CloudWorkspacePayload | null = null;
let cachedWebCrypto: Crypto | null = null;

async function getWebCrypto(): Promise<Crypto> {
  if (cachedWebCrypto) return cachedWebCrypto;
  if (typeof globalThis.crypto !== "undefined" && globalThis.crypto?.subtle) {
    cachedWebCrypto = globalThis.crypto;
    return cachedWebCrypto;
  }
  const nodeCryptoSpec = "node:" + "crypto";
  const mod = (await import(/* @vite-ignore */ nodeCryptoSpec)) as {
    webcrypto: Crypto;
  };
  cachedWebCrypto = mod.webcrypto;
  return cachedWebCrypto;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim().toLowerCase();
  if (clean.length % 2 !== 0 || !/^[0-9a-f]*$/.test(clean)) {
    return new Uint8Array(0);
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

async function randomHex(byteLen: number): Promise<string> {
  const wc = await getWebCrypto();
  const buf = new Uint8Array(byteLen);
  wc.getRandomValues(buf);
  return bytesToHex(buf);
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function validatePinFormat(rawPin: unknown): {
  valid: boolean;
  cleanPin: string;
  error?: string;
} {
  if (typeof rawPin !== "string") {
    return { valid: false, cleanPin: "", error: "PIN wajib diisi." };
  }
  const clean = rawPin.trim();
  if (clean.length < 4) {
    return {
      valid: false,
      cleanPin: "",
      error: "PIN / Passphrase minimal 4 karakter.",
    };
  }
  if (clean.length > 64) {
    return {
      valid: false,
      cleanPin: "",
      error: "PIN / Passphrase maksimal 64 karakter.",
    };
  }
  return { valid: true, cleanPin: clean };
}

export async function derivePinHashHex(
  pin: string,
  saltHex: string
): Promise<string> {
  const wc = await getWebCrypto();
  const enc = new TextEncoder();
  const keyMaterial = await wc.subtle.importKey(
    "raw",
    enc.encode(pin) as BufferSource,
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const saltBytes = hexToBytes(saltHex);
  const derivedBits = await wc.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: saltBytes as BufferSource,
      iterations: PBKDF2_ITERATIONS,
      hash: "SHA-256",
    },
    keyMaterial,
    256
  );
  return bytesToHex(new Uint8Array(derivedBits));
}

async function signHmacHex(secretKeyHex: string, payload: string): Promise<string> {
  const wc = await getWebCrypto();
  const enc = new TextEncoder();
  const keyBytes = hexToBytes(secretKeyHex);
  const cryptoKey = await wc.subtle.importKey(
    "raw",
    keyBytes as BufferSource,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await wc.subtle.sign(
    "HMAC",
    cryptoKey,
    enc.encode(payload) as BufferSource
  );
  return bytesToHex(new Uint8Array(sig));
}

export async function mintAuthSessionToken(
  secretKeyHex: string,
  nowMs = Date.now()
): Promise<string> {
  const expMs = nowMs + AUTH_SESSION_TTL_MS;
  const payload = `v1.${expMs}`;
  const sigHex = await signHmacHex(secretKeyHex, payload);
  return `${payload}.${sigHex}`;
}

export async function verifyAuthSessionToken(
  token: string,
  secretKeyHex: string,
  nowMs = Date.now()
): Promise<boolean> {
  if (!token || !secretKeyHex) return false;
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "v1") return false;
  const expMs = Number.parseInt(parts[1], 10);
  if (Number.isNaN(expMs) || expMs <= nowMs) return false;

  const cacheKey = `${secretKeyHex.slice(0, 16)}:${token}`;
  const cachedUntil = verifiedSessionTokenCache.get(cacheKey);
  if (cachedUntil && cachedUntil > nowMs) {
    return true;
  }

  const expectedSig = await signHmacHex(secretKeyHex, `v1.${expMs}`);
  const ok = timingSafeEqualHex(parts[2].toLowerCase(), expectedSig.toLowerCase());
  if (ok) {
    if (verifiedSessionTokenCache.size >= 32) {
      const oldest = verifiedSessionTokenCache.keys().next().value;
      if (oldest) verifiedSessionTokenCache.delete(oldest);
    }
    verifiedSessionTokenCache.set(
      cacheKey,
      Math.min(expMs, nowMs + VERIFIED_TOKEN_L1_TTL_MS)
    );
  }
  return ok;
}

function parseCookieHeader(cookieHeader: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(";")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const k = part.slice(0, eq).trim();
    const v = part.slice(eq + 1).trim();
    if (k) out[k] = v;
  }
  return out;
}

function buildAuthSetCookieHeader(
  request: Request,
  token: string,
  maxAgeSec: number
): string {
  const isHttps = new URL(request.url).protocol === "https:";
  const attrs = [
    `${AUTH_COOKIE_NAME}=${token}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAgeSec}`,
  ];
  if (isHttps) attrs.push("Secure");
  return attrs.join("; ");
}

function checkPinBruteForceLimit(clientKey: string): {
  allowed: boolean;
  retryAfterSec: number;
} {
  const now = Date.now();
  const cutoff = now - PIN_RATE_WINDOW_MS;
  const history = (pinAttemptWindowByClient.get(clientKey) ?? []).filter(
    (ts) => ts > cutoff
  );
  if (history.length >= PIN_RATE_MAX_ATTEMPTS) {
    pinAttemptWindowByClient.set(clientKey, history);
    const retryAfterSec = Math.max(
      1,
      Math.ceil((history[0] + PIN_RATE_WINDOW_MS - now) / 1000)
    );
    return { allowed: false, retryAfterSec };
  }
  history.push(now);
  pinAttemptWindowByClient.set(clientKey, history);
  return { allowed: true, retryAfterSec: 0 };
}

function clearPinBruteForceWindow(clientKey: string): void {
  pinAttemptWindowByClient.delete(clientKey);
}

export async function loadPinConfig(
  env: MuseEdgeEnv
): Promise<StoredPinConfig | null> {
  if (env?.MUSEHUB_KV) {
    const now = Date.now();
    const kvObj = env.MUSEHUB_KV as unknown as object;
    const cached = pinConfigL1ByKv.get(kvObj);
    if (cached && cached.expiresAt > now) {
      return cached.cfg;
    }
    try {
      const raw = await env.MUSEHUB_KV.get(PIN_KV_KEY);
      if (!raw) {
        pinConfigL1ByKv.set(kvObj, {
          cfg: null,
          expiresAt: now + PIN_L1_CACHE_TTL_MS,
        });
        return null;
      }
      const parsed = JSON.parse(raw) as Partial<StoredPinConfig>;
      if (
        typeof parsed.saltHex === "string" &&
        typeof parsed.pinHashHex === "string" &&
        typeof parsed.secretKeyHex === "string"
      ) {
        const cfg: StoredPinConfig = {
          saltHex: parsed.saltHex,
          pinHashHex: parsed.pinHashHex,
          secretKeyHex: parsed.secretKeyHex,
          updatedAt: parsed.updatedAt || new Date().toISOString(),
        };
        memoryPinFallback = cfg;
        pinConfigL1ByKv.set(kvObj, {
          cfg,
          expiresAt: now + PIN_L1_CACHE_TTL_MS,
        });
        return cfg;
      }
      pinConfigL1ByKv.set(kvObj, {
        cfg: null,
        expiresAt: now + PIN_L1_CACHE_TTL_MS,
      });
      return null;
    } catch {
      // Fallback to isolate memory if KV read fails transiently
    }
  }
  return memoryPinFallback;
}

export async function savePinConfig(
  env: MuseEdgeEnv,
  cfg: StoredPinConfig | null
): Promise<void> {
  memoryPinFallback = cfg;
  verifiedSessionTokenCache.clear();
  if (env?.MUSEHUB_KV) {
    const kvObj = env.MUSEHUB_KV as unknown as object;
    pinConfigL1ByKv.set(kvObj, {
      cfg,
      expiresAt: Date.now() + PIN_L1_CACHE_TTL_MS,
    });
    if (!cfg) {
      await env.MUSEHUB_KV.delete(PIN_KV_KEY);
    } else {
      await env.MUSEHUB_KV.put(PIN_KV_KEY, JSON.stringify(cfg));
    }
  }
}

export async function getEdgeAuthStatus(ctx: EdgeExecutionContext): Promise<{
  pinConfigured: boolean;
  authenticated: boolean;
  updatedAt?: string;
}> {
  const cfg = await loadPinConfig(ctx.env);
  if (!cfg) {
    return { pinConfigured: false, authenticated: true };
  }
  const cookies = parseCookieHeader(ctx.request.headers.get("cookie"));
  const token = cookies[AUTH_COOKIE_NAME] ?? "";
  const valid = await verifyAuthSessionToken(token, cfg.secretKeyHex);
  return {
    pinConfigured: true,
    authenticated: valid,
    updatedAt: cfg.updatedAt,
  };
}

export async function requireEdgeAuth(
  ctx: EdgeExecutionContext,
  mode: "json" | "html" = "json"
): Promise<Response | null> {
  const status = await getEdgeAuthStatus(ctx);
  if (!status.pinConfigured || status.authenticated) {
    return null;
  }
  if (mode === "html") {
    return new Response(
      `<!doctype html><html lang="id"><body style="margin:0;background:#090B10;color:#e4e4e7;font-family:sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:24px"><div style="max-width:420px;background:#18181b;border:1px solid rgba(255,255,255,0.12);border-radius:12px;padding:24px;text-align:center"><h3 style="margin:0 0 8px 0;font-size:16px">Sesi Kontainer Terkunci PIN</h3><p style="margin:0;font-size:13px;color:#a1a1aa;line-height:1.6">Buka kunci PIN operator pada layar utama ${escapeHtml(
        "MuseHub Studio"
      )} terlebih dahulu untuk mengakses kontainer akun ini.</p></div></body></html>`,
      {
        status: 401,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
        },
      }
    );
  }
  return jsonResponse(
    {
      error: "Akses terkunci. Silakan masukkan PIN keamanan MuseHub Studio.",
      code: "PIN_LOCKED",
    },
    401
  );
}

export async function handleAuthStatusGet(
  ctx: EdgeExecutionContext
): Promise<Response> {
  const status = await getEdgeAuthStatus(ctx);
  return jsonResponse({
    ok: true,
    pinConfigured: status.pinConfigured,
    authenticated: status.authenticated,
    updatedAt: status.updatedAt ?? null,
    kvBound: Boolean(ctx.env?.MUSEHUB_KV),
  });
}

export async function handleSetupFirstPinPost(
  ctx: EdgeExecutionContext
): Promise<Response> {
  if (ctx.request.headers.get("x-requested-with") !== "MuseHub") {
    return jsonResponse({ error: "Header keamanan tidak valid." }, 403);
  }
  const existing = await loadPinConfig(ctx.env);
  if (existing) {
    return jsonResponse(
      {
        error:
          "PIN keamanan sudah pernah diatur. Gunakan menu Pengaturan untuk mengubah PIN.",
        code: "ALREADY_CONFIGURED",
      },
      409
    );
  }

  let body: { pin?: string } = {};
  try {
    body = (await ctx.request.json()) as { pin?: string };
  } catch {
    return jsonResponse({ error: "Payload JSON tidak valid." }, 400);
  }

  const check = validatePinFormat(body.pin);
  if (!check.valid) {
    return jsonResponse({ error: check.error, code: "INVALID_PIN" }, 400);
  }

  const saltHex = await randomHex(16);
  const secretKeyHex = await randomHex(32);
  const pinHashHex = await derivePinHashHex(check.cleanPin, saltHex);
  const cfg: StoredPinConfig = {
    saltHex,
    pinHashHex,
    secretKeyHex,
    updatedAt: new Date().toISOString(),
  };

  await savePinConfig(ctx.env, cfg);
  const token = await mintAuthSessionToken(secretKeyHex);

  return jsonResponse(
    {
      ok: true,
      pinConfigured: true,
      authenticated: true,
      updatedAt: cfg.updatedAt,
    },
    200,
    {
      "Set-Cookie": buildAuthSetCookieHeader(
        ctx.request,
        token,
        AUTH_SESSION_MAX_AGE_SEC
      ),
    }
  );
}

export async function handleVerifyPinPost(
  ctx: EdgeExecutionContext
): Promise<Response> {
  if (ctx.request.headers.get("x-requested-with") !== "MuseHub") {
    return jsonResponse({ error: "Header keamanan tidak valid." }, 403);
  }

  const clientKey = getClientRateKey(ctx.request);
  const rate = checkPinBruteForceLimit(clientKey);
  if (!rate.allowed) {
    return jsonResponse(
      {
        error: `Terlalu banyak percobaan PIN gagal. Coba lagi dalam ${rate.retryAfterSec} detik.`,
        code: "TOO_MANY_ATTEMPTS",
      },
      429,
      { "Retry-After": String(rate.retryAfterSec) }
    );
  }

  const cfg = await loadPinConfig(ctx.env);
  if (!cfg) {
    return jsonResponse({
      ok: true,
      pinConfigured: false,
      authenticated: true,
    });
  }

  let body: { pin?: string } = {};
  try {
    body = (await ctx.request.json()) as { pin?: string };
  } catch {
    return jsonResponse({ error: "Payload JSON tidak valid." }, 400);
  }

  const candidatePin = typeof body.pin === "string" ? body.pin.trim() : "";
  if (!candidatePin) {
    return jsonResponse({ error: "Masukkan PIN keamanan Anda." }, 400);
  }

  const candidateHash = await derivePinHashHex(candidatePin, cfg.saltHex);
  if (!timingSafeEqualHex(candidateHash, cfg.pinHashHex)) {
    return jsonResponse(
      { error: "PIN yang dimasukkan salah.", code: "WRONG_PIN" },
      401
    );
  }

  clearPinBruteForceWindow(clientKey);
  const token = await mintAuthSessionToken(cfg.secretKeyHex);
  return jsonResponse(
    {
      ok: true,
      pinConfigured: true,
      authenticated: true,
    },
    200,
    {
      "Set-Cookie": buildAuthSetCookieHeader(
        ctx.request,
        token,
        AUTH_SESSION_MAX_AGE_SEC
      ),
    }
  );
}

export async function handleChangeOrRemovePinPost(
  ctx: EdgeExecutionContext
): Promise<Response> {
  if (ctx.request.headers.get("x-requested-with") !== "MuseHub") {
    return jsonResponse({ error: "Header keamanan tidak valid." }, 403);
  }

  const clientKey = getClientRateKey(ctx.request);
  const rate = checkPinBruteForceLimit(clientKey);
  if (!rate.allowed) {
    return jsonResponse(
      {
        error: `Terlalu banyak percobaan PIN. Coba lagi dalam ${rate.retryAfterSec} detik.`,
      },
      429,
      { "Retry-After": String(rate.retryAfterSec) }
    );
  }

  let body: {
    currentPin?: string;
    newPin?: string;
    action?: "change" | "remove";
  } = {};
  try {
    body = (await ctx.request.json()) as typeof body;
  } catch {
    return jsonResponse({ error: "Payload JSON tidak valid." }, 400);
  }

  const existing = await loadPinConfig(ctx.env);
  if (existing) {
    const cur = typeof body.currentPin === "string" ? body.currentPin.trim() : "";
    if (!cur) {
      return jsonResponse({ error: "PIN saat ini wajib diisi." }, 400);
    }
    const curHash = await derivePinHashHex(cur, existing.saltHex);
    if (!timingSafeEqualHex(curHash, existing.pinHashHex)) {
      return jsonResponse({ error: "PIN saat ini tidak sesuai." }, 401);
    }
  }

  clearPinBruteForceWindow(clientKey);

  if (body.action === "remove") {
    await savePinConfig(ctx.env, null);
    return jsonResponse(
      {
        ok: true,
        pinConfigured: false,
        authenticated: true,
      },
      200,
      {
        "Set-Cookie": buildAuthSetCookieHeader(ctx.request, "", 0),
      }
    );
  }

  const check = validatePinFormat(body.newPin);
  if (!check.valid) {
    return jsonResponse({ error: check.error }, 400);
  }

  const saltHex = await randomHex(16);
  const secretKeyHex = await randomHex(32);
  const pinHashHex = await derivePinHashHex(check.cleanPin, saltHex);
  const nextCfg: StoredPinConfig = {
    saltHex,
    pinHashHex,
    secretKeyHex,
    updatedAt: new Date().toISOString(),
  };

  await savePinConfig(ctx.env, nextCfg);
  const token = await mintAuthSessionToken(secretKeyHex);

  return jsonResponse(
    {
      ok: true,
      pinConfigured: true,
      authenticated: true,
      updatedAt: nextCfg.updatedAt,
    },
    200,
    {
      "Set-Cookie": buildAuthSetCookieHeader(
        ctx.request,
        token,
        AUTH_SESSION_MAX_AGE_SEC
      ),
    }
  );
}

export async function handleLogoutPinPost(
  ctx: EdgeExecutionContext
): Promise<Response> {
  if (ctx.request.headers.get("x-requested-with") !== "MuseHub") {
    return jsonResponse({ error: "Header keamanan tidak valid." }, 403);
  }
  const cfg = await loadPinConfig(ctx.env);
  return jsonResponse(
    {
      ok: true,
      pinConfigured: Boolean(cfg),
      authenticated: !cfg,
    },
    200,
    {
      "Set-Cookie": buildAuthSetCookieHeader(ctx.request, "", 0),
    }
  );
}

async function loadExistingWorkspaceSnapshot(
  env: MuseEdgeEnv
): Promise<CloudWorkspacePayload | null> {
  if (env?.MUSEHUB_KV) {
    try {
      const raw = await env.MUSEHUB_KV.get(WORKSPACE_KV_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as CloudWorkspacePayload;
        memoryWorkspaceFallback = parsed;
        return parsed;
      }
    } catch {
      return memoryWorkspaceFallback;
    }
    return null;
  }
  return memoryWorkspaceFallback;
}

export async function handleCloudWorkspaceSyncGet(
  ctx: EdgeExecutionContext
): Promise<Response> {
  const denied = await requireEdgeAuth(ctx, "json");
  if (denied) return denied;

  const snapshot = await loadExistingWorkspaceSnapshot(ctx.env);
  let domSelectors: Record<string, unknown> | null = null;
  if (ctx.env?.MUSEHUB_KV) {
    try {
      const rawSelectors = await ctx.env.MUSEHUB_KV.get(DOM_SELECTORS_KV_KEY);
      if (rawSelectors) {
        const parsedSelectors = JSON.parse(rawSelectors) as unknown;
        if (parsedSelectors && typeof parsedSelectors === "object" && !Array.isArray(parsedSelectors)) {
          domSelectors = parsedSelectors as Record<string, unknown>;
        }
      }
    } catch {
      domSelectors = null;
    }
  }

  return jsonResponse({
    ok: true,
    kvBound: Boolean(ctx.env?.MUSEHUB_KV),
    hasSnapshot: Boolean(snapshot),
    snapshot,
    ...(domSelectors ? { domSelectors } : {}),
  });
}

export async function handleCloudWorkspaceSyncPost(
  ctx: EdgeExecutionContext
): Promise<Response> {
  if (ctx.request.headers.get("x-requested-with") !== "MuseHub") {
    return jsonResponse({ error: "Header keamanan tidak valid." }, 403);
  }
  const denied = await requireEdgeAuth(ctx, "json");
  if (denied) return denied;

  const rawText = await ctx.request.text();
  if (rawText.length > MAX_WORKSPACE_BYTES) {
    return jsonResponse(
      { error: "Ukuran snapshot ruang kerja melebihi batas aman KV (750 KB)." },
      413
    );
  }

  let parsed: Partial<CloudWorkspacePayload>;
  try {
    parsed = JSON.parse(rawText) as Partial<CloudWorkspacePayload>;
  } catch {
    return jsonResponse({ error: "Payload JSON tidak valid." }, 400);
  }

  if (
    !Array.isArray(parsed.accounts) ||
    !Array.isArray(parsed.bridges) ||
    !parsed.sharedCortex ||
    typeof parsed.sharedCortex !== "object"
  ) {
    return jsonResponse(
      { error: "Struktur snapshot Cloud Sync tidak lengkap." },
      400
    );
  }

  // Field-Level Preservation: keep v1.3.0 fields from KV when legacy clients (e.g. Web v5.3.5) omit them
  const existingSnapshot = await loadExistingWorkspaceSnapshot(ctx.env);
  const nowMs = Date.now();
  const payload: CloudWorkspacePayload = {
    version:
      typeof parsed.version === "string" && parsed.version.trim().length > 0
        ? parsed.version.trim().slice(0, 16)
        : "5.4",
    updatedAtMs:
      typeof parsed.updatedAtMs === "number" && parsed.updatedAtMs > 0
        ? parsed.updatedAtMs
        : nowMs,
    updatedAtIso: new Date(nowMs).toISOString(),
    syncNotesToCloud: Boolean(parsed.syncNotesToCloud),
    accounts: parsed.accounts.slice(0, 50),
    bridges: parsed.bridges.slice(0, 50),
    sharedCortex: parsed.sharedCortex,
    promptTemplates:
      parsed.promptTemplates === undefined
        ? existingSnapshot?.promptTemplates
        : Array.isArray(parsed.promptTemplates)
          ? parsed.promptTemplates.slice(0, 60)
          : existingSnapshot?.promptTemplates,
    operatorNotes:
      parsed.syncNotesToCloud && Array.isArray(parsed.operatorNotes)
        ? parsed.operatorNotes.slice(0, 200)
        : undefined,
    projectWorkspaces:
      parsed.projectWorkspaces === undefined
        ? existingSnapshot?.projectWorkspaces
        : Array.isArray(parsed.projectWorkspaces)
          ? parsed.projectWorkspaces.slice(0, 100)
          : existingSnapshot?.projectWorkspaces,
    skillVault:
      parsed.skillVault === undefined
        ? existingSnapshot?.skillVault
        : Array.isArray(parsed.skillVault)
          ? parsed.skillVault.slice(0, 300)
          : existingSnapshot?.skillVault,
    capabilityLedger:
      parsed.capabilityLedger === undefined
        ? existingSnapshot?.capabilityLedger
        : Array.isArray(parsed.capabilityLedger)
          ? parsed.capabilityLedger.slice(0, 200)
          : existingSnapshot?.capabilityLedger,
    obsidianNotes:
      parsed.obsidianNotes === undefined
        ? existingSnapshot?.obsidianNotes
        : Array.isArray(parsed.obsidianNotes)
          ? parsed.obsidianNotes.slice(0, 300)
          : existingSnapshot?.obsidianNotes,
  };

  const serializedPayload = JSON.stringify(payload);
  if (serializedPayload.length > MAX_WORKSPACE_BYTES) {
    return jsonResponse(
      { error: "Ukuran gabungan snapshot ruang kerja melebihi batas aman KV (750 KB)." },
      413
    );
  }

  memoryWorkspaceFallback = payload;
  if (ctx.env?.MUSEHUB_KV) {
    await ctx.env.MUSEHUB_KV.put(WORKSPACE_KV_KEY, serializedPayload);
  }

  return jsonResponse({
    ok: true,
    kvBound: Boolean(ctx.env?.MUSEHUB_KV),
    updatedAtMs: payload.updatedAtMs,
    updatedAtIso: payload.updatedAtIso,
  });
}
