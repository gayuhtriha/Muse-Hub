import "dotenv/config";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";
import {
  ALLOWED_GATEWAY_ORIGINS,
  buildContainerStoragePrefix,
  isValidContainerId,
  resolveSafeGatewayTarget,
} from "./src/utils/museBrowserLogic.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = path.resolve(__dirname, ".data");
const COOKIE_STORE_FILE = path.resolve(DATA_DIR, "container-cookies.json");
if (!COOKIE_STORE_FILE.startsWith(DATA_DIR + path.sep)) {
  throw new Error("Konfigurasi direktori penyimpanan cookie tidak valid.");
}

interface AccountPayload {
  id: string;
  name: string;
  handle: string;
  role: string;
  systemPrompt: string;
  memoryContext: string;
}

interface HistoryTurn {
  senderLabel: string;
  role: "user" | "assistant" | "bridge";
  content: string;
}

// Bounded isolated cookie jar per account container (CTR-01, CTR-02, ...) persisted to .data/container-cookies.json
const MAX_CONTAINERS = 50;
const MAX_COOKIES_PER_CONTAINER = 50;
const MAX_COOKIE_VALUE_LEN = 4096;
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
    await fs.promises.chmod(tmpFile, 0o600).catch(() => {
      // Ignore chmod errors on non-POSIX filesystems
    });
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

