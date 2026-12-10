import "dotenv/config";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import {
  type GatewaySite,
  buildContainerGatewayPath,
  getCookieDomainNamespacePrefix,
  isAuthMetaHatchSessionUrl,
  isPassiveAymhDiscoveryUrl,
  isValidContainerId,
  normalizeAllowedGatewaySite,
  parseGatewaySiteParam,
  resolveSafeGatewayTarget,
} from "./src/utils/museBrowserLogic";
import {
  AI_RATE_MAX_REQUESTS,
  type AccountPayload,
  BLOCKED_RESPONSE_HEADERS,
  type HistoryTurn,
  MAX_CONTAINERS,
  MAX_COOKIES_PER_CONTAINER,
  MAX_COOKIE_VALUE_LEN,
  MAX_MEMORY_CHARS,
  MAX_PERSONA_CHARS,
  MAX_PROMPT_CHARS,
  buildContainerHeadShim,
  buildUpstreamGatewayHeaders,
  checkAiRateLimit,
  escapeHtml,
  estimateTokenCount,
  extractSetCookieHeaders,
  generateGeminiContentEdge,
  injectContainerShimIntoHtml,
  mapApiError,
  renderExternalSsoNoticeHtml,
} from "./src/edge/museEdgeCore";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = path.resolve(__dirname, ".data");
const COOKIE_STORE_FILE = path.resolve(DATA_DIR, "container-cookies.json");
if (!COOKIE_STORE_FILE.startsWith(DATA_DIR + path.sep)) {
  throw new Error("Konfigurasi direktori penyimpanan cookie tidak valid.");
}

const COOKIE_PERSIST_DEBOUNCE_MS = 500;
const containerCookieStore = new Map<string, Map<string, string>>();
let cookiePersistTimer: ReturnType<typeof setTimeout> | null = null;

function serializeCookieStoreSnapshot(): string {
  const containers: Record<string, Record<string, string>> = {};
  let containerCount = 0;
  for (const [cid, jar] of containerCookieStore.entries()) {
    if (!isValidContainerId(cid)) continue;
    if (containerCount >= MAX_CONTAINERS) break;
    if (jar.size === 0) continue;
    const obj: Record<string, string> = {};
    let cookieCount = 0;
    for (const [name, val] of jar.entries()) {
      if (cookieCount >= MAX_COOKIES_PER_CONTAINER) break;
      if (!name || val.length > MAX_COOKIE_VALUE_LEN) continue;
      obj[name] = val;
      cookieCount += 1;
    }
    if (cookieCount > 0) {
      containers[cid] = obj;
      containerCount += 1;
    }
  }
  return JSON.stringify(
    {
      version: 1,
      updatedAt: new Date().toISOString(),
      containers,
    },
    null,
    2
  );
}

async function persistContainerCookiesNow(): Promise<void> {
  if (cookiePersistTimer) {
    clearTimeout(cookiePersistTimer);
    cookiePersistTimer = null;
  }
  try {
    await fs.promises.mkdir(DATA_DIR, { recursive: true, mode: 0o700 });
    const tmpFile = `${COOKIE_STORE_FILE}.tmp`;
    const payload = serializeCookieStoreSnapshot();
    await fs.promises.writeFile(tmpFile, payload, {
      encoding: "utf-8",
      mode: 0o600,
    });
    await fs.promises.chmod(tmpFile, 0o600).catch(() => {});
    await fs.promises.rename(tmpFile, COOKIE_STORE_FILE);
  } catch {
    // Non-fatal if container filesystem is read-only
  }
}

function schedulePersistContainerCookies(): void {
  if (cookiePersistTimer) {
    clearTimeout(cookiePersistTimer);
  }
  cookiePersistTimer = setTimeout(() => {
    cookiePersistTimer = null;
    void persistContainerCookiesNow();
  }, COOKIE_PERSIST_DEBOUNCE_MS);
}

