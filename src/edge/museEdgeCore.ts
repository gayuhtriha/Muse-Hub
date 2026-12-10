import {
  ALLOWED_GATEWAY_ORIGINS,
  type GatewaySite,
  buildContainerGatewayPath,
  buildContainerStoragePrefix,
  getCookieDomainNamespacePrefix,
  getGatewayOriginForSite,
  isAuthMetaHatchSessionUrl,
  isPassiveAymhDiscoveryUrl,
  isValidContainerId,
  normalizeAllowedGatewaySite,
  parseGatewaySiteParam,
  resolveSafeGatewayTarget,
} from "../utils/museBrowserLogic";

export interface MuseKvNamespace {
  get(key: string): Promise<string | null>;
  put(
    key: string,
    value: string,
    options?: { expirationTtl?: number }
  ): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface MuseEdgeEnv {
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  MUSEHUB_KV?: MuseKvNamespace;
}

export interface EdgeExecutionContext {
  request: Request;
  env: MuseEdgeEnv;
  params?: Record<string, string | string[]>;
  waitUntil?: (promise: Promise<unknown>) => void;
}

export interface AccountPayload {
  id: string;
  name: string;
  handle: string;
  role: string;
  systemPrompt: string;
  memoryContext: string;
}

export interface HistoryTurn {
  senderLabel: string;
  role: "user" | "assistant" | "bridge";
  content: string;
}

interface CfHtmlRewriterElement {
  getAttribute(name: string): string | null;
  prepend(content: string, options?: { html?: boolean }): void;
  remove(): void;
}

interface CfHtmlRewriter {
  on(
    selector: string,
    handlers: { element?: (el: CfHtmlRewriterElement) => void }
  ): CfHtmlRewriter;
  transform(response: Response): Response;
}

interface CfCacheStorage {
  default?: {
    match(request: Request): Promise<Response | undefined>;
    put(request: Request, response: Response): Promise<void>;
  };
}

export const MAX_CONTAINERS = 50;
export const MAX_COOKIES_PER_CONTAINER = 80;
export const MAX_COOKIE_VALUE_LEN = 4096;
export const COOKIE_KV_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days
export const COOKIE_L1_CACHE_TTL_MS = 25_000;
export const MIRROR_COOKIE_MAX_CHARS = 3400;
export const MIRROR_KV_EVENTUAL_WINDOW_MS = 60_000;
export const MAX_PROMPT_CHARS = 6000;
export const MAX_PERSONA_CHARS = 3000;
export const MAX_MEMORY_CHARS = 6000;
export const AI_RATE_WINDOW_MS = 60_000;
export const AI_RATE_MAX_REQUESTS = 20;
const MAX_TRACKED_CLIENTS = 128;

export const BLOCKED_RESPONSE_HEADERS = new Set([
  "x-frame-options",
  "content-security-policy",
  "content-security-policy-report-only",
  "cross-origin-opener-policy",
  "cross-origin-embedder-policy",
  "cross-origin-resource-policy",
  "permissions-policy",
  "document-policy",
  "set-cookie",
  "content-encoding",
  "content-length",
  "transfer-encoding",
  "connection",
  "strict-transport-security",
]);

interface VersionedCookieJarEntry {
  jar: Record<string, string>;
  updatedAt: number;
  existsInKv?: boolean;
  cachedUntil?: number;
}

const memoryCookieFallback = new Map<string, VersionedCookieJarEntry>();
const kvCookieL1Cache = new WeakMap<
  object,
  Map<string, VersionedCookieJarEntry>
>();
const aiRateWindowByClient = new Map<string, number[]>();

function getKvScopedL1Map(
  kv: MuseKvNamespace
): Map<string, VersionedCookieJarEntry> {
  const obj = kv as unknown as object;
  let m = kvCookieL1Cache.get(obj);
  if (!m) {
    m = new Map<string, VersionedCookieJarEntry>();
    kvCookieL1Cache.set(obj, m);
  }
  return m;
}

function cookieKvKey(containerId: string): string {
  return `cookies:${containerId}`;
}

export function containerMirrorCookieName(containerId: string): string {
  return `__mh_jar_${containerId}`;
}

function encodeBase64UrlUtf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function decodeBase64UrlUtf8(encoded: string): string | null {
  try {
    const base64 = encoded.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

export function splitFoldedSetCookieHeader(folded: string): string[] {
  if (!folded || !folded.trim()) return [];
  return folded
    .split(/,(?=\s*[!#$%&'*+\-.^_`|~0-9A-Za-z]+=)/g)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function extractSetCookieHeaders(headers: Headers): string[] {
  const withGetSetCookie = headers as Headers & {
    getSetCookie?: () => string[];
  };
  if (typeof withGetSetCookie.getSetCookie === "function") {
    const list = withGetSetCookie.getSetCookie();
    if (Array.isArray(list) && list.length > 0) {
      return list.flatMap((entry) => splitFoldedSetCookieHeader(entry));
    }
  }
  const raw = headers.get("set-cookie");
  return raw ? splitFoldedSetCookieHeader(raw) : [];
}

export function sanitizeCookieRecord(
  raw: unknown
): Record<string, string> {
  const clean: Record<string, string> = {};
  if (!raw || typeof raw !== "object") return clean;
  let count = 0;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= MAX_COOKIES_PER_CONTAINER) break;
    if (
      typeof k !== "string" ||
      k === "__v" ||
      k === "__proto__" ||
      k === "constructor" ||
      !k.trim() ||
      k.length > 300 ||
      /[;\r\n=]/.test(k)
    ) {
      continue;
    }
    if (
      typeof v !== "string" ||
      !v ||
      v.length > MAX_COOKIE_VALUE_LEN ||
      /[\r\n]/.test(v)
    ) {
      continue;
    }
    clean[k.trim()] = v;
    count += 1;
  }
  return clean;
}

function parseStoredKvCookieRecord(rawText: string): VersionedCookieJarEntry {
  const parsed = JSON.parse(rawText) as Record<string, unknown>;
  if (
    parsed &&
    typeof parsed === "object" &&
    parsed.__v === 2 &&
    parsed.cookies &&
    typeof parsed.cookies === "object"
  ) {
    return {
      jar: sanitizeCookieRecord(parsed.cookies),
      updatedAt:
        typeof parsed.updatedAt === "number" && Number.isFinite(parsed.updatedAt)
          ? parsed.updatedAt
          : 0,
    };
  }
  return {
    jar: sanitizeCookieRecord(parsed),
    updatedAt: 0,
  };
}

async function loadVersionedContainerCookieJar(
  env: MuseEdgeEnv,
  containerId: string
): Promise<{ jar: Record<string, string>; updatedAt: number; existsInKv: boolean }> {
  if (!isValidContainerId(containerId)) {
    return { jar: {}, updatedAt: 0, existsInKv: false };
  }
  if (env.MUSEHUB_KV) {
    const now = Date.now();
    const l1Map = getKvScopedL1Map(env.MUSEHUB_KV);
    const l1Entry = l1Map.get(containerId);
    if (l1Entry && l1Entry.cachedUntil && l1Entry.cachedUntil > now) {
      return {
        jar: { ...l1Entry.jar },
        updatedAt: l1Entry.updatedAt,
        existsInKv: Boolean(l1Entry.existsInKv),
      };
    }

    try {
      const raw = await env.MUSEHUB_KV.get(cookieKvKey(containerId));
      if (raw) {
        const kvEntry = parseStoredKvCookieRecord(raw);
        if (
          l1Entry &&
          l1Entry.updatedAt > kvEntry.updatedAt &&
          now - l1Entry.updatedAt <= MIRROR_KV_EVENTUAL_WINDOW_MS
        ) {
          l1Entry.cachedUntil = now + COOKIE_L1_CACHE_TTL_MS;
          return {
            jar: { ...l1Entry.jar },
            updatedAt: l1Entry.updatedAt,
            existsInKv: true,
          };
        }
        const stored: VersionedCookieJarEntry = {
          jar: kvEntry.jar,
          updatedAt: kvEntry.updatedAt,
          existsInKv: true,
          cachedUntil: now + COOKIE_L1_CACHE_TTL_MS,
        };
        l1Map.set(containerId, stored);
        memoryCookieFallback.set(containerId, stored);
        return {
          jar: { ...kvEntry.jar },
          updatedAt: kvEntry.updatedAt,
          existsInKv: true,
        };
      }
      l1Map.set(containerId, {
        jar: {},
        updatedAt: 0,
        existsInKv: false,
        cachedUntil: now + 5_000,
      });
      return { jar: {}, updatedAt: 0, existsInKv: false };
    } catch {
      // Fall back to isolate memory store
    }
  }
  const mem = memoryCookieFallback.get(containerId);
  if (mem) {
    return {
      jar: { ...mem.jar },
      updatedAt: mem.updatedAt,
      existsInKv: false,
    };
  }
  return { jar: {}, updatedAt: 0, existsInKv: false };
}

export async function loadContainerCookieJar(
  env: MuseEdgeEnv,
  containerId: string
): Promise<Record<string, string>> {
  const res = await loadVersionedContainerCookieJar(env, containerId);
  return res.jar;
}

export async function saveContainerCookieJar(
  env: MuseEdgeEnv,
  containerId: string,
  jar: Record<string, string>,
  nowMs = Date.now()
): Promise<number> {
  if (!isValidContainerId(containerId)) return nowMs;
  const clean = sanitizeCookieRecord(jar);
  const entries = Object.keys(clean);

  if (entries.length === 0) {
    memoryCookieFallback.delete(containerId);
    if (env.MUSEHUB_KV) {
      getKvScopedL1Map(env.MUSEHUB_KV).delete(containerId);
      await env.MUSEHUB_KV.delete(cookieKvKey(containerId)).catch(() => {});
    }
    return nowMs;
  }

  if (
    !memoryCookieFallback.has(containerId) &&
    memoryCookieFallback.size >= MAX_CONTAINERS
  ) {
    const oldest = memoryCookieFallback.keys().next().value;
    if (oldest) memoryCookieFallback.delete(oldest);
  }
  const entry: VersionedCookieJarEntry = {
    jar: clean,
    updatedAt: nowMs,
    existsInKv: Boolean(env.MUSEHUB_KV),
    cachedUntil: nowMs + COOKIE_L1_CACHE_TTL_MS,
  };
  memoryCookieFallback.set(containerId, entry);

  if (env.MUSEHUB_KV) {
    getKvScopedL1Map(env.MUSEHUB_KV).set(containerId, entry);
    await env.MUSEHUB_KV.put(
      cookieKvKey(containerId),
      JSON.stringify({
        __v: 2,
        updatedAt: nowMs,
        cookies: clean,
      }),
      { expirationTtl: COOKIE_KV_TTL_SECONDS }
    ).catch(() => {});
  }
  return nowMs;
}

export async function clearContainerCookieJar(
  env: MuseEdgeEnv,
  containerId: string
): Promise<void> {
  if (!isValidContainerId(containerId)) return;
  memoryCookieFallback.delete(containerId);
  if (env.MUSEHUB_KV) {
    getKvScopedL1Map(env.MUSEHUB_KV).delete(containerId);
    await env.MUSEHUB_KV.delete(cookieKvKey(containerId)).catch(() => {});
  }
}

export function buildContainerJarMirrorCookieHeader(
  request: Request,
  containerId: string,
  jar: Record<string, string>,
  updatedAt = Date.now()
): string | null {
  if (!isValidContainerId(containerId)) return null;
  const clean = sanitizeCookieRecord(jar);
  const keys = Object.keys(clean);
  if (keys.length === 0) {
    return buildClearContainerJarMirrorCookieHeader(request, containerId);
  }

  const encoded = `v1.${encodeBase64UrlUtf8(
    JSON.stringify({ t: updatedAt, c: clean })
  )}`;
  if (encoded.length > MIRROR_COOKIE_MAX_CHARS) {
    return null;
  }

  const isHttps = new URL(request.url).protocol === "https:";
  const attrs = [
    `${containerMirrorCookieName(containerId)}=${encoded}`,
    `Path=/muse-web/${containerId}`,
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${COOKIE_KV_TTL_SECONDS}`,
  ];
  if (isHttps) attrs.push("Secure");
  return attrs.join("; ");
}

export function buildClearContainerJarMirrorCookieHeader(
  request: Request,
  containerId: string
): string {
  const isHttps = new URL(request.url).protocol === "https:";
  const attrs = [
    `${containerMirrorCookieName(containerId)}=`,
    `Path=/muse-web/${containerId}`,
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=0",
  ];
  if (isHttps) attrs.push("Secure");
  return attrs.join("; ");
}

export function parseContainerJarMirrorFromRequest(
  request: Request,
  containerId: string
): VersionedCookieJarEntry | null {
  if (!isValidContainerId(containerId)) return null;
  const rawCookie = request.headers.get("cookie");
  if (!rawCookie) return null;
  const targetName = containerMirrorCookieName(containerId);

  for (const segment of rawCookie.split(";")) {
    const eq = segment.indexOf("=");
    if (eq <= 0) continue;
    const name = segment.slice(0, eq).trim();
    if (name !== targetName) continue;
    const val = segment.slice(eq + 1).trim();
    if (!val.startsWith("v1.")) return null;
    const decoded = decodeBase64UrlUtf8(val.slice(3));
    if (!decoded) return null;
    try {
      const parsed = JSON.parse(decoded) as {
        t?: unknown;
        c?: unknown;
      };
      const jar = sanitizeCookieRecord(parsed?.c);
      const updatedAt =
        typeof parsed?.t === "number" && Number.isFinite(parsed.t)
          ? parsed.t
          : 0;
      if (Object.keys(jar).length === 0) return null;
      return { jar, updatedAt };
    } catch {
      return null;
    }
  }
  return null;
}

export async function readContainerCookieJarWithRequestMirror(
  env: MuseEdgeEnv,
  containerId: string,
  request?: Request,
  nowMs = Date.now()
): Promise<{ jar: Record<string, string>; staleMirrorDetected: boolean }> {
  const kvLoaded = await loadVersionedContainerCookieJar(env, containerId);
  if (!request) {
    return { jar: kvLoaded.jar, staleMirrorDetected: false };
  }

  const mirror = parseContainerJarMirrorFromRequest(request, containerId);
  if (!mirror) {
    return { jar: kvLoaded.jar, staleMirrorDetected: false };
  }

  if (kvLoaded.existsInKv || Object.keys(kvLoaded.jar).length > 0) {
    if (mirror.updatedAt >= kvLoaded.updatedAt) {
      return { jar: mirror.jar, staleMirrorDetected: false };
    }
    return { jar: kvLoaded.jar, staleMirrorDetected: false };
  }

  if (
    !env.MUSEHUB_KV ||
    (mirror.updatedAt > 0 &&
      Math.abs(nowMs - mirror.updatedAt) <= MIRROR_KV_EVENTUAL_WINDOW_MS)
  ) {
    return { jar: mirror.jar, staleMirrorDetected: false };
  }

  return { jar: {}, staleMirrorDetected: true };
}

export function applyUpstreamSetCookiesToJar(
  existingJar: Record<string, string>,
  setCookieHeaders: string[],
  site: GatewaySite = "muse.ai"
): { jar: Record<string, string>; mutated: boolean } {
  if (!setCookieHeaders || setCookieHeaders.length === 0) {
    return { jar: existingJar, mutated: false };
  }
  const nsPrefix = getCookieDomainNamespacePrefix(site);
  const normalizedHeaders = setCookieHeaders.flatMap((h) =>
    splitFoldedSetCookieHeader(h)
  );
  const nextJar: Record<string, string> = { ...existingJar };
  let mutated = false;

  for (const rawHeader of normalizedHeaders) {
    const parts = rawHeader.split(";");
    const firstPair = parts[0]?.trim() ?? "";
    const eqIdx = firstPair.indexOf("=");
    if (eqIdx <= 0) continue;

    const cookieName = firstPair.slice(0, eqIdx).trim();
    const cookieVal = firstPair.slice(eqIdx + 1).trim();
    if (
      !cookieName ||
      cookieName.length > 256 ||
      cookieName.startsWith("@") ||
      /[;\r\n=]/.test(cookieName) ||
      cookieVal.length > MAX_COOKIE_VALUE_LEN ||
      /[\r\n]/.test(cookieVal)
    ) {
      continue;
    }

    const storageKey = `${nsPrefix}${cookieName}`;
    const lowerAttrs = rawHeader.toLowerCase();
    const expiredByDate =
      lowerAttrs.includes("expires=") && lowerAttrs.includes("1970");
    if (
      cookieVal === "" ||
      lowerAttrs.includes("max-age=0") ||
      lowerAttrs.includes("max-age=-") ||
      expiredByDate
    ) {
      if (Object.prototype.hasOwnProperty.call(nextJar, storageKey)) {
        delete nextJar[storageKey];
        mutated = true;
      }
      continue;
    }

    const keys = Object.keys(nextJar);
    if (
      !Object.prototype.hasOwnProperty.call(nextJar, storageKey) &&
      keys.length >= MAX_COOKIES_PER_CONTAINER
    ) {
      delete nextJar[keys[0]];
    }
    if (nextJar[storageKey] !== cookieVal) {
      nextJar[storageKey] = cookieVal;
      mutated = true;
    }
  }

  return { jar: nextJar, mutated };
}

export function serializeCookieJarHeader(
  jar: Record<string, string>,
  site: GatewaySite = "muse.ai"
): string {
  const normalizedSite = normalizeAllowedGatewaySite(site) ?? "muse.ai";
  const nsPrefix = getCookieDomainNamespacePrefix(normalizedSite);
  const isSubdomainOfMuse =
    normalizedSite !== "muse.ai" && normalizedSite.endsWith(".muse.ai");
  const pairs: string[] = [];

  for (const [k, v] of Object.entries(jar)) {
    if (!k || !v) continue;
    if (nsPrefix === "") {
      if (k.startsWith("@")) continue;
      if (
        isSubdomainOfMuse &&
        (k.startsWith("hatch_native_auth_") || k.startsWith("__Host-"))
      ) {
        continue;
      }
      pairs.push(`${k}=${v}`);
    } else if (k.startsWith(nsPrefix)) {
      const cleanName = k.slice(nsPrefix.length);
      if (cleanName) {
        pairs.push(`${cleanName}=${v}`);
      }
    }
  }
  return pairs.join("; ");
}

export function buildUpstreamGatewayHeaders(
  request: Request,
  site: GatewaySite,
  subPath: string,
  cleanPathAndSearch: string,
  serializedCookies: string
): Headers {
  const normalizedSite = normalizeAllowedGatewaySite(site) ?? "muse.ai";
  const isMuseSubdomain =
    normalizedSite !== "muse.ai" && normalizedSite.endsWith(".muse.ai");
  const isMetaAuthBroker =
    normalizedSite === "auth.meta.com" || normalizedSite === "agent.meta.ai";
  const isMuseAiBackend =
    normalizedSite === "museai.com" || normalizedSite.endsWith(".museai.com");

  const canonicalPageOrigin =
    normalizedSite === "musechat.ai"
      ? ALLOWED_GATEWAY_ORIGINS["musechat.ai"]
      : ALLOWED_GATEWAY_ORIGINS["muse.ai"];

  const method = request.method.toUpperCase();
  const incomingAccept = request.headers.get("accept") || "";
  const incomingMode = (request.headers.get("sec-fetch-mode") || "")
    .trim()
    .toLowerCase();
  const incomingDest = (request.headers.get("sec-fetch-dest") || "")
    .trim()
    .toLowerCase();

  if (isMetaAuthBroker) {
    const brokerHeaders = new Headers({
      "User-Agent":
        request.headers.get("user-agent") ||
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      Accept:
        "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "Accept-Language":
        request.headers.get("accept-language") ||
        "id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7",
      Referer: `${canonicalPageOrigin}/`,
      "Sec-Fetch-Site": "cross-site",
      "Sec-Fetch-Mode": "navigate",
      "Sec-Fetch-Dest": "document",
    });
    if (method !== "GET" && method !== "HEAD") {
      brokerHeaders.set("Origin", canonicalPageOrigin);
    }
    const ct = request.headers.get("content-type");
    if (ct) {
      brokerHeaders.set("Content-Type", ct);
    }
    request.headers.forEach((rawVal, rawKey) => {
      if (rawKey.toLowerCase().startsWith("sec-ch-")) {
        brokerHeaders.set(rawKey, rawVal);
      }
    });
    if (serializedCookies) {
      brokerHeaders.set("Cookie", serializedCookies);
    }
    return brokerHeaders;
  }

  const isApiOrRsc =
    normalizedSite === "api.muse.ai" ||
    isMuseAiBackend ||
    subPath.startsWith("/api/") ||
    request.headers.has("rsc") ||
    cleanPathAndSearch.includes("_rsc=");

  const isDocumentNavigation =
    (method === "GET" || method === "HEAD") &&
    !isApiOrRsc &&
    (incomingMode === "navigate" ||
      incomingDest === "document" ||
      incomingDest === "iframe" ||
      incomingAccept.includes("text/html"));

  const forwardHeaders = new Headers({
    "User-Agent":
      request.headers.get("user-agent") ||
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    Accept:
      incomingAccept ||
      (isApiOrRsc
        ? "*/*"
        : "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"),
    "Accept-Language":
      request.headers.get("accept-language") ||
      "id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7",
    Referer: `${canonicalPageOrigin}/`,
  });

  if (isDocumentNavigation) {
    forwardHeaders.set(
      "Sec-Fetch-Site",
      isMuseSubdomain ? "same-site" : "same-origin"
    );
    forwardHeaders.set("Sec-Fetch-Mode", "navigate");
    forwardHeaders.set("Sec-Fetch-Dest", "document");
    if (request.headers.get("sec-fetch-user") === "?1") {
      forwardHeaders.set("Sec-Fetch-User", "?1");
    }
  } else if (isMuseSubdomain || isMuseAiBackend) {
    forwardHeaders.set("Origin", canonicalPageOrigin);
    forwardHeaders.set(
      "Sec-Fetch-Site",
      isMuseAiBackend ? "cross-site" : "same-site"
    );
    forwardHeaders.set("Sec-Fetch-Mode", "cors");
    forwardHeaders.set("Sec-Fetch-Dest", "empty");
  } else {
    forwardHeaders.set("Sec-Fetch-Site", "same-origin");
    forwardHeaders.set(
      "Sec-Fetch-Mode",
      incomingMode && incomingMode !== "navigate" ? incomingMode : "cors"
    );
    forwardHeaders.set(
      "Sec-Fetch-Dest",
      incomingDest &&
        incomingDest !== "iframe" &&
        incomingDest !== "document"
        ? incomingDest
        : "empty"
    );
    if (
      (method !== "GET" && method !== "HEAD") ||
      request.headers.has("origin")
    ) {
      forwardHeaders.set("Origin", canonicalPageOrigin);
    }
  }

  const contentTypeReq = request.headers.get("content-type");
  if (contentTypeReq) {
    forwardHeaders.set("Content-Type", contentTypeReq);
  }

  request.headers.forEach((rawVal, rawKey) => {
    const k = rawKey.toLowerCase();
    if (
      k === "rsc" ||
      k === "authorization" ||
      k === "cache-control" ||
      k === "pragma" ||
      k === "if-none-match" ||
      k === "if-modified-since" ||
      k.startsWith("next-") ||
      k.startsWith("sec-ch-") ||
      (k.startsWith("x-") &&
        !k.startsWith("x-forwarded-") &&
        !k.startsWith("x-real-") &&
        !k.startsWith("x-cloud-") &&
        !k.startsWith("x-appengine-") &&
        !(k === "x-requested-with" && rawVal === "MuseHub"))
    ) {
      if (k === "next-url" && rawVal.startsWith("/muse-web/")) {
        const stripped = rawVal.replace(/^\/muse-web\/[^/]+/, "") || "/";
        forwardHeaders.set(rawKey, stripped);
      } else {
        forwardHeaders.set(rawKey, rawVal);
      }
    }
  });

  if (serializedCookies) {
    forwardHeaders.set("Cookie", serializedCookies);
  }

  return forwardHeaders;
}

export function injectContainerShimIntoHtml(
  rawHtml: string,
  shim: string
): string {
  const sanitizedHtml = rawHtml.replace(
    /<meta\b[^>]*http-equiv\s*=\s*["']?content-security-policy(?:-report-only)?["']?[^>]*>/gi,
    ""
  );
  return /<head[^>]*>/i.test(sanitizedHtml)
    ? sanitizedHtml.replace(/<head[^>]*>/i, (m) => `${m}${shim}`)
    : `${shim}${sanitizedHtml}`;
}

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function renderExternalSsoNoticeHtml(
  containerId: string,
  targetUrl: string
): string {
  const safeContainer = escapeHtml(containerId);
  let validatedHref = "https://muse.ai/";
  let derivedProvider = "domain eksternal";

  if (typeof targetUrl === "string" && targetUrl.length <= 2048) {
    try {
      const parsed = new URL(targetUrl);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        validatedHref = escapeHtml(parsed.toString());
        derivedProvider = escapeHtml(parsed.hostname.toLowerCase());
      }
    } catch {
      // Fallback
    }
  }

  return `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Autentikasi Eksternal — ${safeContainer}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #f8fafc;
      color: #0f172a;
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 100vh;
      padding: 24px;
    }
    .card {
      max-width: 520px;
      width: 100%;
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 14px;
      padding: 24px;
    }
    .meta {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 12px;
      color: #475569;
      margin-bottom: 8px;
    }
    h1 { font-size: 18px; margin: 0 0 10px 0; line-height: 1.35; }
    p { font-size: 13.5px; line-height: 1.6; color: #334155; margin: 0 0 16px 0; }
    .url-box {
      width: 100%;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 12px;
      padding: 10px 12px;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      background: #f1f5f9;
      color: #0f172a;
      margin-bottom: 16px;
    }
    .actions { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 9px 14px;
      border-radius: 8px;
      font-size: 13px;
      font-weight: 600;
      text-decoration: none;
      cursor: pointer;
      border: 1px solid transparent;
    }
    .btn-primary { background: #2563eb; color: #ffffff; }
    .btn-secondary { background: #f1f5f9; color: #0f172a; border-color: #cbd5e1; }
    .copied { font-size: 12px; color: #059669; display: none; }
  </style>
</head>
<body>
  <div class="card">
    <div class="meta">Kontainer ${safeContainer} · Pengalihan ke ${derivedProvider}</div>
    <h1>Halaman Dialihkan ke Domain Eksternal (${derivedProvider})</h1>
    <p>
      Halaman <strong>muse.ai</strong> mengarahkan permintaan ini ke <strong>${derivedProvider}</strong>.
      Penyedia login SSO eksternal menerapkan kebijakan keamanan browser tingkat atas yang menolak pemuatan di dalam sub-frame web.
    </p>
    <input id="ext-url" class="url-box" type="text" readonly value="${validatedHref}" aria-label="Tautan tujuan eksternal" />
    <div class="actions">
      <a class="btn btn-primary" href="/muse-web/${safeContainer}/?aymh_complete=1">Kembali ke Halaman muse.ai</a>
      <button id="copy-btn" type="button" class="btn btn-secondary">Salin Tautan</button>
      <span id="copy-msg" class="copied">Tautan disalin</span>
    </div>
  </div>
  <script>
    document.getElementById("copy-btn")?.addEventListener("click", function () {
      var input = document.getElementById("ext-url");
      if (input && navigator.clipboard) {
        navigator.clipboard.writeText(input.value).then(function () {
          var msg = document.getElementById("copy-msg");
          if (msg) msg.style.display = "inline";
        });
      }
    });
  </script>
</body>
</html>`;
}

export function buildContainerHeadShim(
  containerId: string,
  site: GatewaySite,
  initialPathAndSearch: string
): string {
  const normalizedSite = normalizeAllowedGatewaySite(site) ?? "muse.ai";
  const upstreamOrigin =
    getGatewayOriginForSite(normalizedSite) ?? "https://muse.ai";
  const storagePrefix = buildContainerStoragePrefix(containerId);
  const configJson = JSON.stringify({
    containerId,
    storagePrefix,
    site: normalizedSite,
    upstreamOrigin,
    gatewayPrefix: `/muse-web/${containerId}`,
    initialPath: initialPathAndSearch || "/",
  }).replace(/</g, "\\u003c");

  return `<script>(function(){
  var CFG = ${configJson};
  try { window.__MUSEHUB_CONTAINER_ID__ = CFG.containerId; } catch (e) {}
  function installStorageSandbox(storagePropName) {
    try {
      var rawStorage = window[storagePropName];
      if (!rawStorage) return;
      var PREFIX = CFG.storagePrefix;
      function scopedKeys() {
        var keys = [];
        for (var i = 0; i < rawStorage.length; i++) {
          var k = rawStorage.key(i);
          if (typeof k === "string" && k.indexOf(PREFIX) === 0) {
            keys.push(k.slice(PREFIX.length));
          }
        }
        return keys;
      }
      var api = {
        getItem: function(key) { return rawStorage.getItem(PREFIX + String(key)); },
        setItem: function(key, value) { rawStorage.setItem(PREFIX + String(key), String(value)); },
        removeItem: function(key) { rawStorage.removeItem(PREFIX + String(key)); },
        clear: function() {
          var toRemove = [];
          for (var i = 0; i < rawStorage.length; i++) {
            var k = rawStorage.key(i);
            if (typeof k === "string" && k.indexOf(PREFIX) === 0) toRemove.push(k);
          }
          for (var j = 0; j < toRemove.length; j++) rawStorage.removeItem(toRemove[j]);
        },
        key: function(index) {
          var keys = scopedKeys();
          var n = Number(index) || 0;
          return n >= 0 && n < keys.length ? keys[n] : null;
        }
      };
      var sandbox = typeof Proxy === "function" ? new Proxy(api, {
        get: function(target, prop) {
          if (prop === "length") return scopedKeys().length;
          if (typeof prop === "string" && Object.prototype.hasOwnProperty.call(target, prop)) return target[prop];
          if (typeof prop === "symbol") return undefined;
          var val = rawStorage.getItem(PREFIX + String(prop));
          return val === null ? undefined : val;
        },
        set: function(target, prop, value) {
          if (typeof prop === "symbol" || Object.prototype.hasOwnProperty.call(target, prop) || prop === "length") return false;
          rawStorage.setItem(PREFIX + String(prop), String(value));
          return true;
        },
        deleteProperty: function(target, prop) {
          if (typeof prop === "symbol" || Object.prototype.hasOwnProperty.call(target, prop)) return false;
          rawStorage.removeItem(PREFIX + String(prop));
          return true;
        },
        has: function(target, prop) {
          if (prop === "length" || Object.prototype.hasOwnProperty.call(target, prop)) return true;
          if (typeof prop === "symbol") return false;
          return rawStorage.getItem(PREFIX + String(prop)) !== null;
        },
        ownKeys: function() { return scopedKeys(); },
        getOwnPropertyDescriptor: function(_target, prop) {
          if (typeof prop === "string" && rawStorage.getItem(PREFIX + prop) !== null) {
            return { value: rawStorage.getItem(PREFIX + prop), writable: true, enumerable: true, configurable: true };
          }
          return undefined;
        }
      }) : api;
      Object.defineProperty(window, storagePropName, {
        configurable: false,
        enumerable: true,
        get: function() { return sandbox; }
      });
    } catch (e) {}
  }
  installStorageSandbox("localStorage");
  installStorageSandbox("sessionStorage");
  try {
    window.sessionStorage.setItem("auth_meta_session_bootstrap_attempted", "1");
  } catch (e) {}

  var STATIC_PREFIXES = ["/_next/", "/images/", "/videos/", "/fonts/", "/i18n/", "/favicon.ico", "/muse-web/"];
  function isPassthroughStatic(p) {
    for (var i = 0; i < STATIC_PREFIXES.length; i++) {
      if (p === STATIC_PREFIXES[i] || p.indexOf(STATIC_PREFIXES[i]) === 0) return true;
    }
    return false;
  }
  function resolveGatewaySiteFromHost(host) {
    if (!host) return null;
    var h = String(host).toLowerCase();
    if (h === "muse.ai" || h === "www.muse.ai") return "muse.ai";
    if (/^(?:[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?\\.)+muse\\.ai$/.test(h)) return h;
    if (h === "auth.meta.com") return "auth.meta.com";
    if (h === "agent.meta.ai") return "agent.meta.ai";
    if (h === "museai.com" || /^(?:[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?\\.)+museai\\.com$/.test(h)) return h;
    if (h === "musechat.ai" || h === "www.musechat.ai") return "musechat.ai";
    return null;
  }
  function isPassiveAymhUrlObj(u) {
    var p = String(u.pathname || "").toLowerCase();
    if (p !== "/aymh" && p.indexOf("/aymh/") !== 0) return false;
    var h = String(u.hostname || "").toLowerCase();
    return (
      h === "muse.ai" || h.slice(-8) === ".muse.ai" ||
      h === "facebook.com" || h.slice(-13) === ".facebook.com" ||
      h === "instagram.com" || h.slice(-14) === ".instagram.com" ||
      h === "meta.com" || h.slice(-9) === ".meta.com" ||
      h === "meta.ai" || h.slice(-8) === ".meta.ai"
    );
  }
  function isHatchSessionBootstrapUrlObj(u) {
    var h = String(u.hostname || "").toLowerCase();
    var p = String(u.pathname || "");
    return h === "auth.meta.com" && (p === "/hatch/session" || p.indexOf("/hatch/session/") === 0);
  }
  function appendSiteParam(gwUrl, targetSite) {
    var s = targetSite || CFG.site;
    if (!s || s === "muse.ai") return gwUrl;
    return gwUrl + (gwUrl.indexOf("?") >= 0 ? "&" : "?") + "__site=" + encodeURIComponent(s);
  }
  function toGatewayUrl(raw) {
    if (!raw || typeof raw !== "string") return raw;
    if (
      raw.indexOf("#") === 0 ||
      raw.indexOf("data:") === 0 ||
      raw.indexOf("blob:") === 0 ||
      raw.indexOf("mailto:") === 0 ||
      raw.indexOf("javascript:") === 0
    ) {
      return raw;
    }
    try {
      var u = new URL(raw, window.location.origin);
      var host = u.hostname.toLowerCase();
      if (isPassiveAymhUrlObj(u)) {
        return CFG.gatewayPrefix + "/?aymh_complete=1";
      }
      if (isHatchSessionBootstrapUrlObj(u)) {
        return CFG.gatewayPrefix + "/";
      }
      if (u.origin === window.location.origin) {
        if (isPassthroughStatic(u.pathname)) return raw;
        return appendSiteParam(CFG.gatewayPrefix + u.pathname + u.search, CFG.site) + u.hash;
      }
      var targetSite = resolveGatewaySiteFromHost(host);
      if (targetSite) {
        if (u.searchParams.get("origin") === window.location.origin) {
          u.searchParams.set("origin", targetSite === "musechat.ai" ? "https://musechat.ai" : "https://muse.ai");
        }
        return appendSiteParam("/muse-web/" + CFG.containerId + u.pathname + u.search, targetSite) + u.hash;
      }
    } catch (e) {}
    return raw;
  }
  function toNavigationUrl(raw) {
    try {
      var u = new URL(raw, window.location.origin);
      var host = u.hostname.toLowerCase();
      if (isPassiveAymhUrlObj(u)) {
        return CFG.gatewayPrefix + "/?aymh_complete=1";
      }
      if (isHatchSessionBootstrapUrlObj(u)) {
        return CFG.gatewayPrefix + "/";
      }
      if (u.origin === window.location.origin || resolveGatewaySiteFromHost(host)) {
        return toGatewayUrl(raw);
      }
      if (u.protocol === "https:" || u.protocol === "http:") {
        return CFG.gatewayPrefix + "/__external-sso?provider=" + encodeURIComponent(host) + "&target=" + encodeURIComponent(u.toString());
      }
    } catch (e) {}
    return raw;
  }
  function notifyParentUrl() {
    try {
      if (window.parent && window.parent !== window) {
        var cleanPath = window.location.pathname + window.location.search;
        if (cleanPath.indexOf(CFG.gatewayPrefix) === 0) {
          cleanPath = cleanPath.slice(CFG.gatewayPrefix.length) || "/";
        }
        window.parent.postMessage({
          type: "MUSE_TAB_URL_CHANGE",
          containerId: CFG.containerId,
          url: CFG.upstreamOrigin + (cleanPath.charAt(0) === "/" ? cleanPath : "/" + cleanPath)
        }, window.location.origin);
      }
    } catch (e) {}
  }
  try {
    if (window.location.pathname.indexOf(CFG.gatewayPrefix) === 0) {
      window.history.replaceState(window.history.state, "", CFG.initialPath);
    }
    notifyParentUrl();
  } catch (e) {}

  var origPush = window.history.pushState;
  window.history.pushState = function() {
    var ret = origPush.apply(this, arguments);
    notifyParentUrl();
    return ret;
  };
  var origReplace = window.history.replaceState;
  window.history.replaceState = function() {
    var ret = origReplace.apply(this, arguments);
    notifyParentUrl();
    return ret;
  };
  window.addEventListener("popstate", notifyParentUrl);

  var origFetch = window.fetch;
  if (typeof origFetch === "function") {
    window.fetch = function(input, init) {
      var self = this;
      if (typeof input === "string") {
        return origFetch.call(self, toGatewayUrl(input), init);
      }
      if (typeof URL !== "undefined" && input instanceof URL) {
        return origFetch.call(self, toGatewayUrl(input.toString()), init);
      }
      if (typeof Request !== "undefined" && input instanceof Request) {
        var rewritten = toGatewayUrl(input.url);
        if (rewritten !== input.url) {
          var reqInit = {
            method: input.method,
            headers: input.headers,
            credentials: input.credentials,
            cache: input.cache,
            redirect: input.redirect,
            referrer: input.referrer,
            referrerPolicy: input.referrerPolicy,
            integrity: input.integrity,
            keepalive: input.keepalive,
            mode: input.mode === "navigate" ? "same-origin" : input.mode,
            signal: input.signal
          };
          var hasOverrides = init && typeof init === "object";
          if (hasOverrides) {
            for (var k in init) {
              if (Object.prototype.hasOwnProperty.call(init, k)) {
                reqInit[k] = init[k];
              }
            }
          }
          if (
            (!hasOverrides || typeof init.body === "undefined") &&
            input.method !== "GET" &&
            input.method !== "HEAD" &&
            !input.bodyUsed &&
            typeof input.arrayBuffer === "function"
          ) {
            return input.clone().arrayBuffer().then(function(buf) {
              if (buf && buf.byteLength > 0) {
                reqInit.body = buf;
              }
              return origFetch.call(self, rewritten, reqInit);
            });
          }
          return origFetch.call(self, rewritten, reqInit);
        }
      }
      return origFetch.call(self, input, init);
    };
  }

  var origXhrOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function(method, url) {
    var args = Array.prototype.slice.call(arguments);
    if (typeof url === "string") {
      args[1] = toGatewayUrl(url);
    } else if (typeof URL !== "undefined" && url instanceof URL) {
      args[1] = toGatewayUrl(url.toString());
    }
    return origXhrOpen.apply(this, args);
  };

  if (typeof window.EventSource === "function") {
    var OrigEventSource = window.EventSource;
    var PatchedEventSource = function(url, eventSourceInitDict) {
      var target = typeof url === "string"
        ? toGatewayUrl(url)
        : (typeof URL !== "undefined" && url instanceof URL ? toGatewayUrl(url.toString()) : url);
      return new OrigEventSource(target, eventSourceInitDict);
    };
    PatchedEventSource.prototype = OrigEventSource.prototype;
    PatchedEventSource.CONNECTING = OrigEventSource.CONNECTING;
    PatchedEventSource.OPEN = OrigEventSource.OPEN;
    PatchedEventSource.CLOSED = OrigEventSource.CLOSED;
    window.EventSource = PatchedEventSource;
  }

  if (navigator && typeof navigator.sendBeacon === "function") {
    var origBeacon = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = function(url, data) {
      var target = typeof url === "string"
        ? toGatewayUrl(url)
        : (typeof URL !== "undefined" && url instanceof URL ? toGatewayUrl(url.toString()) : url);
      return origBeacon(target, data);
    };
  }

  window.open = function(url) {
    if (url) window.location.assign(toNavigationUrl(String(url)));
    return window;
  };

  document.addEventListener("click", function(ev) {
    if (ev.defaultPrevented) return;
    var el = ev.target && ev.target.closest ? ev.target.closest("a[href]") : null;
    if (!el) return;
    var rawHref = el.getAttribute("href");
    if (!rawHref || rawHref.indexOf("#") === 0 || rawHref.indexOf("javascript:") === 0) return;
    var dest = toNavigationUrl(rawHref);
    if (dest && dest !== rawHref) {
      ev.preventDefault();
      window.location.assign(dest);
    }
  });

  function rewriteFormAction(form) {
    if (!form || !form.getAttribute) return;
    var rawAction = form.getAttribute("action") || window.location.pathname;
    var dest = toNavigationUrl(rawAction);
    if (dest && dest !== rawAction) form.setAttribute("action", dest);
  }

  document.addEventListener("submit", function(ev) {
    rewriteFormAction(ev.target);
  }, true);

  if (typeof HTMLFormElement !== "undefined" && HTMLFormElement.prototype && typeof HTMLFormElement.prototype.submit === "function") {
    var origFormSubmit = HTMLFormElement.prototype.submit;
    HTMLFormElement.prototype.submit = function() {
      try { rewriteFormAction(this); } catch (e) {}
      return origFormSubmit.apply(this, arguments);
    };
  }

  window.addEventListener("message", function(ev) {
    if (ev.origin !== window.location.origin) return;
    var msg = ev.data;
    if (!msg || typeof msg !== "object" || msg.containerId !== CFG.containerId) return;

    if (msg.type === "MUSEHUB_INJECT_PROMPT") {
      var text = String(msg.text || "");
      var input = document.querySelector("textarea:not([readonly]):not([disabled])") ||
                  document.querySelector("[contenteditable='true']") ||
                  document.querySelector("div[role='textbox']");
      var ok = false;
      if (input && text) {
        try {
          input.focus();
          if (input.tagName === "TEXTAREA" || input.tagName === "INPUT") {
            var proto = input.tagName === "TEXTAREA" ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
            var desc = Object.getOwnPropertyDescriptor(proto, "value");
            if (desc && desc.set) {
              desc.set.call(input, text);
            } else {
              input.value = text;
            }
            input.dispatchEvent(new Event("input", { bubbles: true }));
            input.dispatchEvent(new Event("change", { bubbles: true }));
            ok = true;
          } else {
            input.textContent = text;
            input.dispatchEvent(new InputEvent("input", { bubbles: true, data: text }));
            ok = true;
          }
        } catch (e) {}
      }
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({
          type: "MUSEHUB_INJECT_RESULT",
          containerId: CFG.containerId,
          ok: ok
        }, window.location.origin);
      }
    }

    if (msg.type === "MUSEHUB_PULL_LAST_OUTPUT") {
      var pulled = "";
      try {
        var sel = window.getSelection ? String(window.getSelection()).trim() : "";
        if (sel && sel.length >= 4) {
          pulled = sel;
        } else {
          var nodes = document.querySelectorAll("[data-message-author-role='assistant'], .prose, article, main pre, [class*='markdown'], [class*='message']");
          for (var k = nodes.length - 1; k >= 0; k--) {
            var t = (nodes[k].innerText || nodes[k].textContent || "").trim();
            if (t.length >= 20) {
              pulled = t;
              break;
            }
          }
          if (!pulled && document.body) {
            var rootMain = document.querySelector("main") || document.body;
            pulled = (rootMain.innerText || "").trim();
          }
        }
      } catch (e) {}
      pulled = pulled.slice(-5800);
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({
          type: "MUSEHUB_PULL_RESULT",
          containerId: CFG.containerId,
          ok: Boolean(pulled),
          text: pulled
        }, window.location.origin);
      }
    }
  });

  if (document.currentScript && document.currentScript.parentNode) {
    document.currentScript.parentNode.removeChild(document.currentScript);
  }
})();</script>`;
}

export function checkAiRateLimit(clientKey: string): {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
} {
  const now = Date.now();
  const cutoff = now - AI_RATE_WINDOW_MS;

  if (
    !aiRateWindowByClient.has(clientKey) &&
    aiRateWindowByClient.size >= MAX_TRACKED_CLIENTS
  ) {
    const oldestClient = aiRateWindowByClient.keys().next().value;
    if (oldestClient) aiRateWindowByClient.delete(oldestClient);
  }

  const history = (aiRateWindowByClient.get(clientKey) ?? []).filter(
    (ts) => ts > cutoff
  );

  if (history.length >= AI_RATE_MAX_REQUESTS) {
    aiRateWindowByClient.set(clientKey, history);
    const retryAfterSec = Math.max(
      1,
      Math.ceil((history[0] + AI_RATE_WINDOW_MS - now) / 1000)
    );
    return {
      allowed: false,
      remaining: 0,
      retryAfterSec,
    };
  }

  history.push(now);
  aiRateWindowByClient.set(clientKey, history);
  return {
    allowed: true,
    remaining: Math.max(0, AI_RATE_MAX_REQUESTS - history.length),
    retryAfterSec: 0,
  };
}

export function estimateTokenCount(...segments: string[]): number {
  const totalChars = segments.reduce((sum, s) => sum + (s ? s.length : 0), 0);
  return Math.max(1, Math.ceil(totalChars / 4));
}

export function getClientRateKey(request: Request): string {
  return (
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "studio-edge"
  );
}

export function jsonResponse(
  data: unknown,
  status = 200,
  extraHeaders?: Record<string, string>
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...(extraHeaders ?? {}),
    },
  });
}

export function mapApiError(error: unknown): {
  status: number;
  message: string;
  code: string;
} {
  const rawMessage = error instanceof Error ? error.message : String(error);
  const customStatus = (error as { statusCode?: number })?.statusCode;
  const customCode = (error as { code?: string })?.code;

  if (customStatus && customCode) {
    return { status: customStatus, message: rawMessage, code: customCode };
  }

  if (
    rawMessage.includes("403") ||
    rawMessage.includes("PERMISSION_DENIED") ||
    rawMessage.includes("API_KEY_INVALID") ||
    rawMessage.includes("API key not valid")
  ) {
    return {
      status: 403,
      code: "AUTH_ERROR",
      message:
        "Akses layanan AI eksternal ditolak atau kunci API tidak valid.",
    };
  }

  if (rawMessage.includes("429") || rawMessage.includes("RESOURCE_EXHAUSTED")) {
    return {
      status: 429,
      code: "QUOTA_EXCEEDED",
      message: "Kuota permintaan tercapai (429). Coba lagi beberapa saat.",
    };
  }

  return {
    status: 500,
    code: "UPSTREAM_ERROR",
    message: `Gagal memproses respons: ${rawMessage}`,
  };
}

export interface GeminiEdgeGenerateOptions {
  apiKey?: string;
  preferredModel?: string;
  systemInstruction: string;
  contents: string;
  responseMimeType?: string;
  responseSchema?: Record<string, unknown>;
}

export function buildStandaloneDeterministicOutput(
  opts: GeminiEdgeGenerateOptions
): string {
  const cleanLines = opts.contents
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(
      (l) =>
        l.length > 0 &&
        !l.startsWith("Konteks Akun") &&
        !l.startsWith("Transkrip / Output")
    );

  if (opts.responseMimeType === "application/json") {
    const headingLine =
      cleanLines.find((l) => /^#+\s+/.test(l))?.replace(/^#+\s+/, "") ||
      cleanLines[0] ||
      "Kapsul Pola Muse Web";
    const suggestedName = headingLine.slice(0, 60);

    const bullets = cleanLines
      .map((l) => l.replace(/^[-*•\d.)]+\s*/, "").trim())
      .filter((l) => l.length >= 10);

    const summary = (
      bullets[0] ||
      cleanLines.slice(0, 2).join(" ") ||
      "Intisari hasil kerja sesi akun Muse AI Web."
    ).slice(0, 310);

    const archSlice = bullets.slice(0, 3);
    const workSlice = bullets.slice(3, 6);
    const lessonSlice = bullets.slice(6, 9);

    const toBullets = (arr: string[], fallback: string, cap: number) =>
      (arr.length > 0
        ? arr.map((item) => `- ${item}`).join("\n")
        : fallback
      ).slice(0, cap);

    return JSON.stringify({
      suggestedName,
      summary,
      architecturePatterns: toBullets(
        archSlice,
        `- ${summary.slice(0, 220)}`,
        450
      ),
      workflowRules: toBullets(
        workSlice,
        "- Sinkronkan paket AGENTS.md + PROJECT_STATE.json lintas tab kontainer CTR-XX sebelum estafet tugas.",
        390
      ),
      lessonsLearned: toBullets(
        lessonSlice,
        "- Pertahankan isolasi cookie dan storage per kontainer akun Muse AI.",
        390
      ),
    });
  }

  const latestDirective =
    cleanLines[cleanLines.length - 1]?.slice(0, 420) ||
    "Lanjutkan eksekusi pada tab web Muse AI aktif.";
  return `[Mode Mandiri Tanpa API Eksternal] Paket instruksi tercatat di konsol kontainer:\n- Fokus: ${latestDirective}\n- Gunakan tombol Suntikkan ke Chat / Salin Context Handshake untuk menempelkan konteks penuh langsung ke tab web muse.ai akun terkait.`;
}

export async function generateGeminiContentEdge(
  opts: GeminiEdgeGenerateOptions
): Promise<{ text: string; modelUsed: string }> {
  const apiKey = (opts.apiKey ?? "").trim();
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    return {
      text: buildStandaloneDeterministicOutput(opts),
      modelUsed: "deterministic-standalone",
    };
  }

  const candidates = Array.from(
    new Set(
      [
        opts.preferredModel?.trim(),
        "gemini-2.5-flash",
        "gemini-2.0-flash",
        "gemini-2.5-flash-lite",
      ].filter((m): m is string => Boolean(m && m !== "gemini-4-hydrogen"))
    )
  );

  let lastErrorText = "Model Gemini tidak tersedia.";

  for (const model of candidates) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent`;

    const generationConfig: Record<string, unknown> = {
      temperature: 0.4,
    };
    if (opts.responseMimeType) {
      generationConfig.responseMimeType = opts.responseMimeType;
    }
    if (opts.responseSchema) {
      generationConfig.responseSchema = opts.responseSchema;
    }

    const payload = {
      systemInstruction: {
        parts: [{ text: opts.systemInstruction }],
      },
      contents: [
        {
          role: "user",
          parts: [{ text: opts.contents }],
        },
      ],
      generationConfig,
    };

    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify(payload),
    });

    if (res.ok) {
      const data = (await res.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string }> };
        }>;
      };
      const parts = data.candidates?.[0]?.content?.parts ?? [];
      const text = parts
        .map((p) => (typeof p.text === "string" ? p.text : ""))
        .join("")
        .trim();
      return { text, modelUsed: model };
    }

    const errBody = await res.text().catch(() => "");
    lastErrorText = `HTTP ${res.status} (${model}): ${errBody.slice(0, 240)}`;

    if (res.status === 404 || res.status === 503) {
      continue;
    }
    throw new Error(lastErrorText);
  }

  throw new Error(lastErrorText);
}

export async function handleMuseStaticAssetEdge(
  request: Request,
  waitUntil?: (promise: Promise<unknown>) => void
): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method Not Allowed", { status: 405 });
  }
  const reqUrl = new URL(request.url);
  const pathAndSearch = `${reqUrl.pathname}${reqUrl.search}`;
  const safeUpstreamUrl = resolveSafeGatewayTarget("muse.ai", pathAndSearch);
  if (!safeUpstreamUrl) {
    return new Response("Invalid asset path", { status: 400 });
  }

