import test from "node:test";
import assert from "node:assert/strict";
import {
  buildContainerGatewayPath,
  buildContainerStoragePrefix,
  buildIframeSrcForTab,
  clampMaxActiveIframes,
  createDefaultBrowserTab,
  createScopedStorageAdapter,
  goBackBrowserTab,
  goForwardBrowserTab,
  hibernateBrowserTab,
  isPassiveAymhDiscoveryUrl,
  isTabHibernated,
  isValidContainerId,
  navigateBrowserTab,
  normalizeAllowedGatewaySite,
  openOrFocusBrowserTab,
  parseGatewaySiteParam,
  rebalanceActiveTabs,
  reloadBrowserTab,
  resolveSafeGatewayTarget,
  sanitizeBrowserUrl,
  syncInternalTabNavigation,
  wakeAndFocusBrowserTab,
} from "./museBrowserLogic";

test("sanitizeBrowserUrl routes *.muse.ai through gateway and short-circuits passive AYMH discovery redirects", () => {
  const official = sanitizeBrowserUrl("https://muse.ai/");
  assert.equal(official.valid, true);
  assert.equal(official.gatewaySite, "muse.ai");
  assert.equal(
    buildIframeSrcForTab("CTR-01", "https://muse.ai/"),
    "/muse-web/CTR-01/"
  );

  // Passive AYMH URLs on auth.muse.ai / facebook.com / instagram.com short-circuit straight to ?aymh_complete=1
  assert.equal(
    isPassiveAymhDiscoveryUrl(
      new URL("https://auth.muse.ai/aymh/?origin=https%3A%2F%2Fmuse.ai")
    ),
    true
  );
  assert.equal(
    isPassiveAymhDiscoveryUrl(
      new URL("https://www.facebook.com/aymh/redirect/?next=https%3A%2F%2Fauth.muse.ai")
    ),
    true
  );
  assert.equal(
    isPassiveAymhDiscoveryUrl(new URL("https://www.facebook.com/oidc/?client_id=1")),
    false
  );
  assert.equal(
    isPassiveAymhDiscoveryUrl(new URL("https://muse.ai/api/auth/native/aymh-cards")),
    false
  );
  assert.equal(
    buildIframeSrcForTab(
      "CTR-01",
      "https://www.facebook.com/aymh/redirect/?next=1"
    ),
    "/muse-web/CTR-01/?aymh_complete=1"
  );

  const authOidc = sanitizeBrowserUrl("https://auth.muse.ai/oidc/start");
  assert.equal(authOidc.valid, true);
  assert.equal(authOidc.gatewaySite, "auth.muse.ai");
  assert.equal(
    buildIframeSrcForTab("CTR-01", authOidc.url),
    "/muse-web/CTR-01/oidc/start?__site=auth.muse.ai"
  );

  const apiDomain = sanitizeBrowserUrl(
    "https://api.muse.ai/patrique/pages/landing/images?locale=en"
  );
  assert.equal(
    buildContainerGatewayPath(
      "CTR-02",
      apiDomain.pathnameAndSearch,
      "api.muse.ai"
    ),
    "/muse-web/CTR-02/patrique/pages/landing/images?locale=en&__site=api.muse.ai"
  );

  assert.equal(normalizeAllowedGatewaySite("auth.muse.ai"), "auth.muse.ai");
  assert.equal(normalizeAllowedGatewaySite("www.muse.ai"), "muse.ai");
  assert.equal(normalizeAllowedGatewaySite("evilmuse.ai"), null);
  assert.equal(normalizeAllowedGatewaySite("muse.ai.evil.com"), null);
  assert.equal(parseGatewaySiteParam("auth.muse.ai"), "auth.muse.ai");
  assert.equal(parseGatewaySiteParam("evil.com"), "muse.ai");
});

