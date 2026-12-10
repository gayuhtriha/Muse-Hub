import test from "node:test";
import assert from "node:assert/strict";
import {
  buildContainerGatewayPath,
  buildContainerStoragePrefix,
  buildIframeSrcForTab,
  clampMaxActiveIframes,
  createDefaultBrowserTab,
  createScopedStorageAdapter,
  getCookieDomainNamespacePrefix,
  goBackBrowserTab,
  goForwardBrowserTab,
  hibernateBrowserTab,
  isAuthMetaHatchSessionUrl,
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

test("sanitizeBrowserUrl routes *.muse.ai, auth.meta.com, agent.meta.ai, and *.museai.com safely with domain cookie namespaces", () => {
  const official = sanitizeBrowserUrl("https://muse.ai/");
  assert.equal(official.valid, true);
  assert.equal(official.gatewaySite, "muse.ai");
  assert.equal(
    buildIframeSrcForTab("CTR-01", "https://muse.ai/"),
    "/muse-web/CTR-01/"
  );

  // auth.meta.com/hatch/session/* GET iframe src recovers cleanly to /muse-web/CTR-01/
  assert.equal(
    isAuthMetaHatchSessionUrl(
      new URL("https://auth.meta.com/hatch/session/bootstrap/")
    ),
    true
  );
  assert.equal(
    buildIframeSrcForTab(
      "CTR-01",
      "https://auth.meta.com/hatch/session/bootstrap/"
    ),
    "/muse-web/CTR-01/"
  );

  // auth.meta.com/oidc routes through gateway with __site=auth.meta.com
  const metaOidc = sanitizeBrowserUrl("https://auth.meta.com/oidc?app_id=123");
  assert.equal(metaOidc.gatewaySite, "auth.meta.com");
  assert.equal(
    buildIframeSrcForTab("CTR-01", metaOidc.url),
    "/muse-web/CTR-01/oidc?app_id=123&__site=auth.meta.com"
  );

  // Domain cookie namespaces prevent root-domain cookie collisions
  assert.equal(getCookieDomainNamespacePrefix("muse.ai"), "");
  assert.equal(getCookieDomainNamespacePrefix("auth.muse.ai"), "");
  assert.equal(getCookieDomainNamespacePrefix("auth.meta.com"), "@meta.com:");
  assert.equal(getCookieDomainNamespacePrefix("agent.meta.ai"), "@meta.ai:");
  assert.equal(
    getCookieDomainNamespacePrefix("production.museai.com"),
    "@museai.com:"
  );

  assert.equal(
    isPassiveAymhDiscoveryUrl(
      new URL("https://www.facebook.com/aymh/redirect/?next=1")
    ),
    true
  );
  assert.equal(
    buildContainerGatewayPath(
      "CTR-02",
      "/hatch/session/bootstrap/",
      "auth.meta.com"
    ),
    "/muse-web/CTR-02/hatch/session/bootstrap/?__site=auth.meta.com"
  );

  assert.equal(normalizeAllowedGatewaySite("auth.meta.com"), "auth.meta.com");
  assert.equal(normalizeAllowedGatewaySite("www.facebook.com"), null);
  assert.equal(normalizeAllowedGatewaySite("evilmuse.ai"), null);
  assert.equal(parseGatewaySiteParam("auth.meta.com"), "auth.meta.com");
});

test("resolveSafeGatewayTarget blocks protocol-relative, backslash, and origin escape attacks", () => {
  assert.equal(
    resolveSafeGatewayTarget("auth.meta.com", "/hatch/session/bootstrap/"),
    "https://auth.meta.com/hatch/session/bootstrap/"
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
  tab = syncInternalTabNavigation(tab, "https://muse.ai/blog");
  assert.equal(tab.currentUrl, "https://muse.ai/blog");
  tab = navigateBrowserTab(tab, "https://musechat.ai/").tab;
  assert.equal(tab.currentUrl, "https://musechat.ai/");
  tab = goBackBrowserTab(tab);
  assert.equal(tab.currentUrl, "https://muse.ai/blog");
  tab = goForwardBrowserTab(tab);
  assert.equal(tab.currentUrl, "https://musechat.ai/");
  assert.equal(reloadBrowserTab(tab).reloadNonce, tab.reloadNonce + 1);
});

test("per-container storage sandbox isolates keys by CTR-XX and protects MuseHub v5 state on clear()", () => {
  const backing = new Map<string, string>([
    ["musehub_workspace_state_v5", '{"accounts":["protected"]}'],
  ]);
  assert.equal(buildContainerStoragePrefix("CTR-01"), "__musehub_CTR-01__:");
  const ctr01 = createScopedStorageAdapter(backing, "CTR-01");
  const ctr02 = createScopedStorageAdapter(backing, "CTR-02");
  ctr01.setItem("sessionToken", "alpha-token");
  ctr02.setItem("sessionToken", "beta-token");
  ctr01.clear();
  assert.equal(ctr01.length, 0);
  assert.equal(ctr02.getItem("sessionToken"), "beta-token");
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
