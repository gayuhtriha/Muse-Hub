import test from "node:test";
import assert from "node:assert/strict";
import {
  buildIframeSrcForTab,
  createDefaultBrowserTab,
  goBackBrowserTab,
  goForwardBrowserTab,
  isValidContainerId,
  navigateBrowserTab,
  reloadBrowserTab,
  resolveSafeGatewayTarget,
  sanitizeBrowserUrl,
  syncInternalTabNavigation,
} from "./museBrowserLogic";

test("sanitizeBrowserUrl routes muse.ai and musechat.ai through isolated gateway", () => {
  const official = sanitizeBrowserUrl("https://muse.ai/");
  assert.equal(official.valid, true);
  assert.equal(official.gatewaySite, "muse.ai");
  assert.equal(
    buildIframeSrcForTab("CTR-01", "https://muse.ai/"),
    "/muse-web/CTR-01/"
  );

  const subPage = sanitizeBrowserUrl("muse.ai/pricing?plan=pro");
  assert.equal(subPage.valid, true);
  assert.equal(
    buildIframeSrcForTab("CTR-02", subPage.url),
    "/muse-web/CTR-02/pricing?plan=pro"
  );
});

test("resolveSafeGatewayTarget blocks protocol-relative, backslash, and origin escape attacks", () => {
  assert.equal(
    resolveSafeGatewayTarget("muse.ai", "/_next/static/chunk.js"),
    "https://muse.ai/_next/static/chunk.js"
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

  // Internal SPA navigation updates currentUrl without mutating frameUrl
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
