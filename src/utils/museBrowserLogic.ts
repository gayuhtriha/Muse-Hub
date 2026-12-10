export type TabLifecycleStatus = "active" | "hibernated";

export type GatewaySite = string;

export interface BrowserTabState {
  tabId: string;
  accountId: string;
  currentUrl: string;
  frameUrl: string;
  history: string[];
  historyIndex: number;
  reloadNonce: number;
  status?: TabLifecycleStatus;
  lastAccessedAt?: number;
}

export const DEFAULT_MAX_ACTIVE_IFRAMES = 4;
export const MIN_ACTIVE_IFRAMES = 2;
export const MAX_ACTIVE_IFRAMES_CAP = 8;

export function clampMaxActiveIframes(raw: number): number {
  if (!Number.isFinite(raw)) return DEFAULT_MAX_ACTIVE_IFRAMES;
  return Math.min(
    MAX_ACTIVE_IFRAMES_CAP,
    Math.max(MIN_ACTIVE_IFRAMES, Math.round(raw))
  );
}

export function buildContainerStoragePrefix(containerId: string): string {
  return `__musehub_${containerId}__:`;
}

export interface ScopedStorageAdapter {
  readonly length: number;
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
  clear: () => void;
  key: (index: number) => string | null;
}

export function createScopedStorageAdapter(
  backingStore: Map<string, string>,
  containerId: string
): ScopedStorageAdapter {
  const prefix = buildContainerStoragePrefix(containerId);
  const getScopedKeys = (): string[] => {
    const keys: string[] = [];
    for (const k of backingStore.keys()) {
      if (k.startsWith(prefix)) {
        keys.push(k.slice(prefix.length));
      }
    }
    return keys;
  };

  return {
    get length() {
      return getScopedKeys().length;
    },
    getItem(key: string): string | null {
      const val = backingStore.get(`${prefix}${String(key)}`);
      return val === undefined ? null : val;
    },
    setItem(key: string, value: string): void {
      backingStore.set(`${prefix}${String(key)}`, String(value));
    },
    removeItem(key: string): void {
      backingStore.delete(`${prefix}${String(key)}`);
    },
    clear(): void {
      for (const k of Array.from(backingStore.keys())) {
        if (k.startsWith(prefix)) {
          backingStore.delete(k);
        }
      }
    },
    key(index: number): string | null {
      const keys = getScopedKeys();
      const idx = Math.trunc(index);
      return idx >= 0 && idx < keys.length ? keys[idx] : null;
    },
  };
}

export interface SanitizedUrlResult {
  valid: boolean;
  url: string;
  hostname: string;
  pathnameAndSearch: string;
  gatewaySite: GatewaySite | null;
  error?: string;
}

export const ALLOWED_GATEWAY_ORIGINS: Record<string, string> = {
  "muse.ai": "https://muse.ai",
  "auth.muse.ai": "https://auth.muse.ai",
  "api.muse.ai": "https://api.muse.ai",
  "preview.muse.ai": "https://preview.muse.ai",
  "auth.meta.com": "https://auth.meta.com",
  "agent.meta.ai": "https://agent.meta.ai",
  "production.museai.com": "https://production.museai.com",
  "musechat.ai": "https://musechat.ai",
};

/**
 * Validates and normalizes any official first-party Muse / Hatch hostname:
 * - `muse.ai` and `*.muse.ai` (`auth.muse.ai`, `api.muse.ai`, `preview.muse.ai`)
 * - `auth.meta.com` (Meta Hatch OIDC & `/hatch/session/bootstrap/` session broker)
 * - `agent.meta.ai` (Meta Hatch SSO broker)
 * - `*.museai.com` (`production.museai.com`)
 * - `musechat.ai`
 * Strictly blocks arbitrary external domains, lookalikes (`evilmuse.ai`), IPs, and ports.
 */