test("resolveSafeGatewayTarget blocks protocol-relative, backslash, and origin escape attacks", () => {
  assert.equal(
    resolveSafeGatewayTarget("muse.ai", "/_next/static/chunk.js"),
    "https://muse.ai/_next/static/chunk.js"
  );
  assert.equal(
    resolveSafeGatewayTarget("auth.muse.ai", "/oidc/start"),
    "https://auth.muse.ai/oidc/start"
  );
  assert.equal(resolveSafeGatewayTarget("muse.ai", "//evil.com/pwn"), null);
  assert.equal(resolveSafeGatewayTarget("muse.ai", "/\\evil.com/pwn"), null);
  assert.equal(resolveSafeGatewayTarget("muse.ai", "http://127.0.0.1:3000"), null);
  assert.equal(resolveSafeGatewayTarget("muse.ai", "javascript:alert(1)"), null);
  assert.equal(isValidContainerId("CTR-01"), true);
  assert.equal(isValidContainerId("../CTR-01"), false);
});

test("sanitizeBrowserUrl blocks unsafe schemes and empty inputs", () => {
  assert.equal(sanitizeBrowserUrl("javascript:alert(1)").valid, false);
  assert.equal(sanitizeBrowserUrl("data:text/html,<h1>x</h1>").valid, false);
  assert.equal(sanitizeBrowserUrl("   ").valid, false);
});

test("browser tab history supports navigate, internal SPA sync, back, forward, and reload", () => {
  let tab = createDefaultBrowserTab("acc-strategist", "https://muse.ai/");
  assert.equal(tab.currentUrl, "https://muse.ai/");
  tab = syncInternalTabNavigation(tab, "https://muse.ai/blog");
  assert.equal(tab.currentUrl, "https://muse.ai/blog");
  tab = navigateBrowserTab(tab, "https://musechat.ai/").tab;
  assert.equal(tab.currentUrl, "https://musechat.ai/");
  tab = goBackBrowserTab(tab);
  assert.equal(tab.currentUrl, "https://muse.ai/blog");
  tab = goForwardBrowserTab(tab);
  assert.equal(tab.currentUrl, "https://musechat.ai/");
  const reloaded = reloadBrowserTab(tab);
  assert.equal(reloaded.reloadNonce, tab.reloadNonce + 1);
});

test("per-container storage sandbox isolates keys by CTR-XX and protects MuseHub v5 state on clear()", () => {
  const backing = new Map<string, string>([
    ["musehub_workspace_state_v5", '{"accounts":["protected"]}'],
    ["operatorNotes", '[{"id":"n1"}]'],
  ]);
  assert.equal(buildContainerStoragePrefix("CTR-01"), "__musehub_CTR-01__:");
  const ctr01 = createScopedStorageAdapter(backing, "CTR-01");
  const ctr02 = createScopedStorageAdapter(backing, "CTR-02");
  ctr01.setItem("sessionToken", "alpha-token");
  ctr02.setItem("sessionToken", "beta-token");
  ctr01.clear();
  assert.equal(ctr01.length, 0);
  assert.equal(ctr02.getItem("sessionToken"), "beta-token");
  assert.equal(
    backing.get("musehub_workspace_state_v5"),
    '{"accounts":["protected"]}'
  );
});

test("LRU tab hibernation engine evicts oldest background tab, preserves URL history, and wakes on demand", () => {
  assert.equal(clampMaxActiveIframes(1), 2);
  assert.equal(clampMaxActiveIframes(99), 8);
  let tabs = [] as ReturnType<typeof openOrFocusBrowserTab>;
  tabs = openOrFocusBrowserTab(tabs, "acc-1", "https://muse.ai/u1", 3, 1000);
  tabs = openOrFocusBrowserTab(tabs, "acc-2", "https://muse.ai/u2", 3, 2000);
  tabs = openOrFocusBrowserTab(tabs, "acc-3", "https://muse.ai/u3", 3, 3000);
  tabs = wakeAndFocusBrowserTab(tabs, "acc-1", 3, 3500);
  tabs = openOrFocusBrowserTab(tabs, "acc-4", "https://musechat.ai/", 3, 4000);
  assert.equal(isTabHibernated(tabs.find((t) => t.accountId === "acc-2")!), true);
  tabs = wakeAndFocusBrowserTab(tabs, "acc-2", 3, 5000);
  assert.equal(isTabHibernated(tabs.find((t) => t.accountId === "acc-2")!), false);
  tabs = hibernateBrowserTab(tabs, "acc-4");
  tabs = rebalanceActiveTabs(tabs, "acc-2", 2);
  assert.ok(tabs.filter((t) => !isTabHibernated(t)).length <= 2);
});