function storeUpstreamCookies(containerId: string, setCookieHeaders: string[]): void {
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
    if (cookieVal === "" || lowerAttrs.includes("max-age=0")) {
      if (jar.delete(cookieName)) {
        mutated = true;
      }
      continue;
    }

    if (!jar.has(cookieName) && jar.size >= MAX_COOKIES_PER_CONTAINER) {
      const oldestCookie = jar.keys().next().value;
      if (oldestCookie) jar.delete(oldestCookie);
    }
    if (jar.get(cookieName) !== cookieVal) {
      jar.set(cookieName, cookieVal);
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

function serializeContainerCookies(containerId: string): string {
  const jar = containerCookieStore.get(containerId);
  if (!jar || jar.size === 0) return "";
  const pairs: string[] = [];
  for (const [k, v] of jar.entries()) {
    pairs.push(`${k}=${v}`);
  }
  return pairs.join("; ");
}

function getContainerCookieCount(containerId: string): number {
  return containerCookieStore.get(containerId)?.size ?? 0;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderExternalSsoNoticeHtml(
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
      // Fallback to default muse.ai URL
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
    h1 {
      font-size: 18px;
      margin: 0 0 10px 0;
      line-height: 1.35;
    }
    p {
      font-size: 13.5px;
      line-height: 1.6;
      color: #334155;
      margin: 0 0 16px 0;
    }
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
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      align-items: center;
    }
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
    .btn-primary {
      background: #2563eb;
      color: #ffffff;
    }
    .btn-secondary {
      background: #f1f5f9;
      color: #0f172a;
      border-color: #cbd5e1;
    }
    .copied {
      font-size: 12px;
      color: #059669;
      display: none;
    }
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
      <a class="btn btn-primary" href="/muse-web/${safeContainer}/">Kembali ke Halaman muse.ai</a>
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

function buildContainerHeadShim(
  containerId: string,
  site: "muse.ai" | "musechat.ai",
  initialPathAndSearch: string
): string {
  const upstreamOrigin = ALLOWED_GATEWAY_ORIGINS[site];
  const storagePrefix = buildContainerStoragePrefix(containerId);
  const configJson = JSON.stringify({
    containerId,
    storagePrefix,
    site,
    upstreamOrigin,
    gatewayPrefix: `/muse-web/${containerId}`,
    initialPath: initialPathAndSearch || "/",
  }).replace(/</g, "\\u003c");

  return `<script>(function(){
  var CFG = ${configJson};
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
        getItem: function(key) {
          return rawStorage.getItem(PREFIX + String(key));
        },
        setItem: function(key, value) {
          rawStorage.setItem(PREFIX + String(key), String(value));
        },
        removeItem: function(key) {
          rawStorage.removeItem(PREFIX + String(key));
        },
        clear: function() {
          var toRemove = [];
          for (var i = 0; i < rawStorage.length; i++) {
            var k = rawStorage.key(i);
            if (typeof k === "string" && k.indexOf(PREFIX) === 0) {
              toRemove.push(k);
            }
          }
          for (var j = 0; j < toRemove.length; j++) {
            rawStorage.removeItem(toRemove[j]);
          }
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
          if (typeof prop === "string" && Object.prototype.hasOwnProperty.call(target, prop)) {
            return target[prop];
          }
          if (typeof prop === "symbol") return undefined;
          var val = rawStorage.getItem(PREFIX + String(prop));
          return val === null ? undefined : val;
        },
        set: function(target, prop, value) {
          if (typeof prop === "symbol" || Object.prototype.hasOwnProperty.call(target, prop) || prop === "length") {
            return false;
          }
          rawStorage.setItem(PREFIX + String(prop), String(value));
          return true;
        },
        deleteProperty: function(target, prop) {
          if (typeof prop === "symbol" || Object.prototype.hasOwnProperty.call(target, prop)) {
            return false;
          }
          rawStorage.removeItem(PREFIX + String(prop));
          return true;
        },
        has: function(target, prop) {
          if (prop === "length" || Object.prototype.hasOwnProperty.call(target, prop)) return true;
          if (typeof prop === "symbol") return false;
          return rawStorage.getItem(PREFIX + String(prop)) !== null;
        },
        ownKeys: function() {
          return scopedKeys();
        },
        getOwnPropertyDescriptor: function(_target, prop) {
          if (typeof prop === "string" && rawStorage.getItem(PREFIX + prop) !== null) {
            return {
              value: rawStorage.getItem(PREFIX + prop),
              writable: true,
              enumerable: true,
              configurable: true
            };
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

  var STATIC_PREFIXES = ["/_next/", "/images/", "/videos/", "/fonts/", "/i18n/", "/favicon.ico", "/muse-web/"];
  function isPassthroughStatic(p) {
    for (var i = 0; i < STATIC_PREFIXES.length; i++) {
      if (p === STATIC_PREFIXES[i] || p.indexOf(STATIC_PREFIXES[i]) === 0) return true;
    }
    return false;
  }
  function appendSiteParam(gwUrl) {
    if (CFG.site !== "musechat.ai") return gwUrl;
    return gwUrl + (gwUrl.indexOf("?") >= 0 ? "&" : "?") + "__site=musechat.ai";
  }
  function toGatewayUrl(raw) {
    if (!raw || typeof raw !== "string") return raw;
    if (raw.indexOf("#") === 0 || raw.indexOf("data:") === 0 || raw.indexOf("blob:") === 0 || raw.indexOf("mailto:") === 0) return raw;
    try {
      var u = new URL(raw, window.location.origin);
      var host = u.hostname.toLowerCase();
      if (u.origin === window.location.origin) {
        if (isPassthroughStatic(u.pathname)) return raw;
        return appendSiteParam(CFG.gatewayPrefix + u.pathname + u.search) + u.hash;
      }
      if (host === "muse.ai" || host === "www.muse.ai") {
        return "/muse-web/" + CFG.containerId + u.pathname + u.search + u.hash;
      }
      if (host === "musechat.ai" || host === "www.musechat.ai") {
        var base = "/muse-web/" + CFG.containerId + u.pathname + u.search;
        return base + (base.indexOf("?") >= 0 ? "&" : "?") + "__site=musechat.ai" + u.hash;
      }
    } catch (e) {}
    return raw;
  }
  function toNavigationUrl(raw) {
    try {
      var u = new URL(raw, window.location.origin);
      var host = u.hostname.toLowerCase();
      if (
        u.origin === window.location.origin ||
        host === "muse.ai" ||
        host === "www.muse.ai" ||
        host === "musechat.ai" ||
        host === "www.musechat.ai"
      ) {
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
  window.history.pushState = function(state, title, url) {
    var ret = origPush.apply(this, arguments);
    notifyParentUrl();
    return ret;
  };
  var origReplace = window.history.replaceState;
  window.history.replaceState = function(state, title, url) {
    var ret = origReplace.apply(this, arguments);
    notifyParentUrl();
    return ret;
  };
  window.addEventListener("popstate", notifyParentUrl);

  var origFetch = window.fetch;
  if (typeof origFetch === "function") {
    window.fetch = function(input, init) {
      if (typeof input === "string") {
        input = toGatewayUrl(input);
      } else if (typeof Request !== "undefined" && input instanceof Request) {
        var rewritten = toGatewayUrl(input.url);
        if (rewritten !== input.url) {
          input = new Request(rewritten, input);
        }
      }
      return origFetch.call(this, input, init);
    };
  }

  var origXhrOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function(method, url) {
    var args = Array.prototype.slice.call(arguments);
    if (typeof url === "string") {
      args[1] = toGatewayUrl(url);
    }
    return origXhrOpen.apply(this, args);
  };

  if (navigator && typeof navigator.sendBeacon === "function") {
    var origBeacon = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = function(url, data) {
      return origBeacon(typeof url === "string" ? toGatewayUrl(url) : url, data);
    };
  }

  window.open = function(url) {
    if (url) {
      window.location.assign(toNavigationUrl(String(url)));
    }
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

  document.addEventListener("submit", function(ev) {
    var form = ev.target;
    if (!form || !form.getAttribute) return;
    var rawAction = form.getAttribute("action") || window.location.pathname;
    var dest = toNavigationUrl(rawAction);
    if (dest && dest !== rawAction) {
      form.setAttribute("action", dest);
    }
  }, true);

  if (document.currentScript && document.currentScript.parentNode) {
    document.currentScript.parentNode.removeChild(document.currentScript);
  }
})();</script>`;
}

const BLOCKED_RESPONSE_HEADERS = new Set([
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

function createGenAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey.trim() === "" || apiKey === "MY_GEMINI_API_KEY") {
    const err = new Error(
      "API key belum dikonfigurasi. Silakan periksa kunci API Anda di panel Settings > Secrets."
    );
    (err as Error & { statusCode?: number; code?: string }).statusCode = 403;
    (err as Error & { statusCode?: number; code?: string }).code = "MISSING_API_KEY";
    throw err;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function mapApiError(error: unknown): { status: number; message: string; code: string } {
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
        "Akses layanan AI ditolak atau kunci API tidak valid. Silakan periksa konfigurasi kunci API di panel Settings > Secrets.",
    };
  }

  if (rawMessage.includes("429") || rawMessage.includes("RESOURCE_EXHAUSTED")) {
    return {
      status: 429,
      code: "QUOTA_EXCEEDED",
      message:
        "Kuota permintaan tercapai (429). Tingkatkan ke paket berbayar atau pilih kunci API dengan billing aktif melalui Settings > Secrets.",
    };
  }

  return {
    status: 500,
    code: "UPSTREAM_ERROR",
    message: `Gagal memproses respons akun Muse AI: ${rawMessage}`,
  };
}

async function proxyMuseStaticAsset(req: Request, res: Response, next: NextFunction) {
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

const AI_RATE_WINDOW_MS = 60_000;
const AI_RATE_MAX_REQUESTS = 20;
const MAX_TRACKED_CLIENTS = 128;
const aiRateWindowByClient = new Map<string, number[]>();

function checkAiRateLimit(clientKey: string): {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
} {
  const now = Date.now();
  const cutoff = now - AI_RATE_WINDOW_MS;

  if (!aiRateWindowByClient.has(clientKey) && aiRateWindowByClient.size >= MAX_TRACKED_CLIENTS) {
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

function estimateTokenCount(...segments: string[]): number {
  const totalChars = segments.reduce((sum, s) => sum + (s ? s.length : 0), 0);
  return Math.max(1, Math.ceil(totalChars / 4));
}

async function startServer() {
  loadPersistedContainerCookiesSync();

  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  // 1. Read-only static asset pass-through for https://muse.ai Next.js chunks, i18n & media
  app.use(["/_next", "/images", "/videos", "/fonts", "/i18n"], proxyMuseStaticAsset);
  app.get("/favicon.ico", proxyMuseStaticAsset);

  // 2. Per-Container Multi-Tab Web Gateway (/muse-web/:containerId/*)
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
        if (parsedTarget.protocol !== "https:" && parsedTarget.protocol !== "http:") {
          res.status(400).type("text/plain").send("Skema URL tidak diizinkan.");
          return;
        }
        res
          .status(200)
          .type("text/html; charset=utf-8")
          .send(renderExternalSsoNoticeHtml(containerId, parsedTarget.toString()));
        return;
      }

      const site: "muse.ai" | "musechat.ai" =
        req.query.__site === "musechat.ai" ? "musechat.ai" : "muse.ai";
      const upstreamOrigin = ALLOWED_GATEWAY_ORIGINS[site];

      // Strip internal __site parameter before forwarding to upstream
      const parsedLocal = new URL(req.url || "/", "http://localhost");
      parsedLocal.searchParams.delete("__site");
      const cleanPathAndSearch = `${parsedLocal.pathname || "/"}${parsedLocal.search || ""}`;

      const safeTargetUrl = resolveSafeGatewayTarget(site, cleanPathAndSearch);
      if (!safeTargetUrl) {
        res.status(400).type("text/plain").send("Target URL ditolak oleh kebijakan keamanan.");
        return;
      }

      const forwardHeaders: Record<string, string> = {
        "User-Agent":
          req.get("user-agent") ||
          "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        Accept:
          req.get("accept") ||
          "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language":
          req.get("accept-language") || "id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7",
        Referer: `${upstreamOrigin}/`,
      };

      if (req.method !== "GET" && req.method !== "HEAD") {
        forwardHeaders["Origin"] = upstreamOrigin;
      }

      const contentTypeReq = req.get("content-type");
      if (contentTypeReq) {
        forwardHeaders["Content-Type"] = contentTypeReq;
      }

      // Forward Next.js RSC and safe client x-* headers (excluding proxy/infra headers)
      for (const [rawKey, rawVal] of Object.entries(req.headers)) {
        if (typeof rawVal !== "string") continue;
        const k = rawKey.toLowerCase();
        if (
          k === "rsc" ||
          k.startsWith("next-") ||
          (k.startsWith("x-") &&
            !k.startsWith("x-forwarded-") &&
            !k.startsWith("x-real-") &&
            !k.startsWith("x-cloud-") &&
            !k.startsWith("x-appengine-"))
        ) {
          forwardHeaders[k] = rawVal;
        }
      }

      const serializedCookies = serializeContainerCookies(containerId);
      if (serializedCookies) {
        forwardHeaders["Cookie"] = serializedCookies;
      }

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

        const setCookies =
          typeof upstream.headers.getSetCookie === "function"
            ? upstream.headers.getSetCookie()
            : [];
        storeUpstreamCookies(containerId, setCookies);

        // Handle upstream redirects safely within the container gateway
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
              if (locHost === "muse.ai" || locHost === "www.muse.ai") {
                res.redirect(
                  upstream.status,
                  `/muse-web/${containerId}${resolvedLoc.pathname}${resolvedLoc.search}`
                );
                return;
              }
              if (locHost === "musechat.ai" || locHost === "www.musechat.ai") {
                const sep = resolvedLoc.search ? "&" : "?";
                res.redirect(
                  upstream.status,
                  `/muse-web/${containerId}${resolvedLoc.pathname}${resolvedLoc.search}${sep}__site=musechat.ai`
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
          const injectedHtml = /<head[^>]*>/i.test(rawHtml)
            ? rawHtml.replace(/<head[^>]*>/i, (match) => `${match}${shim}`)
            : `${shim}${rawHtml}`;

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

  // 3. JSON API Routes
  app.use(express.json({ limit: "1mb" }));

  app.get("/api/health", (_req: Request, res: Response) => {
    res.json({ ok: true });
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
        res.status(403).json({ error: "Header keamanan permintaan tidak valid." });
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

  const MAX_PROMPT_CHARS = 6000;
  const MAX_PERSONA_CHARS = 3000;
  const MAX_MEMORY_CHARS = 6000;

  // Single Isolated Muse Account Session Reply (for Ruang Kerja & Quick Bridge Drawer)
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

      const ai = createGenAiClient();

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

      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: fullPrompt,
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });

      const replyText = (response.text ?? "").trim();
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
      res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
    }
  });

  // Muse Chat Inter-Account Bridge Turn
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

      if (typeof instruction === "string" && instruction.length > MAX_PROMPT_CHARS) {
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

      const ai = createGenAiClient();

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

      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents,
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });

      const replyText = (response.text ?? "").trim();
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
      res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
    }
  });

  // Distill Conversation Transcript or Web Output into Structured Project Capsule Pattern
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
          error: "Transkrip percakapan atau hasil kerja wajib diisi untuk diekstrak.",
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

      const ai = createGenAiClient();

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

      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: promptContents,
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              suggestedName: {
                type: Type.STRING,
                description:
                  "Usulan nama singkat kapsul pola proyek (maksimal 60 karakter).",
              },
              summary: {
                type: Type.STRING,
                description:
                  "Ringkasan 1-2 kalimat mengenai tujuan dan ruang lingkup pola proyek.",
              },
              architecturePatterns: {
                type: Type.STRING,
                description:
                  "Daftar poin pola arsitektur, modularitas, atau struktur data yang terbukti efektif.",
              },
              workflowRules: {
                type: Type.STRING,
                description:
                  "Daftar poin aturan alur kerja, kolaborasi lintas akun, atau standar validasi.",
              },
              lessonsLearned: {
                type: Type.STRING,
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
        },
      });

      const rawJson = (response.text ?? "").trim();
      if (!rawJson) {
        res.status(502).json({
          error: "Model ekstraksi mengembalikan respons kosong.",
          code: "EMPTY_RESPONSE",
        });
        return;
      }

      let parsedPattern: Record<string, unknown>;
      try {
        parsedPattern = JSON.parse(rawJson) as Record<string, unknown>;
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
      res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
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