export function normalizeAllowedGatewaySite(
  rawHostOrSite: unknown
): GatewaySite | null {
  if (typeof rawHostOrSite !== "string") return null;
  const host = rawHostOrSite.trim().toLowerCase();
  if (!host || host.length > 128) return null;
  if (host === "muse.ai" || host === "www.muse.ai") {
    return "muse.ai";
  }
  if (/^(?:[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?\.)+muse\.ai$/.test(host)) {
    return host;
  }
  if (host === "auth.meta.com") {
    return "auth.meta.com";
  }
  if (host === "agent.meta.ai") {
    return "agent.meta.ai";
  }
  if (
    host === "museai.com" ||
    /^(?:[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?\.)+museai\.com$/.test(host)
  ) {
    return host;
  }
  if (host === "musechat.ai" || host === "www.musechat.ai") {
    return "musechat.ai";
  }
  return null;
}

/**
 * Returns the registrable-domain cookie namespace prefix within a container's jar.
 * `muse.ai` / `*.muse.ai` uses `""` for 100% backward compatibility with existing KV jars,
 * while `auth.meta.com`, `agent.meta.ai`, `*.museai.com`, and `musechat.ai` are isolated
 * by domain group so cookies (such as `datr`) never collide or leak across root domains.
 */
export function getCookieDomainNamespacePrefix(site: GatewaySite): string {
  const normalized = normalizeAllowedGatewaySite(site) ?? "muse.ai";
  if (normalized === "muse.ai" || normalized.endsWith(".muse.ai")) {
    return "";
  }
  if (normalized === "auth.meta.com" || normalized.endsWith(".meta.com")) {
    return "@meta.com:";
  }
  if (normalized === "agent.meta.ai" || normalized.endsWith(".meta.ai")) {
    return "@meta.ai:";
  }
  if (normalized === "museai.com" || normalized.endsWith(".museai.com")) {
    return "@museai.com:";
  }
  if (normalized === "musechat.ai") {
    return "@musechat.ai:";
  }
  return `@${normalized}:`;
}

/**
 * Detects Meta's passive cross-domain AYMH ("Accounts You May Have") cookie-discovery
 * redirect hops (`auth.muse.ai/aymh/*`, `www.facebook.com/aymh/redirect*`, `www.instagram.com/aymh/*`).
 */
export function isPassiveAymhDiscoveryUrl(parsed: URL): boolean {
  const host = parsed.hostname.toLowerCase();
  const path = parsed.pathname.toLowerCase();
  if (path !== "/aymh" && !path.startsWith("/aymh/")) {
    return false;
  }
  return (
    host === "muse.ai" ||
    host.endsWith(".muse.ai") ||
    host === "facebook.com" ||
    host.endsWith(".facebook.com") ||
    host === "instagram.com" ||
    host.endsWith(".instagram.com") ||
    host === "meta.com" ||
    host.endsWith(".meta.com") ||
    host === "meta.ai" ||
    host.endsWith(".meta.ai")
  );
}

/**
 * Detects `https://auth.meta.com/hatch/session/*` POST-only bootstrap endpoints.
 * When accessed via GET (e.g. recovering from a legacy `/__external-sso` tab reload after OTP login),
 * the container redirects straight to `/muse-web/CTR-XX/` where the authenticated Muse session lives.
 */
export function isAuthMetaHatchSessionUrl(parsed: URL): boolean {
  return (
    parsed.hostname.toLowerCase() === "auth.meta.com" &&
    (parsed.pathname === "/hatch/session" ||
      parsed.pathname.startsWith("/hatch/session/"))
  );
}

export function getGatewayOriginForSite(site: GatewaySite): string | null {
  const normalized = normalizeAllowedGatewaySite(site);
  if (!normalized) return null;
  return ALLOWED_GATEWAY_ORIGINS[normalized] ?? `https://${normalized}`;
}

export function parseGatewaySiteParam(raw: unknown): GatewaySite {
  return normalizeAllowedGatewaySite(raw) ?? "muse.ai";
}

export function buildContainerGatewayPath(
  containerId: string,
  pathnameAndSearch: string,
  site: GatewaySite
): string {
  const normalizedSite = normalizeAllowedGatewaySite(site) ?? "muse.ai";
  const safePath = pathnameAndSearch.startsWith("/")
    ? pathnameAndSearch
    : `/${pathnameAndSearch}`;
  const base = `/muse-web/${encodeURIComponent(containerId)}${safePath}`;
  if (normalizedSite === "muse.ai") {
    return base;
  }
  const sep = safePath.includes("?") ? "&" : "?";
  return `${base}${sep}__site=${encodeURIComponent(normalizedSite)}`;
}

export function isValidContainerId(containerId: string): boolean {
  return /^CTR-\d{2,4}$/.test(containerId);
}

export function resolveSafeGatewayTarget(
  site: GatewaySite,
  rawSubPath: string
): string | null {
  const baseOrigin = getGatewayOriginForSite(site);
  if (!baseOrigin) return null;

  const cleaned = rawSubPath.trim();
  if (
    cleaned.startsWith("//") ||
    cleaned.startsWith("/\\") ||
    cleaned.startsWith("\\") ||
    /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(cleaned)
  ) {
    return null;
  }

  const normalizedRel = cleaned.startsWith("/") ? cleaned : `/${cleaned}`;

  try {
    const resolved = new URL(normalizedRel, baseOrigin);
    if (resolved.origin !== baseOrigin) {
      return null;
    }
    return resolved.toString();
  } catch {
    return null;
  }
}

export function sanitizeBrowserUrl(rawInput: string): SanitizedUrlResult {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      valid: false,
      url: "",
      hostname: "",
      pathnameAndSearch: "/",
      gatewaySite: null,
      error: "Alamat URL tidak boleh kosong.",
    };
  }

  if (/^(javascript|data|vbscript|file|blob):/i.test(trimmed)) {
    return {
      valid: false,
      url: "",
      hostname: "",
      pathnameAndSearch: "/",
      gatewaySite: null,
      error: "Skema URL tidak diizinkan demi keamanan sesi kontainer.",
    };
  }

  const withProtocol = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;

  try {
    const parsed = new URL(withProtocol);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return {
        valid: false,
        url: "",
        hostname: "",
        pathnameAndSearch: "/",
        gatewaySite: null,
        error: "Hanya protokol https:// atau http:// yang didukung.",
      };
    }

    if (!parsed.hostname || !parsed.hostname.includes(".")) {
      return {
        valid: false,
        url: "",
        hostname: "",
        pathnameAndSearch: "/",
        gatewaySite: null,
        error: "Masukkan domain yang valid (contoh: https://muse.ai/).",
      };
    }

    const hostLower = parsed.hostname.toLowerCase();
    const gatewaySite = normalizeAllowedGatewaySite(hostLower);
    const pathnameAndSearch = `${parsed.pathname || "/"}${parsed.search || ""}`;

    return {
      valid: true,
      url: parsed.toString(),
      hostname: hostLower,
      pathnameAndSearch,
      gatewaySite,
    };
  } catch {
    return {
      valid: false,
      url: "",
      hostname: "",
      pathnameAndSearch: "/",
      gatewaySite: null,
      error: "Format alamat URL tidak valid.",
    };
  }
}

