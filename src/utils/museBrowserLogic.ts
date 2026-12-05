export interface BrowserTabState {
  tabId: string;
  accountId: string;
  currentUrl: string;
  frameUrl: string;
  history: string[];
  historyIndex: number;
  reloadNonce: number;
}

export interface SanitizedUrlResult {
  valid: boolean;
  url: string;
  hostname: string;
  pathnameAndSearch: string;
  gatewaySite: "muse.ai" | "musechat.ai" | null;
  error?: string;
}

export const ALLOWED_GATEWAY_ORIGINS: Record<"muse.ai" | "musechat.ai", string> = {
  "muse.ai": "https://muse.ai",
  "musechat.ai": "https://musechat.ai",
};

export function isValidContainerId(containerId: string): boolean {
  return /^CTR-\d{2,4}$/.test(containerId);
}

/**
 * Safely resolves an untrusted relative sub-path against an allowlisted upstream origin.
 * Blocks protocol-relative URLs (//evil.com), backslash tricks (/\evil.com), and origin escapes.
 */
export function resolveSafeGatewayTarget(
  site: "muse.ai" | "musechat.ai",
  rawSubPath: string
): string | null {
  const baseOrigin = ALLOWED_GATEWAY_ORIGINS[site];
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
    let gatewaySite: "muse.ai" | "musechat.ai" | null = null;
    if (hostLower === "muse.ai" || hostLower === "www.muse.ai") {
      gatewaySite = "muse.ai";
    } else if (hostLower === "musechat.ai" || hostLower === "www.musechat.ai") {
      gatewaySite = "musechat.ai";
    }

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

  if (check.gatewaySite === "muse.ai") {
    return `/muse-web/${encodeURIComponent(containerId)}${check.pathnameAndSearch}`;
  }

  if (check.gatewaySite === "musechat.ai") {
    const sep = check.pathnameAndSearch.includes("?") ? "&" : "?";
    return `/muse-web/${encodeURIComponent(containerId)}${check.pathnameAndSearch}${sep}__site=musechat.ai`;
  }

  return `/muse-web/${encodeURIComponent(containerId)}/__external-sso?provider=${encodeURIComponent(
    check.hostname
  )}&target=${encodeURIComponent(check.url)}`;
}

export function createDefaultBrowserTab(
  accountId: string,
  initialUrl = "https://muse.ai/"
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
  };
}

export function navigateBrowserTab(
  tab: BrowserTabState,
  targetRawUrl: string
): { tab: BrowserTabState; error?: string } {
  const check = sanitizeBrowserUrl(targetRawUrl);
  if (!check.valid) {
    return { tab, error: check.error };
  }

  if (check.url === tab.currentUrl) {
    return {
      tab: {
        ...tab,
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
      currentUrl: check.url,
      frameUrl: check.url,
      history: nextHistory,
      historyIndex: nextHistory.length - 1,
    },
  };
}

export function reloadBrowserTab(tab: BrowserTabState): BrowserTabState {
  return {
    ...tab,
    frameUrl: tab.currentUrl,
    reloadNonce: tab.reloadNonce + 1,
  };
}

/**
 * Updates the displayed URL and history when an internal SPA navigation occurs inside the iframe,
 * without mutating `frameUrl` or `reloadNonce` so the live iframe DOM is not remounted.
 */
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

export function goBackBrowserTab(tab: BrowserTabState): BrowserTabState {
  if (tab.historyIndex <= 0) return tab;
  const nextIndex = tab.historyIndex - 1;
  const target = tab.history[nextIndex];
  return {
    ...tab,
    historyIndex: nextIndex,
    currentUrl: target,
    frameUrl: target,
    reloadNonce: tab.reloadNonce + 1,
  };
}

export function goForwardBrowserTab(tab: BrowserTabState): BrowserTabState {
  if (tab.historyIndex >= tab.history.length - 1) return tab;
  const nextIndex = tab.historyIndex + 1;
  const target = tab.history[nextIndex];
  return {
    ...tab,
    historyIndex: nextIndex,
    currentUrl: target,
    frameUrl: target,
    reloadNonce: tab.reloadNonce + 1,
  };
}