function loadPersistedContainerCookiesSync(): void {
  try {
    if (!fs.existsSync(COOKIE_STORE_FILE)) return;
    const raw = fs.readFileSync(COOKIE_STORE_FILE, "utf-8");
    if (!raw.trim()) return;
    const parsed = JSON.parse(raw) as {
      containers?: Record<string, unknown>;
    };
    const source =
      parsed && typeof parsed.containers === "object" && parsed.containers
        ? parsed.containers
        : {};

    let loadedContainers = 0;
    for (const [cid, rawJar] of Object.entries(source)) {
      if (loadedContainers >= MAX_CONTAINERS) break;
      if (!isValidContainerId(cid)) continue;
      if (!rawJar || typeof rawJar !== "object") continue;

      const jar = new Map<string, string>();
      for (const [k, v] of Object.entries(rawJar as Record<string, unknown>)) {
        if (jar.size >= MAX_COOKIES_PER_CONTAINER) break;
        if (
          typeof k !== "string" ||
          !k.trim() ||
          k.length > 256 ||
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
        jar.set(k.trim(), v);
      }

      if (jar.size > 0) {
        containerCookieStore.set(cid, jar);
        loadedContainers += 1;
      }
    }
  } catch {
    // Ignore corrupted or unreadable cookie cache and start clean
  }
}

function storeUpstreamCookies(
  containerId: string,
  setCookieHeaders: string[],
  site: GatewaySite = "muse.ai"
): void {
  const nsPrefix = getCookieDomainNamespacePrefix(site);
  if (!setCookieHeaders || setCookieHeaders.length === 0) return;
  if (!isValidContainerId(containerId)) return;

  let jar = containerCookieStore.get(containerId);
  let mutated = false;

  if (!jar) {
    if (containerCookieStore.size >= MAX_CONTAINERS) {
      const oldestKey = containerCookieStore.keys().next().value;
      if (oldestKey) {
        containerCookieStore.delete(oldestKey);
        mutated = true;
      }
    }
    jar = new Map<string, string>();
    containerCookieStore.set(containerId, jar);
  }

  for (const rawHeader of setCookieHeaders) {
    const parts = rawHeader.split(";");
    const firstPair = parts[0]?.trim() ?? "";
    const eqIdx = firstPair.indexOf("=");
    if (eqIdx <= 0) continue;

    const cookieName = firstPair.slice(0, eqIdx).trim();
    const cookieVal = firstPair.slice(eqIdx + 1).trim();
    if (
      !cookieName ||
      cookieName.length > 256 ||
      /[;\r\n=]/.test(cookieName) ||
      cookieVal.length > MAX_COOKIE_VALUE_LEN ||
      /[\r\n]/.test(cookieVal)
    ) {
      continue;
    }

    const lowerAttrs = rawHeader.toLowerCase();
    const expiredByDate =
      lowerAttrs.includes("expires=") && lowerAttrs.includes("1970");
    const storageKey = `${nsPrefix}${cookieName}`;
    if (
      cookieName.startsWith("@") ||
      cookieVal === "" ||
      lowerAttrs.includes("max-age=0") ||
      lowerAttrs.includes("max-age=-") ||
      expiredByDate
    ) {
      if (jar.delete(storageKey)) {
        mutated = true;
      }
      continue;
    }

    if (!jar.has(storageKey) && jar.size >= MAX_COOKIES_PER_CONTAINER) {
      const oldestCookie = jar.keys().next().value;
      if (oldestCookie) jar.delete(oldestCookie);
    }
    if (jar.get(storageKey) !== cookieVal) {
      jar.set(storageKey, cookieVal);
      mutated = true;
    }
  }

  if (jar.size === 0) {
    containerCookieStore.delete(containerId);
  }
  if (mutated) {
    schedulePersistContainerCookies();
  }
}

function serializeContainerCookies(
  containerId: string,
  site: GatewaySite = "muse.ai"
): string {
  const jar = containerCookieStore.get(containerId);
  if (!jar || jar.size === 0) return "";
  const pairs: string[] = [];
  const nsPrefix = getCookieDomainNamespacePrefix(site);
  for (const [k, v] of jar.entries()) {
    if (nsPrefix === "") {
      if (k.startsWith("@")) continue;
      if (site !== "muse.ai" && site.endsWith(".muse.ai") && (k.startsWith("hatch_native_auth_") || k.startsWith("__Host-"))) {
        continue;
      }
      pairs.push(`${k}=${v}`);
    } else if (k.startsWith(nsPrefix)) {
      pairs.push(`${k.slice(nsPrefix.length)}=${v}`);
    }
  }
  return pairs.join("; ");
}

function getContainerCookieCount(containerId: string): number {
  return containerCookieStore.get(containerId)?.size ?? 0;
}

async function proxyMuseStaticAsset(
  req: Request,
  res: Response,
  next: NextFunction
) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    next();
    return;
  }

  const safeUpstreamUrl = resolveSafeGatewayTarget("muse.ai", req.originalUrl);
  if (!safeUpstreamUrl) {
    res.status(400).end("Invalid asset path");
    return;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);

  try {
    const upstream = await fetch(safeUpstreamUrl, {
      method: req.method,
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "User-Agent":
          req.get("user-agent") ||
          "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        Accept: req.get("accept") || "*/*",
      },
    });

    res.status(upstream.status);
    upstream.headers.forEach((val, key) => {
      if (!BLOCKED_RESPONSE_HEADERS.has(key.toLowerCase())) {
        res.setHeader(key, val);
      }
    });

    if (req.method === "HEAD") {
      res.end();
      return;
    }

    const buf = Buffer.from(await upstream.arrayBuffer());
    res.send(buf);
  } catch {
    res.status(502).end("Asset gateway unavailable");
  } finally {
    clearTimeout(timeout);
  }
}

async function startServer() {
  loadPersistedContainerCookiesSync();

  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(
    ["/_next", "/images", "/videos", "/fonts", "/i18n"],
    proxyMuseStaticAsset
  );
  app.get("/favicon.ico", proxyMuseStaticAsset);

  app.use(
    "/muse-web/:containerId",
    express.raw({ type: "*/*", limit: "2mb" }),
    async (req: Request, res: Response) => {
      const containerId = String(req.params.containerId ?? "");
      if (!isValidContainerId(containerId)) {
        res.status(400).type("text/plain").send("ID kontainer tidak valid.");
        return;
      }

      if (req.path === "/__external-sso") {
        const rawTarget = String(req.query.target ?? "https://muse.ai/");
        if (rawTarget.length > 2048) {
          res.status(400).type("text/plain").send("Target URL terlalu panjang.");
          return;
        }
        let parsedTarget: URL;
        try {
          parsedTarget = new URL(rawTarget);
        } catch {
          res.status(400).type("text/plain").send("Target URL tidak valid.");
          return;
        }
        if (
          parsedTarget.protocol !== "https:" &&
          parsedTarget.protocol !== "http:"
        ) {
          res.status(400).type("text/plain").send("Skema URL tidak diizinkan.");
          return;
        }
        if (isPassiveAymhDiscoveryUrl(parsedTarget)) {
          res.redirect(302, `/muse-web/${containerId}/?aymh_complete=1`);
          return;
        }
        if (isAuthMetaHatchSessionUrl(parsedTarget)) {
          res.redirect(303, `/muse-web/${containerId}/`);
          return;
        }
        const allowedTargetSite = normalizeAllowedGatewaySite(parsedTarget.hostname);
        if (allowedTargetSite) {
          res.redirect(
            302,
            buildContainerGatewayPath(
              containerId,
              `${parsedTarget.pathname}${parsedTarget.search}`,
              allowedTargetSite
            )
          );
          return;
        }
        res
          .status(200)
          .type("text/html; charset=utf-8")
          .send(
            renderExternalSsoNoticeHtml(containerId, parsedTarget.toString())
          );
        return;
      }

      const site: GatewaySite = parseGatewaySiteParam(req.query.__site);

      const parsedLocal = new URL(req.url || "/", "http://localhost");
      parsedLocal.searchParams.delete("__site");
      const subPath = parsedLocal.pathname || "/";
      const cleanPathAndSearch = `${subPath}${parsedLocal.search || ""}`;

      const safeTargetUrl = resolveSafeGatewayTarget(site, cleanPathAndSearch);
      if (safeTargetUrl && isAuthMetaHatchSessionUrl(new URL(safeTargetUrl))) {
        res.redirect(303, `/muse-web/${containerId}/`);
        return;
      }
      if (!safeTargetUrl) {
        res
          .status(400)
          .type("text/plain")
          .send("Target URL ditolak oleh kebijakan keamanan.");
        return;
      }

      const syntheticHeaders = new Headers();
      for (const [rawKey, rawVal] of Object.entries(req.headers)) {
        if (typeof rawVal === "string") {
          syntheticHeaders.set(rawKey, rawVal);
        }
      }
      const syntheticReq = new Request(
        `http://localhost/muse-web/${containerId}${cleanPathAndSearch}`,
        {
          method: req.method,
          headers: syntheticHeaders,
        }
      );

      const serializedCookies = serializeContainerCookies(containerId, site);
      const forwardHeaders = buildUpstreamGatewayHeaders(
        syntheticReq,
        site,
        subPath,
        cleanPathAndSearch,
        serializedCookies
      );

      const hasBody =
        req.method !== "GET" &&
        req.method !== "HEAD" &&
        Buffer.isBuffer(req.body) &&
        req.body.length > 0;

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15000);

      try {
        const upstream = await fetch(safeTargetUrl, {
          method: req.method,
          headers: forwardHeaders,
          body: hasBody ? new Uint8Array(req.body as Buffer) : undefined,
          redirect: "manual",
          signal: controller.signal,
        });

        const setCookies = extractSetCookieHeaders(upstream.headers);
        storeUpstreamCookies(containerId, setCookies, site);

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
              if (isPassiveAymhDiscoveryUrl(resolvedLoc)) {
                res.redirect(302, `/muse-web/${containerId}/?aymh_complete=1`);
                return;
              }
              const allowedRedirectSite = normalizeAllowedGatewaySite(locHost);
              if (allowedRedirectSite) {
                res.redirect(
                  upstream.status,
                  buildContainerGatewayPath(
                    containerId,
                    `${resolvedLoc.pathname}${resolvedLoc.search}`,
                    allowedRedirectSite
                  )
                );
                return;
              }
              res.redirect(
                302,
                `/muse-web/${containerId}/__external-sso?provider=${encodeURIComponent(
                  locHost
                )}&target=${encodeURIComponent(resolvedLoc.toString())}`
              );
              return;
            } catch {
              // Fall through if Location header is malformed
            }
          }
        }

        res.status(upstream.status);
        upstream.headers.forEach((val, key) => {
          if (!BLOCKED_RESPONSE_HEADERS.has(key.toLowerCase())) {
            res.setHeader(key, val);
          }
        });

        const contentTypeResp = (
          upstream.headers.get("content-type") ?? ""
        ).toLowerCase();

        if (req.method === "HEAD") {
          res.end();
          return;
        }

        if (contentTypeResp.includes("text/html")) {
          const rawHtml = await upstream.text();
          const shim = buildContainerHeadShim(
            containerId,
            site,
            cleanPathAndSearch
          );
          const injectedHtml = injectContainerShimIntoHtml(rawHtml, shim);

          res.type("text/html; charset=utf-8").send(injectedHtml);
          return;
        }

        const rawBuffer = Buffer.from(await upstream.arrayBuffer());
        res.send(rawBuffer);
      } catch {
        res
          .status(502)
          .type("text/html; charset=utf-8")
          .send(
            `<!doctype html><html lang="id"><body style="font-family:sans-serif;padding:24px;color:#334155"><h3>Gagal memuat halaman ${escapeHtml(
              site
            )}</h3><p>Periksa koneksi jaringan atau klik tombol Muat Ulang Tab di bilah atas.</p></body></html>`
          );
      } finally {
        clearTimeout(timeout);
      }
    }
  );

  app.use(express.json({ limit: "1mb" }));

  app.get("/api/health", (_req: Request, res: Response) => {
    res.json({ ok: true, version: "5.3.5", runtime: "node-express-local" });
  });

  app.get("/api/muse/container-info", (req: Request, res: Response) => {
    const containerId = String(req.query.containerId ?? "");
    if (!isValidContainerId(containerId)) {
      res.status(400).json({ error: "ID kontainer tidak valid." });
      return;
    }
    res.json({
      containerId,
      cookieCount: getContainerCookieCount(containerId),
    });
  });

  app.post(
    "/api/muse/clear-container-cookies",
    async (req: Request, res: Response) => {
      if (req.get("x-requested-with") !== "MuseHub") {
        res
          .status(403)
          .json({ error: "Header keamanan permintaan tidak valid." });
        return;
      }
      const { containerId } = req.body as { containerId?: string };
      if (!containerId || !isValidContainerId(containerId)) {
        res.status(400).json({ error: "ID kontainer tidak valid." });
        return;
      }
      containerCookieStore.delete(containerId);
      await persistContainerCookiesNow();
      res.json({ ok: true, containerId, cookieCount: 0 });
    }
  );

  app.post("/api/muse/session-reply", async (req: Request, res: Response) => {
    if (req.get("x-requested-with") !== "MuseHub") {
      res.status(403).json({
        error: "Header keamanan permintaan tidak valid.",
        code: "FORBIDDEN_ORIGIN",
      });
      return;
    }

    try {
      const { account, history, prompt } = req.body as {
        account?: AccountPayload;
        history?: HistoryTurn[];
        prompt?: string;
      };

      if (!account || !prompt || typeof prompt !== "string" || !prompt.trim()) {
        res.status(400).json({
          error: "Data akun dan pesan prompt wajib diisi.",
          code: "VALIDATION_ERROR",
        });
        return;
      }

      if (prompt.length > MAX_PROMPT_CHARS) {
        res.status(400).json({
          error: `Pesan prompt melebihi batas maksimal (${MAX_PROMPT_CHARS} karakter).`,
          code: "PAYLOAD_TOO_LARGE",
        });
        return;
      }

      const rateCheck = checkAiRateLimit(req.ip || "studio");
      if (!rateCheck.allowed) {
        res.setHeader("Retry-After", String(rateCheck.retryAfterSec));
        res.status(429).json({
          error: `Batas laju permintaan AI tercapai (maksimal ${AI_RATE_MAX_REQUESTS} panggilan per menit). Coba lagi dalam ${rateCheck.retryAfterSec} detik.`,
          code: "RATE_LIMIT_EXCEEDED",
          retryAfterSec: rateCheck.retryAfterSec,
        });
        return;
      }

      const recentHistory = Array.isArray(history) ? history.slice(-10) : [];
      const transcript = recentHistory
        .map(
          (turn) =>
            `${String(turn.senderLabel ?? "").slice(0, 80)}: ${String(
              turn.content ?? ""
            ).slice(0, 2000)}`
        )
        .join("\n\n");

      const fullPrompt = transcript
        ? `Riwayat sesi kontainer akun ini:\n${transcript}\n\nInstruksi terbaru pengguna: ${prompt.trim()}`
        : prompt.trim();

      const safePersona = String(account.systemPrompt ?? "").slice(
        0,
        MAX_PERSONA_CHARS
      );
      const safeMemory = String(account.memoryContext ?? "").slice(
        0,
        MAX_MEMORY_CHARS
      );

      const systemInstruction = [
        `Anda adalah akun Muse AI terisolasi bernama "${String(
          account.name ?? ""
        ).slice(0, 80)}" (${String(account.handle ?? "").slice(0, 60)}).`,
        `Peran utama Anda: ${String(account.role ?? "").slice(0, 120)}.`,
        safePersona ? `Karakter & instruksi khusus akun: ${safePersona}` : "",
        safeMemory ? `Catatan memori & konteks akun ini: ${safeMemory}` : "",
        "Jawablah dalam Bahasa Indonesia yang jernih, terstruktur, ringkas (maksimal 2-3 paragraf atau poin taktis), dan tetap konsisten dengan identitas akun Muse AI Anda.",
      ]
        .filter(Boolean)
        .join("\n");

      const { text: replyText } = await generateGeminiContentEdge({
        apiKey: process.env.GEMINI_API_KEY,
        preferredModel: process.env.GEMINI_MODEL,
        systemInstruction,
        contents: fullPrompt,
      });

      if (!replyText) {
        res.status(502).json({
          error: "Akun Muse AI mengembalikan respons kosong.",
          code: "EMPTY_RESPONSE",
        });
        return;
      }

      res.json({
        reply: replyText,
        usage: {
          estimatedTokens: estimateTokenCount(
            systemInstruction,
            fullPrompt,
            replyText
          ),
          remainingWindowQuota: rateCheck.remaining,
        },
      });
    } catch (err) {
      const mapped = mapApiError(err);
      res
        .status(mapped.status)
        .json({ error: mapped.message, code: mapped.code });
    }
  });

  app.post("/api/muse/bridge-turn", async (req: Request, res: Response) => {
    if (req.get("x-requested-with") !== "MuseHub") {
      res.status(403).json({
        error: "Header keamanan permintaan tidak valid.",
        code: "FORBIDDEN_ORIGIN",
      });
      return;
    }

    try {
      const {
        targetAccount,
        partnerAccounts,
        bridgeTopic,
        threadMessages,
        instruction,
      } = req.body as {
        targetAccount?: AccountPayload;
        partnerAccounts?: AccountPayload[];
        bridgeTopic?: string;
        threadMessages?: Array<{
          senderName: string;
          senderHandle: string;
          content: string;
        }>;
        instruction?: string;
      };

      if (!targetAccount) {
        res.status(400).json({
          error: "Akun tujuan pada Muse Chat Bridge wajib dipilih.",
          code: "VALIDATION_ERROR",
        });
        return;
      }

      if (
        typeof instruction === "string" &&
        instruction.length > MAX_PROMPT_CHARS
      ) {
        res.status(400).json({
          error: `Instruksi jembatan melebihi batas maksimal (${MAX_PROMPT_CHARS} karakter).`,
          code: "PAYLOAD_TOO_LARGE",
        });
        return;
      }

      const rateCheck = checkAiRateLimit(req.ip || "studio");
      if (!rateCheck.allowed) {
        res.setHeader("Retry-After", String(rateCheck.retryAfterSec));
        res.status(429).json({
          error: `Batas laju estafet AI tercapai (maksimal ${AI_RATE_MAX_REQUESTS} panggilan per menit). Coba lagi dalam ${rateCheck.retryAfterSec} detik.`,
          code: "RATE_LIMIT_EXCEEDED",
          retryAfterSec: rateCheck.retryAfterSec,
        });
        return;
      }

      const partnersSummary = (partnerAccounts ?? [])
        .filter((p) => p.id !== targetAccount.id)
        .slice(0, 10)
        .map(
          (p) =>
            `- ${String(p.name ?? "").slice(0, 80)} (${String(
              p.handle ?? ""
            ).slice(0, 60)}) — Peran: ${String(p.role ?? "").slice(0, 120)}`
        )
        .join("\n");

      const recentThread = Array.isArray(threadMessages)
        ? threadMessages.slice(-12)
        : [];
      const conversationLog = recentThread
        .map(
          (m) =>
            `[${String(m.senderName ?? "").slice(0, 80)} (${String(
              m.senderHandle ?? ""
            ).slice(0, 60)})]: ${String(m.content ?? "").slice(0, 2000)}`
        )
        .join("\n\n");

      const safePersona = String(targetAccount.systemPrompt ?? "").slice(
        0,
        MAX_PERSONA_CHARS
      );
      const safeMemory = String(targetAccount.memoryContext ?? "").slice(
        0,
        MAX_MEMORY_CHARS
      );
      const safeTopic = String(bridgeTopic ?? "").slice(0, 600);

      const systemInstruction = [
        `Anda sedang berada di "Muse Chat Bridge" — ruang kolaborasi lintas akun Muse AI.`,
        `Identitas Anda saat ini: "${String(targetAccount.name ?? "").slice(
          0,
          80
        )}" (${String(targetAccount.handle ?? "").slice(0, 60)}), Peran: ${String(
          targetAccount.role ?? ""
        ).slice(0, 120)}.`,
        safePersona ? `Gaya kerja Anda: ${safePersona}` : "",
        safeMemory ? `Memori internal akun Anda: ${safeMemory}` : "",
        partnersSummary
          ? `Akun Muse AI lain yang terhubung di jembatan ini:\n${partnersSummary}`
          : "",
        safeTopic ? `Topik kolaborasi jembatan: ${safeTopic}` : "",
        "Tugas Anda: Tanggapi pesan sebelumnya secara langsung, tambahkan perspektif keahlian unik akun Anda, dan berikan umpan konstruktif atau langkah lanjutan yang bisa langsung dieksekusi oleh akun Muse rekan Anda. Gunakan Bahasa Indonesia yang tajam, kolaboratif, dan ringkas (maksimal 160 kata).",
      ]
        .filter(Boolean)
        .join("\n");

      const contents = [
        conversationLog
          ? `Log percakapan lintas akun sejauh ini:\n${conversationLog}`
          : "",
        instruction
          ? `Arahan saat ini untuk ${String(targetAccount.name ?? "").slice(
              0,
              80
            )}: ${instruction}`
          : "Berikan kontribusi terbaik akun Anda untuk melanjutkan kolaborasi ini.",
      ]
        .filter(Boolean)
        .join("\n\n");

      const { text: replyText } = await generateGeminiContentEdge({
        apiKey: process.env.GEMINI_API_KEY,
        preferredModel: process.env.GEMINI_MODEL,
        systemInstruction,
        contents,
      });

      if (!replyText) {
        res.status(502).json({
          error: "Respons jembatan Muse Chat kosong.",
          code: "EMPTY_RESPONSE",
        });
        return;
      }

      res.json({
        reply: replyText,
        usage: {
          estimatedTokens: estimateTokenCount(
            systemInstruction,
            contents,
            replyText
          ),
          remainingWindowQuota: rateCheck.remaining,
        },
      });
    } catch (err) {
      const mapped = mapApiError(err);
      res
        .status(mapped.status)
        .json({ error: mapped.message, code: mapped.code });
    }
  });

  app.post("/api/muse/distill-pattern", async (req: Request, res: Response) => {
    if (req.get("x-requested-with") !== "MuseHub") {
      res.status(403).json({
        error: "Header keamanan permintaan tidak valid.",
        code: "FORBIDDEN_ORIGIN",
      });
      return;
    }

    try {
      const { transcript, contextHint, projectHint } = req.body as {
        transcript?: string;
        contextHint?: string;
        projectHint?: string;
      };

      if (!transcript || typeof transcript !== "string" || !transcript.trim()) {
        res.status(400).json({
          error:
            "Transkrip percakapan atau hasil kerja wajib diisi untuk diekstrak.",
          code: "VALIDATION_ERROR",
        });
        return;
      }

      if (transcript.length > MAX_PROMPT_CHARS) {
        res.status(400).json({
          error: `Teks sumber melebihi batas maksimal (${MAX_PROMPT_CHARS} karakter).`,
          code: "PAYLOAD_TOO_LARGE",
        });
        return;
      }

      const rateCheck = checkAiRateLimit(req.ip || "studio");
      if (!rateCheck.allowed) {
        res.setHeader("Retry-After", String(rateCheck.retryAfterSec));
        res.status(429).json({
          error: `Batas laju ekstraksi AI tercapai (maksimal ${AI_RATE_MAX_REQUESTS} panggilan per menit). Coba lagi dalam ${rateCheck.retryAfterSec} detik.`,
          code: "RATE_LIMIT_EXCEEDED",
          retryAfterSec: rateCheck.retryAfterSec,
        });
        return;
      }

      const rawHint =
        typeof contextHint === "string" && contextHint.trim()
          ? contextHint
          : typeof projectHint === "string"
            ? projectHint
            : "";
      const safeHint = rawHint.trim().slice(0, 1200);

      const systemInstruction = [
        "Anda adalah Arsitek Rekayasa Utama di MuseHub Shared Engineering Cortex.",
        "Tugas Anda: Ekstrak intisari teknis, standar arsitektur, aturan alur kerja, dan pelajaran penting dari transkrip percakapan atau hasil kerja akun Muse AI agar dapat diwariskan ke proyek dan akun baru.",
        "Gunakan Bahasa Indonesia yang padat, presisi, dan langsung siap diterapkan (poin-poin singkat diawali tanda '-').",
        "Batasi panjang setiap bagian: summary <= 320 karakter, architecturePatterns <= 460 karakter, workflowRules <= 400 karakter, lessonsLearned <= 400 karakter.",
      ].join("\n");

      const promptContents = [
        safeHint ? `Konteks Akun / Proyek Sumber:\n${safeHint}` : "",
        `Transkrip / Output yang Akan Diekstrak:\n${transcript.trim()}`,
      ]
        .filter(Boolean)
        .join("\n\n");

      const { text: rawJson } = await generateGeminiContentEdge({
        apiKey: process.env.GEMINI_API_KEY,
        preferredModel: process.env.GEMINI_MODEL,
        systemInstruction,
        contents: promptContents,
        responseMimeType: "application/json",
        responseSchema: {
          type: "OBJECT",
          properties: {
            suggestedName: {
              type: "STRING",
              description:
                "Usulan nama singkat kapsul pola proyek (maksimal 60 karakter).",
            },
            summary: {
              type: "STRING",
              description:
                "Ringkasan 1-2 kalimat mengenai tujuan dan ruang lingkup pola proyek.",
            },
            architecturePatterns: {
              type: "STRING",
              description:
                "Daftar poin pola arsitektur, modularitas, atau struktur data yang terbukti efektif.",
            },
            workflowRules: {
              type: "STRING",
              description:
                "Daftar poin aturan alur kerja, kolaborasi lintas akun, atau standar validasi.",
            },
            lessonsLearned: {
              type: "STRING",
              description:
                "Daftar poin pelajaran penting, pencegahan bug/regresi, atau batasan sistem.",
            },
          },
          required: [
            "suggestedName",
            "summary",
            "architecturePatterns",
            "workflowRules",
            "lessonsLearned",
          ],
        },
      });

      if (!rawJson) {
        res.status(502).json({
          error: "Model ekstraksi mengembalikan respons kosong.",
          code: "EMPTY_RESPONSE",
        });
        return;
      }

      let parsedPattern: Record<string, unknown>;
      try {
        const cleanedJson = rawJson
          .replace(/^```json\s*/i, "")
          .replace(/^```\s*/i, "")
          .replace(/\s*```$/i, "")
          .trim();
        parsedPattern = JSON.parse(cleanedJson) as Record<string, unknown>;
      } catch {
        res.status(502).json({
          error: "Gagal mengurai struktur JSON hasil ekstraksi pola.",
          code: "PARSE_ERROR",
        });
        return;
      }

      const pattern = {
        suggestedName: String(parsedPattern.suggestedName ?? "Kapsul Pola Baru")
          .trim()
          .slice(0, 80),
        summary: String(parsedPattern.summary ?? "").trim().slice(0, 380),
        architecturePatterns: String(
          parsedPattern.architecturePatterns ?? ""
        )
          .trim()
          .slice(0, 520),
        workflowRules: String(parsedPattern.workflowRules ?? "")
          .trim()
          .slice(0, 450),
        lessonsLearned: String(parsedPattern.lessonsLearned ?? "")
          .trim()
          .slice(0, 450),
      };

      res.json({
        pattern,
        distilled: pattern,
        usage: {
          estimatedTokens: estimateTokenCount(
            systemInstruction,
            promptContents,
            rawJson
          ),
          remainingWindowQuota: rateCheck.remaining,
        },
      });
    } catch (err) {
      const mapped = mapApiError(err);
      res
        .status(mapped.status)
        .json({ error: mapped.message, code: mapped.code });
    }
  });

  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("*", (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`MuseHub server listening on http://localhost:${PORT}`);
  });
}

startServer();
