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

test("sanitizeBrowserUrl routes muse.ai, auth.muse.ai, api.muse.ai, preview.muse.ai, and musechat.ai through isolated gateway", () => {
  const official = sanitizeBrowserUrl("https://muse.ai/");
  assert.equal(official.valid, true);
  assert.equal(official.gatewaySite, "muse.ai");
  assert.equal(
    buildIframeSrcForTab("CTR-01", "https://muse.ai/"),
    "/muse-web/CTR-01/"
  );

  const authAymh = sanitizeBrowserUrl(
    "https://auth.muse.ai/aymh/?origin=https%3A%2F%2Fmuse.ai"
  );
  assert.equal(authAymh.valid, true);
  assert.equal(authAymh.gatewaySite, "auth.muse.ai");
  assert.equal(
    buildIframeSrcForTab("CTR-01", authAymh.url),
    "/muse-web/CTR-01/aymh/?origin=https%3A%2F%2Fmuse.ai&__site=auth.muse.ai"
  );

  const apiDomain = sanitizeBrowserUrl(
    "https://api.muse.ai/patrique/pages/landing/images?locale=en"
  );
  assert.equal(apiDomain.valid, true);
  assert.equal(apiDomain.gatewaySite, "api.muse.ai");
  assert.equal(
    buildContainerGatewayPath(
      "CTR-02",
      apiDomain.pathnameAndSearch,
      "api.muse.ai"
    ),
    "/muse-web/CTR-02/patrique/pages/landing/images?locale=en&__site=api.muse.ai"
  );

  // Strict domain boundary checks against lookalikes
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
    resolveSafeGatewayTarget("auth.muse.ai", "/aymh/?origin=https%3A%2F%2Fmuse.ai"),
    "https://auth.muse.ai/aymh/?origin=https%3A%2F%2Fmuse.ai"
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
  assert.equal(tab.frameUrl, "https://muse.ai/");

  tab = syncInternalTabNavigation(tab, "https://muse.ai/blog");
  assert.equal(tab.currentUrl, "https://muse.ai/blog");
  assert.equal(tab.frameUrl, "https://muse.ai/");
  assert.equal(tab.historyIndex, 1);

  tab = navigateBrowserTab(tab, "https://musechat.ai/").tab;
  assert.equal(tab.currentUrl, "https://musechat.ai/");
  assert.equal(tab.frameUrl, "https://musechat.ai/");
  assert.equal(tab.historyIndex, 2);

  tab = goBackBrowserTab(tab);
  assert.equal(tab.currentUrl, "https://muse.ai/blog");
  assert.equal(tab.frameUrl, "https://muse.ai/blog");
  assert.equal(tab.historyIndex, 1);

  tab = goForwardBrowserTab(tab);
  assert.equal(tab.currentUrl, "https://musechat.ai/");
  assert.equal(tab.historyIndex, 2);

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
  ctr01.setItem("draft", "hello-ctr01");
  ctr02.setItem("sessionToken", "beta-token");

  assert.equal(ctr01.length, 2);
  assert.equal(ctr01.getItem("sessionToken"), "alpha-token");
  assert.equal(ctr02.getItem("sessionToken"), "beta-token");
  assert.equal(ctr01.getItem("musehub_workspace_state_v5"), null);
  assert.equal(backing.get("__musehub_CTR-01__:sessionToken"), "alpha-token");

  ctr01.clear();
  assert.equal(ctr01.length, 0);
  assert.equal(ctr01.getItem("sessionToken"), null);
  assert.equal(ctr02.getItem("sessionToken"), "beta-token");
  assert.equal(
    backing.get("musehub_workspace_state_v5"),
    '{"accounts":["protected"]}'
  );
  assert.equal(backing.get("operatorNotes"), '[{"id":"n1"}]');
});

test("LRU tab hibernation engine evicts oldest background tab, preserves URL history, and wakes on demand", () => {
  assert.equal(clampMaxActiveIframes(1), 2);
  assert.equal(clampMaxActiveIframes(99), 8);
  assert.equal(clampMaxActiveIframes(4), 4);

  let tabs = [] as ReturnType<typeof openOrFocusBrowserTab>;
  tabs = openOrFocusBrowserTab(tabs, "acc-1", "https://muse.ai/u1", 3, 1000);
  tabs = openOrFocusBrowserTab(tabs, "acc-2", "https://muse.ai/u2", 3, 2000);
  tabs = openOrFocusBrowserTab(tabs, "acc-3", "https://muse.ai/u3", 3, 3000);

  assert.equal(tabs.filter((t) => !isTabHibernated(t)).length, 3);
  tabs = wakeAndFocusBrowserTab(tabs, "acc-1", 3, 3500);
  tabs = openOrFocusBrowserTab(tabs, "acc-4", "https://musechat.ai/", 3, 4000);
  assert.equal(tabs.filter((t) => !isTabHibernated(t)).length, 3);

  const tab2 = tabs.find((t) => t.accountId === "acc-2")!;
  assert.equal(isTabHibernated(tab2), true);
  assert.equal(tab2.currentUrl, "https://muse.ai/u2");

  tabs = wakeAndFocusBrowserTab(tabs, "acc-2", 3, 5000);
  assert.equal(
    isTabHibernated(tabs.find((t) => t.accountId === "acc-2")!),
    false
  );
  assert.equal(
    isTabHibernated(tabs.find((t) => t.accountId === "acc-3")!),
    true
  );

  tabs = hibernateBrowserTab(tabs, "acc-4");
  assert.equal(
    isTabHibernated(tabs.find((t) => t.accountId === "acc-4")!),
    true
  );
  tabs = rebalanceActiveTabs(tabs, "acc-2", 2);
  assert.ok(tabs.filter((t) => !isTabHibernated(t)).length <= 2);
});
