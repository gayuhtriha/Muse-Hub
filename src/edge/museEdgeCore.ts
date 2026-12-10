import {
  ALLOWED_GATEWAY_ORIGINS,
  buildContainerStoragePrefix,
  isValidContainerId,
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

export const MAX_CONTAINERS = 50;
export const MAX_COOKIES_PER_CONTAINER = 50;
export const MAX_COOKIE_VALUE_LEN = 4096;
export const COOKIE_KV_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days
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

const memoryCookieFallback = new Map<string, Record<string, string>>();
const aiRateWindowByClient = new Map<string, number[]>();

function cookieKvKey(containerId: string): string {
  return `cookies:${containerId}`;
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
    clean[k.trim()] = v;
    count += 1;
  }
  return clean;
}

export async function loadContainerCookieJar(
  env: MuseEdgeEnv,
  containerId: string
): Promise<Record<string, string>> {
  if (!isValidContainerId(containerId)) return {};
  if (env.MUSEHUB_KV) {
    try {
      const raw = await env.MUSEHUB_KV.get(cookieKvKey(containerId));
      if (raw) {
        const parsed = sanitizeCookieRecord(JSON.parse(raw));
        memoryCookieFallback.set(containerId, parsed);
        return parsed;
      }
      return {};
    } catch {
      // Fall back to isolate memory store if KV read fails transiently
    }
  }
  return { ...(memoryCookieFallback.get(containerId) ?? {}) };
}

export async function saveContainerCookieJar(
  env: MuseEdgeEnv,
  containerId: string,
  jar: Record<string, string>
): Promise<void> {
  if (!isValidContainerId(containerId)) return;
  const clean = sanitizeCookieRecord(jar);
  const entries = Object.keys(clean);

  if (entries.length === 0) {
    memoryCookieFallback.delete(containerId);
    if (env.MUSEHUB_KV) {
      await env.MUSEHUB_KV.delete(cookieKvKey(containerId)).catch(() => {});
    }
    return;
  }

  if (
    !memoryCookieFallback.has(containerId) &&
    memoryCookieFallback.size >= MAX_CONTAINERS
  ) {
    const oldest = memoryCookieFallback.keys().next().value;
    if (oldest) memoryCookieFallback.delete(oldest);
  }
  memoryCookieFallback.set(containerId, clean);

  if (env.MUSEHUB_KV) {
    await env.MUSEHUB_KV.put(
      cookieKvKey(containerId),
      JSON.stringify(clean),
      { expirationTtl: COOKIE_KV_TTL_SECONDS }
    ).catch(() => {});
  }
}

export async function clearContainerCookieJar(
  env: MuseEdgeEnv,
  containerId: string
): Promise<void> {
  if (!isValidContainerId(containerId)) return;
  memoryCookieFallback.delete(containerId);
  if (env.MUSEHUB_KV) {
    await env.MUSEHUB_KV.delete(cookieKvKey(containerId)).catch(() => {});
  }
}

export function applyUpstreamSetCookiesToJar(
  existingJar: Record<string, string>,
  setCookieHeaders: string[]
): { jar: Record<string, string>; mutated: boolean } {
  if (!setCookieHeaders || setCookieHeaders.length === 0) {
    return { jar: existingJar, mutated: false };
  }
  const nextJar: Record<string, string> = { ...existingJar };
  let mutated = false;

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
    if (
      cookieVal === "" ||
      lowerAttrs.includes("max-age=0") ||
      lowerAttrs.includes("max-age=-")
    ) {
      if (Object.prototype.hasOwnProperty.call(nextJar, cookieName)) {
        delete nextJar[cookieName];
        mutated = true;
      }
      continue;
    }

    const keys = Object.keys(nextJar);
    if (
      !Object.prototype.hasOwnProperty.call(nextJar, cookieName) &&
      keys.length >= MAX_COOKIES_PER_CONTAINER
    ) {
      delete nextJar[keys[0]];
    }
    if (nextJar[cookieName] !== cookieVal) {
      nextJar[cookieName] = cookieVal;
      mutated = true;
    }
  }

  return { jar: nextJar, mutated };
}