export function buildIframeSrcForTab(
  containerId: string,
  targetUrl: string
): string {
  const check = sanitizeBrowserUrl(targetUrl);
  if (!check.valid) {
    return `/muse-web/${encodeURIComponent(containerId)}/`;
  }

  try {
    const parsed = new URL(check.url);
    if (isPassiveAymhDiscoveryUrl(parsed)) {
      return `/muse-web/${encodeURIComponent(containerId)}/?aymh_complete=1`;
    }
    if (isAuthMetaHatchSessionUrl(parsed)) {
      return `/muse-web/${encodeURIComponent(containerId)}/`;
    }
  } catch {
    // Fall through
  }

  if (check.gatewaySite) {
    return buildContainerGatewayPath(
      containerId,
      check.pathnameAndSearch,
      check.gatewaySite
    );
  }

  return `/muse-web/${encodeURIComponent(containerId)}/__external-sso?provider=${encodeURIComponent(
    check.hostname
  )}&target=${encodeURIComponent(check.url)}`;
}

export function createDefaultBrowserTab(
  accountId: string,
  initialUrl = "https://muse.ai/",
  nowTs = Date.now()
): BrowserTabState {
  const sanitized = sanitizeBrowserUrl(initialUrl);
  const startUrl = sanitized.valid ? sanitized.url : "https://muse.ai/";
  return {
    tabId: `tab-${accountId}`,
    accountId,
    currentUrl: startUrl,
    frameUrl: startUrl,
    history: [startUrl],
    historyIndex: 0,
    reloadNonce: 0,
    status: "active",
    lastAccessedAt: nowTs,
  };
}