  const isImmutableStatic =
    reqUrl.pathname.startsWith("/_next/static/") ||
    reqUrl.pathname.startsWith("/fonts/");
  const cfCaches = (globalThis as unknown as { caches?: CfCacheStorage }).caches;
  const edgeCache = cfCaches?.default;
  const cacheKeyReq = new Request(reqUrl.toString(), { method: "GET" });

  if (request.method === "GET" && edgeCache) {
    try {
      const cached = await edgeCache.match(cacheKeyReq);
      if (cached) {
        return cached;
      }
    } catch {
      // Proceed to upstream fetch
    }
  }

  try {
    const reqHeaders = new Headers({
      "User-Agent":
        request.headers.get("user-agent") ||
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      Accept: request.headers.get("accept") || "*/*",
    });
    const inm = request.headers.get("if-none-match");
    if (inm) reqHeaders.set("If-None-Match", inm);
    const ims = request.headers.get("if-modified-since");
    if (ims) reqHeaders.set("If-Modified-Since", ims);

    const upstream = await fetch(safeUpstreamUrl, {
      method: request.method,
      redirect: "follow",
      headers: reqHeaders,
    });

    const outHeaders = new Headers();
    upstream.headers.forEach((val, key) => {
      if (!BLOCKED_RESPONSE_HEADERS.has(key.toLowerCase())) {
        outHeaders.set(key, val);
      }
    });

    if (upstream.status === 200 && isImmutableStatic) {
      outHeaders.set("Cache-Control", "public, max-age=31536000, immutable");
    }

    if (request.method === "HEAD" || upstream.status === 304) {
      return new Response(null, { status: upstream.status, headers: outHeaders });
    }

    const response = new Response(upstream.body, {
      status: upstream.status,
      headers: outHeaders,
    });

    if (
      request.method === "GET" &&
      upstream.status === 200 &&
      edgeCache &&
      (isImmutableStatic ||
        (outHeaders.get("cache-control") ?? "").includes("public"))
    ) {
      const putPromise = edgeCache
        .put(cacheKeyReq, response.clone())
        .catch(() => {});
      if (typeof waitUntil === "function") {
        waitUntil(putPromise);
      }
    }

    return response;
  } catch {
    return new Response("Asset gateway unavailable", { status: 502 });
  }
}