export function serializeCookieJarHeader(jar: Record<string, string>): string {
  const pairs: string[] = [];
  for (const [k, v] of Object.entries(jar)) {
    if (k && v) pairs.push(`${k}=${v}`);
  }
  return pairs.join("; ");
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

export function buildContainerHeadShim(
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
      if (typeof input === "string") {
        input = toGatewayUrl(input);
      } else if (typeof Request !== "undefined" && input instanceof Request) {
        var rewritten = toGatewayUrl(input.url);
        if (rewritten !== input.url) input = new Request(rewritten, input);
      }
      return origFetch.call(this, input, init);
    };
  }

  var origXhrOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function(method, url) {
    var args = Array.prototype.slice.call(arguments);
    if (typeof url === "string") args[1] = toGatewayUrl(url);
    return origXhrOpen.apply(this, args);
  };

  if (navigator && typeof navigator.sendBeacon === "function") {
    var origBeacon = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = function(url, data) {
      return origBeacon(typeof url === "string" ? toGatewayUrl(url) : url, data);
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

  document.addEventListener("submit", function(ev) {
    var form = ev.target;
    if (!form || !form.getAttribute) return;
    var rawAction = form.getAttribute("action") || window.location.pathname;
    var dest = toNavigationUrl(rawAction);
    if (dest && dest !== rawAction) form.setAttribute("action", dest);
  }, true);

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
  request: Request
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

  try {
    const upstream = await fetch(safeUpstreamUrl, {
      method: request.method,
      redirect: "follow",
      headers: {
        "User-Agent":
          request.headers.get("user-agent") ||
          "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        Accept: request.headers.get("accept") || "*/*",
      },
    });

    const outHeaders = new Headers();
    upstream.headers.forEach((val, key) => {
      if (!BLOCKED_RESPONSE_HEADERS.has(key.toLowerCase())) {
        outHeaders.set(key, val);
      }
    });

    if (request.method === "HEAD") {
      return new Response(null, { status: upstream.status, headers: outHeaders });
    }
    return new Response(upstream.body, {
      status: upstream.status,
      headers: outHeaders,
    });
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
    return new Response(
      renderExternalSsoNoticeHtml(containerId, parsedTarget.toString()),
      {
        status: 200,
        headers: { "Content-Type": "text/html; charset=utf-8" },
      }
    );
  }

  const site: "muse.ai" | "musechat.ai" =
    reqUrl.searchParams.get("__site") === "musechat.ai"
      ? "musechat.ai"
      : "muse.ai";
  const upstreamOrigin = ALLOWED_GATEWAY_ORIGINS[site];

  const cleanParams = new URLSearchParams(reqUrl.searchParams);
  cleanParams.delete("__site");
  const qs = cleanParams.toString();
  const cleanPathAndSearch = `${subPath}${qs ? `?${qs}` : ""}`;

  const safeTargetUrl = resolveSafeGatewayTarget(site, cleanPathAndSearch);
  if (!safeTargetUrl) {
    return new Response("Target URL ditolak oleh kebijakan keamanan.", {
      status: 400,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  const forwardHeaders = new Headers({
    "User-Agent":
      request.headers.get("user-agent") ||
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    Accept:
      request.headers.get("accept") ||
      "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language":
      request.headers.get("accept-language") ||
      "id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7",
    Referer: `${upstreamOrigin}/`,
  });

  if (request.method !== "GET" && request.method !== "HEAD") {
    forwardHeaders.set("Origin", upstreamOrigin);
  }

  const contentTypeReq = request.headers.get("content-type");
  if (contentTypeReq) {
    forwardHeaders.set("Content-Type", contentTypeReq);
  }

  request.headers.forEach((rawVal, rawKey) => {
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
      forwardHeaders.set(k, rawVal);
    }
  });

  const existingJar = await loadContainerCookieJar(env, containerId);
  const serializedCookies = serializeCookieJarHeader(existingJar);
  if (serializedCookies) {
    forwardHeaders.set("Cookie", serializedCookies);
  }

  const hasBody = request.method !== "GET" && request.method !== "HEAD";

  try {
    const upstream = await fetch(safeTargetUrl, {
      method: request.method,
      headers: forwardHeaders,
      body: hasBody ? request.body : undefined,
      redirect: "manual",
    });

    const setCookies =
      typeof (upstream.headers as Headers & { getSetCookie?: () => string[] })
        .getSetCookie === "function"
        ? (
            upstream.headers as Headers & { getSetCookie: () => string[] }
          ).getSetCookie()
        : upstream.headers.get("set-cookie")
          ? [upstream.headers.get("set-cookie") as string]
          : [];

    if (setCookies.length > 0) {
      const { jar: updatedJar, mutated } = applyUpstreamSetCookiesToJar(
        existingJar,
        setCookies
      );
      if (mutated) {
        const savePromise = saveContainerCookieJar(env, containerId, updatedJar);
        if (typeof ctx.waitUntil === "function") {
          ctx.waitUntil(savePromise);
        } else {
          await savePromise;
        }
      }
    }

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
            return new Response(null, {
              status: upstream.status,
              headers: {
                Location: `/muse-web/${containerId}${resolvedLoc.pathname}${resolvedLoc.search}`,
              },
            });
          }
          if (locHost === "musechat.ai" || locHost === "www.musechat.ai") {
            const sep = resolvedLoc.search ? "&" : "?";
            return new Response(null, {
              status: upstream.status,
              headers: {
                Location: `/muse-web/${containerId}${resolvedLoc.pathname}${resolvedLoc.search}${sep}__site=musechat.ai`,
              },
            });
          }
          return new Response(null, {
            status: 302,
            headers: {
              Location: `/muse-web/${containerId}/__external-sso?provider=${encodeURIComponent(
                locHost
              )}&target=${encodeURIComponent(resolvedLoc.toString())}`,
            },
          });
        } catch {
          // Fall through if Location header is malformed
        }
      }
    }

    const outHeaders = new Headers();
    upstream.headers.forEach((val, key) => {
      if (!BLOCKED_RESPONSE_HEADERS.has(key.toLowerCase())) {
        outHeaders.set(key, val);
      }
    });

    if (request.method === "HEAD") {
      return new Response(null, { status: upstream.status, headers: outHeaders });
    }

    const contentTypeResp = (
      upstream.headers.get("content-type") ?? ""
    ).toLowerCase();

    if (contentTypeResp.includes("text/html")) {
      const rawHtml = await upstream.text();
      const shim = buildContainerHeadShim(
        containerId,
        site,
        cleanPathAndSearch
      );
      const injectedHtml = /<head[^>]*>/i.test(rawHtml)
        ? rawHtml.replace(/<head[^>]*>/i, (m) => `${m}${shim}`)
        : `${shim}${rawHtml}`;

      outHeaders.set("Content-Type", "text/html; charset=utf-8");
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