export function isTabHibernated(tab: BrowserTabState): boolean {
  return tab.status === "hibernated";
}

export function rebalanceActiveTabs(
  tabs: BrowserTabState[],
  protectedAccountId: string,
  maxActiveIframes = DEFAULT_MAX_ACTIVE_IFRAMES
): BrowserTabState[] {
  const cap = clampMaxActiveIframes(maxActiveIframes);
  const activeCandidates = tabs
    .map((tab, index) => ({
      accountId: tab.accountId,
      status: tab.status ?? "active",
      lastAccessedAt: tab.lastAccessedAt ?? index,
      index,
    }))
    .filter((item) => item.status === "active");

  if (activeCandidates.length <= cap) {
    return tabs.map((t, idx) => ({
      ...t,
      status: t.status ?? "active",
      lastAccessedAt: t.lastAccessedAt ?? idx,
    }));
  }

  activeCandidates.sort((a, b) => {
    if (a.accountId === protectedAccountId) return -1;
    if (b.accountId === protectedAccountId) return 1;
    if (b.lastAccessedAt !== a.lastAccessedAt) {
      return b.lastAccessedAt - a.lastAccessedAt;
    }
    return b.index - a.index;
  });

  const allowedActiveIds = new Set(
    activeCandidates.slice(0, cap).map((item) => item.accountId)
  );

  return tabs.map((tab, idx) => {
    const currentStatus = tab.status ?? "active";
    if (currentStatus === "hibernated") {
      return {
        ...tab,
        status: "hibernated",
        lastAccessedAt: tab.lastAccessedAt ?? idx,
      };
    }
    if (allowedActiveIds.has(tab.accountId)) {
      return {
        ...tab,
        status: "active",
        lastAccessedAt: tab.lastAccessedAt ?? idx,
      };
    }
    return {
      ...tab,
      status: "hibernated",
      frameUrl: tab.currentUrl,
      lastAccessedAt: tab.lastAccessedAt ?? idx,
    };
  });
}

export function hibernateBrowserTab(
  tabs: BrowserTabState[],
  accountId: string
): BrowserTabState[] {
  return tabs.map((tab) =>
    tab.accountId === accountId
      ? {
          ...tab,
          status: "hibernated",
          frameUrl: tab.currentUrl,
        }
      : tab
  );
}

export function wakeAndFocusBrowserTab(
  tabs: BrowserTabState[],
  accountId: string,
  maxActiveIframes = DEFAULT_MAX_ACTIVE_IFRAMES,
  nowTs = Date.now()
): BrowserTabState[] {
  const touched = tabs.map((tab) => {
    if (tab.accountId !== accountId) return tab;
    const wasHibernated = tab.status === "hibernated";
    return {
      ...tab,
      status: "active" as const,
      frameUrl: wasHibernated ? tab.currentUrl : tab.frameUrl,
      reloadNonce: wasHibernated ? tab.reloadNonce + 1 : tab.reloadNonce,
      lastAccessedAt: nowTs,
    };
  });

  return rebalanceActiveTabs(touched, accountId, maxActiveIframes);
}