export async function handleMuseContainerGatewayEdge(
  ctx: EdgeExecutionContext
): Promise<Response> {
  const { request, env } = ctx;
  const reqUrl = new URL(request.url);
  const match = reqUrl.pathname.match(/^\/muse-web\/([^/]+)(\/.*)?$/);
  const containerId = match?.[1] ?? "";
  const subPath = match?.[2] || "/";

  if (!isValidContainerId(containerId)) {
    return new Response("ID kontainer tidak valid.", {
      status: 400,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  if (subPath === "/__external-sso") {
    const rawTarget = reqUrl.searchParams.get("target") ?? "https://muse.ai/";
    if (rawTarget.length > 2048) {
      return new Response("Target URL terlalu panjang.", { status: 400 });
    }
    let parsedTarget: URL;
    try {
      parsedTarget = new URL(rawTarget);
    } catch {
      return new Response("Target URL tidak valid.", { status: 400 });
    }
    if (
      parsedTarget.protocol !== "https:" &&
      parsedTarget.protocol !== "http:"
    ) {
      return new Response("Skema URL tidak diizinkan.", { status: 400 });
    }
    if (isPassiveAymhDiscoveryUrl(parsedTarget)) {
      return new Response(null, {
        status: 302,
        headers: { Location: `/muse-web/${containerId}/?aymh_complete=1` },
      });
    }
    if (isAuthMetaHatchSessionUrl(parsedTarget)) {
      return new Response(null, {
        status: 303,
        headers: { Location: `/muse-web/${containerId}/` },
      });
    }
    const allowedTargetSite = normalizeAllowedGatewaySite(parsedTarget.hostname);
    if (allowedTargetSite) {
      const recoveredPath = buildContainerGatewayPath(
        containerId,
        `${parsedTarget.pathname}${parsedTarget.search}`,
        allowedTargetSite
      );
      return new Response(null, {
        status: 302,
        headers: { Location: recoveredPath },
      });
    }
    return new Response(
      renderExternalSsoNoticeHtml(containerId, parsedTarget.toString()),
      {
        status: 200,
        headers: { "Content-Type": "text/html; charset=utf-8" },
      }
    );
  }

  const site: GatewaySite = parseGatewaySiteParam(
    reqUrl.searchParams.get("__site")
  );

  const cleanParams = new URLSearchParams(reqUrl.searchParams);
  cleanParams.delete("__site");
  const rawOriginParam = cleanParams.get("origin");
  if (rawOriginParam) {
    try {
      const parsedOriginParam = new URL(rawOriginParam);
      if (parsedOriginParam.origin === reqUrl.origin) {
        cleanParams.set(
          "origin",
          site === "musechat.ai" ? "https://musechat.ai" : "https://muse.ai"
        );
      }
    } catch {
      // Leave untouched
    }
  }
  const qs = cleanParams.toString();
  const cleanPathAndSearch = `${subPath}${qs ? `?${qs}` : ""}`;

  const safeTargetUrl = resolveSafeGatewayTarget(site, cleanPathAndSearch);
  if (!safeTargetUrl) {
    return new Response("Target URL ditolak oleh kebijakan keamanan.", {
      status: 400,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  const parsedSafeTarget = new URL(safeTargetUrl);
  if (isPassiveAymhDiscoveryUrl(parsedSafeTarget)) {
    return new Response(null, {
      status: 302,
      headers: { Location: `/muse-web/${containerId}/?aymh_complete=1` },
    });
  }

  if (isAuthMetaHatchSessionUrl(parsedSafeTarget)) {
    return new Response(null, {
      status: 303,
      headers: { Location: `/muse-web/${containerId}/` },
    });
  }

  const { jar: existingJar, staleMirrorDetected } =
    await readContainerCookieJarWithRequestMirror(env, containerId, request);
  const serializedCookies = serializeCookieJarHeader(existingJar, site);
  const forwardHeaders = buildUpstreamGatewayHeaders(
    request,
    site,
    subPath,
    cleanPathAndSearch,
    serializedCookies
  );

  const hasBody = request.method !== "GET" && request.method !== "HEAD";

  try {
    const bodyBuffer = hasBody ? await request.arrayBuffer() : undefined;
    const upstream = await fetch(safeTargetUrl, {
      method: request.method,
      headers: forwardHeaders,
      body: hasBody && bodyBuffer ? bodyBuffer : undefined,
      redirect: "manual",
    });

    const setCookies = extractSetCookieHeaders(upstream.headers);

    let mirrorSetCookieHeader: string | null = staleMirrorDetected
      ? buildClearContainerJarMirrorCookieHeader(request, containerId)
      : null;

    if (setCookies.length > 0) {
      const { jar: updatedJar, mutated } = applyUpstreamSetCookiesToJar(
        existingJar,
        setCookies,
        site
      );
      if (mutated) {
        const savedAt = await saveContainerCookieJar(
          env,
          containerId,
          updatedJar
        );
        mirrorSetCookieHeader = buildContainerJarMirrorCookieHeader(
          request,
          containerId,
          updatedJar,
          savedAt
        );
      }
    }

    const attachMirrorCookie = (hdrs: Headers) => {
      if (mirrorSetCookieHeader) {
        hdrs.append("Set-Cookie", mirrorSetCookieHeader);
      }
    };

    if (
      upstream.status === 301 ||
      upstream.status === 302 ||
      upstream.status === 303 ||
      upstream.status === 307 ||
      upstream.status === 308
    ) {
      const loc = upstream.headers.get("location");
      if (loc) {
        try {
          const resolvedLoc = new URL(loc, safeTargetUrl);
          const locHost = resolvedLoc.hostname.toLowerCase();
          const redirectHeaders = new Headers();
          attachMirrorCookie(redirectHeaders);

          if (isPassiveAymhDiscoveryUrl(resolvedLoc)) {
            redirectHeaders.set(
              "Location",
              `/muse-web/${containerId}/?aymh_complete=1`
            );
            return new Response(null, {
              status: 302,
              headers: redirectHeaders,
            });
          }

          if (isAuthMetaHatchSessionUrl(resolvedLoc)) {
            redirectHeaders.set("Location", `/muse-web/${containerId}/`);
            return new Response(null, {
              status: 303,
              headers: redirectHeaders,
            });
          }

          const allowedRedirectSite = normalizeAllowedGatewaySite(locHost);
          if (allowedRedirectSite) {
            redirectHeaders.set(
              "Location",
              buildContainerGatewayPath(
                containerId,
                `${resolvedLoc.pathname}${resolvedLoc.search}`,
                allowedRedirectSite
              )
            );
            return new Response(null, {
              status: upstream.status,
              headers: redirectHeaders,
            });
          }

          redirectHeaders.set(
            "Location",
            `/muse-web/${containerId}/__external-sso?provider=${encodeURIComponent(
              locHost
            )}&target=${encodeURIComponent(resolvedLoc.toString())}`
          );
          return new Response(null, {
            status: 302,
            headers: redirectHeaders,
          });
        } catch {
          // Fall through
        }
      }
    }

    const outHeaders = new Headers();
    upstream.headers.forEach((val, key) => {
      if (!BLOCKED_RESPONSE_HEADERS.has(key.toLowerCase())) {
        outHeaders.set(key, val);
      }
    });
    attachMirrorCookie(outHeaders);

    if (request.method === "HEAD" || upstream.status === 304) {
      return new Response(null, { status: upstream.status, headers: outHeaders });
    }

    const contentTypeResp = (
      upstream.headers.get("content-type") ?? ""
    ).toLowerCase();

    if (contentTypeResp.includes("text/html")) {
      const shim = buildContainerHeadShim(
        containerId,
        site,
        cleanPathAndSearch
      );
      outHeaders.set("Content-Type", "text/html; charset=utf-8");

      // Zero-buffering native Cloudflare HTMLRewriter path for React 19 / Next.js Streaming SSR
      const HtmlRewriterCtor = (
        globalThis as unknown as {
          HTMLRewriter?: { new (): CfHtmlRewriter };
        }
      ).HTMLRewriter;
      if (typeof HtmlRewriterCtor === "function" && upstream.body) {
        let injectedOnce = false;
        const rewriter = new HtmlRewriterCtor()
          .on("meta[http-equiv]", {
            element(el) {
              const eq = (el.getAttribute("http-equiv") || "").toLowerCase();
              if (eq.includes("content-security-policy")) {
                el.remove();
              }
            },
          })
          .on("head", {
            element(el) {
              if (!injectedOnce) {
                injectedOnce = true;
                el.prepend(shim, { html: true });
              }
            },
          });

        return rewriter.transform(
          new Response(upstream.body, {
            status: upstream.status,
            headers: outHeaders,
          })
        );
      }

      const rawHtml = await upstream.text();
      const injectedHtml = injectContainerShimIntoHtml(rawHtml, shim);
      return new Response(injectedHtml, {
        status: upstream.status,
        headers: outHeaders,
      });
    }

    return new Response(upstream.body, {
      status: upstream.status,
      headers: outHeaders,
    });
  } catch {
    if (
      subPath.startsWith("/api/") ||
      site === "api.muse.ai" ||
      site.endsWith(".museai.com")
    ) {
      return jsonResponse(
        { error: "Upstream Muse gateway request failed.", site },
        502
      );
    }
    return new Response(
      `<!doctype html><html lang="id"><body style="font-family:sans-serif;padding:24px;color:#334155"><h3>Gagal memuat halaman ${escapeHtml(
        site
      )}</h3><p>Periksa koneksi jaringan atau klik tombol Muat Ulang Tab di bilah atas.</p></body></html>`,
      {
        status: 502,
        headers: { "Content-Type": "text/html; charset=utf-8" },
      }
    );
  }
}