export function openOrFocusBrowserTab(
  tabs: BrowserTabState[],
  accountId: string,
  initialUrl = "https://muse.ai/",
  maxActiveIframes = DEFAULT_MAX_ACTIVE_IFRAMES,
  nowTs = Date.now()
): BrowserTabState[] {
  if (tabs.some((t) => t.accountId === accountId)) {
    return wakeAndFocusBrowserTab(tabs, accountId, maxActiveIframes, nowTs);
  }
  const appended = [
    ...tabs,
    createDefaultBrowserTab(accountId, initialUrl, nowTs),
  ];
  return rebalanceActiveTabs(appended, accountId, maxActiveIframes);
}

export function navigateBrowserTab(
  tab: BrowserTabState,
  targetRawUrl: string,
  nowTs = Date.now()
): { tab: BrowserTabState; error?: string } {
  const check = sanitizeBrowserUrl(targetRawUrl);
  if (!check.valid) {
    return { tab, error: check.error };
  }

  if (check.url === tab.currentUrl && tab.status !== "hibernated") {
    return {
      tab: {
        ...tab,
        status: "active",
        lastAccessedAt: nowTs,
        frameUrl: check.url,
        reloadNonce: tab.reloadNonce + 1,
      },
    };
  }

  const truncatedHistory = tab.history.slice(0, tab.historyIndex + 1);
  const nextHistory = [...truncatedHistory, check.url];

  return {
    tab: {
      ...tab,
      status: "active",
      lastAccessedAt: nowTs,
      currentUrl: check.url,
      frameUrl: check.url,
      history: nextHistory,
      historyIndex: nextHistory.length - 1,
    },
  };
}

export function reloadBrowserTab(
  tab: BrowserTabState,
  nowTs = Date.now()
): BrowserTabState {
  return {
    ...tab,
    status: "active",
    lastAccessedAt: nowTs,
    frameUrl: tab.currentUrl,
    reloadNonce: tab.reloadNonce + 1,
  };
}

export function syncInternalTabNavigation(
  tab: BrowserTabState,
  newRawUrl: string
): BrowserTabState {
  const check = sanitizeBrowserUrl(newRawUrl);
  if (!check.valid || !check.gatewaySite) {
    return tab;
  }
  if (check.url === tab.currentUrl) {
    return tab;
  }
  const truncatedHistory = tab.history.slice(0, tab.historyIndex + 1);
  const nextHistory = [...truncatedHistory, check.url];
  return {
    ...tab,
    currentUrl: check.url,
    history: nextHistory,
    historyIndex: nextHistory.length - 1,
  };
}

export function goBackBrowserTab(
  tab: BrowserTabState,
  nowTs = Date.now()
): BrowserTabState {
  if (tab.historyIndex <= 0) return tab;
  const nextIndex = tab.historyIndex - 1;
  const target = tab.history[nextIndex];
  return {
    ...tab,
    status: "active",
    lastAccessedAt: nowTs,
    historyIndex: nextIndex,
    currentUrl: target,
    frameUrl: target,
    reloadNonce: tab.reloadNonce + 1,
  };
}

export function goForwardBrowserTab(
  tab: BrowserTabState,
  nowTs = Date.now()
): BrowserTabState {
  if (tab.historyIndex >= tab.history.length - 1) return tab;
  const nextIndex = tab.historyIndex + 1;
  const target = tab.history[nextIndex];
  return {
    ...tab,
    status: "active",
    lastAccessedAt: nowTs,
    historyIndex: nextIndex,
    currentUrl: target,
    frameUrl: target,
    reloadNonce: tab.reloadNonce + 1,
  };
}
