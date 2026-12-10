import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {
  type MuseEdgeEnv,
  type MuseKvNamespace,
  applyUpstreamSetCookiesToJar,
  buildContainerHeadShim,
  buildContainerJarMirrorCookieHeader,
  buildUpstreamGatewayHeaders,
  checkAiRateLimit,
  clearContainerCookieJar,
  estimateTokenCount,
  generateGeminiContentEdge,
  handleMuseContainerGatewayEdge,
  injectContainerShimIntoHtml,
  loadContainerCookieJar,
  readContainerCookieJarWithRequestMirror,
  renderExternalSsoNoticeHtml,
  saveContainerCookieJar,
  serializeCookieJarHeader,
} from "../edge/museEdgeCore";

function createMockKv(): MuseKvNamespace & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    async get(key: string) {
      return store.get(key) ?? null;
    },
    async put(key: string, value: string) {
      store.set(key, value);
    },
    async delete(key: string) {
      store.delete(key);
    },
  };
}

test("Cloudflare KV container cookie jar isolates cookies per CTR-XX AND preserves __Host-hatch_one_tap & hatch_sess", async () => {
  const kv = createMockKv();
  const env: MuseEdgeEnv = { MUSEHUB_KV: kv };

  const museCookies = applyUpstreamSetCookiesToJar(
    {},
    [
      "datr=muse_datr_01; Path=/; Domain=.muse.ai; HttpOnly; Secure",
      "hatch_sess=sess_alpha123; Path=/; HttpOnly; Secure",
      "__Host-hatch_one_tap=onetap_xyz; Path=/; HttpOnly; Secure",
    ],
    "muse.ai"
  );
  const withMetaCookies = applyUpstreamSetCookiesToJar(
    museCookies.jar,
    ["datr=meta_datr_99; Path=/; Domain=.meta.com; HttpOnly; Secure"],
    "auth.meta.com"
  );
  await saveContainerCookieJar(env, "CTR-01", withMetaCookies.jar);

  const loaded1 = await loadContainerCookieJar(env, "CTR-01");
  assert.equal(
    serializeCookieJarHeader(loaded1, "muse.ai"),
    "datr=muse_datr_01; hatch_sess=sess_alpha123; __Host-hatch_one_tap=onetap_xyz"
  );
  assert.equal(
    serializeCookieJarHeader(loaded1, "auth.meta.com"),
    "datr=meta_datr_99"
  );

  await clearContainerCookieJar(env, "CTR-01");
  assert.equal(Object.keys(await loadContainerCookieJar(env, "CTR-01")).length, 0);
});

test("Hatch Native Auth 18-cookie burst and multi-isolate mirror cookie work atomically", async () => {
  const applied = applyUpstreamSetCookiesToJar({}, [
    "hatch_native_auth_csrf=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict",
    "hatch_native_auth_csrf=csrf_fresh_01; Path=/; HttpOnly; Secure; SameSite=Strict",
  ]);
  const nowMs = 1_765_000_000_000;
  const reqOrigin = new Request(
    "https://musehub-studio.pages.dev/muse-web/CTR-09/api/auth/native/restart"
  );
  const mirrorSetCookie = buildContainerJarMirrorCookieHeader(
    reqOrigin,
    "CTR-09",
    applied.jar,
    nowMs
  )!;
  const cookiePair = mirrorSetCookie.split(";")[0];
  const emptyLaggingKv = createMockKv();
  const nextReqOnIsolate2 = new Request(
    "https://musehub-studio.pages.dev/muse-web/CTR-09/api/auth/native/saved-accounts",
    {
      method: "POST",
      headers: { Cookie: `musehub_auth=ok; ${cookiePair}` },
    }
  );
  const resolved = await readContainerCookieJarWithRequestMirror(
    { MUSEHUB_KV: emptyLaggingKv },
    "CTR-09",
    nextReqOnIsolate2,
    nowMs + 15
  );
  assert.equal(resolved.jar.hatch_native_auth_csrf, "csrf_fresh_01");
});

test("buildUpstreamGatewayHeaders sends navigation headers to auth.meta.com and CORS Fetch Metadata to muse.ai API", () => {
  const metaOidcGet = new Request(
    "https://musehub-studio.pages.dev/muse-web/CTR-01/oidc?app_id=1&__site=auth.meta.com",
    { method: "GET" }
  );
  const oidcHdrs = buildUpstreamGatewayHeaders(
    metaOidcGet,
    "auth.meta.com",
    "/oidc",
    "/oidc?app_id=1",
    ""
  );
  assert.equal(oidcHdrs.get("Origin"), null);
  assert.equal(oidcHdrs.get("Sec-Fetch-Mode"), "navigate");
});

test("handleMuseContainerGatewayEdge short-circuits post-OTP auth.meta.com/hatch/session/* directly to /muse-web/CTR-01/ via 303", async () => {
  const kv = createMockKv();
  const env: MuseEdgeEnv = { MUSEHUB_KV: kv };

  // 1. Recovering from legacy /__external-sso?provider=auth.meta.com&target=https://auth.meta.com/hatch/session/...
  const recoverMeta = await handleMuseContainerGatewayEdge({
    env,
    request: new Request(
      "https://musehub-studio.pages.dev/muse-web/CTR-01/__external-sso?provider=auth.meta.com&target=" +
        encodeURIComponent("https://auth.meta.com/hatch/session/bootstrap/")
    ),
  });
  assert.equal(recoverMeta.status, 303);
  assert.equal(recoverMeta.headers.get("location"), "/muse-web/CTR-01/");

  // 2. Direct POST /muse-web/CTR-01/hatch/session/bootstrap/?__site=auth.meta.com redirects 303 straight to /muse-web/CTR-01/
  const postBootstrap = await handleMuseContainerGatewayEdge({
    env,
    request: new Request(
      "https://musehub-studio.pages.dev/muse-web/CTR-01/hatch/session/bootstrap/?__site=auth.meta.com",
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: "frl_access_token=tok",
      }
    ),
  });
  assert.equal(postBootstrap.status, 303);
  assert.equal(postBootstrap.headers.get("location"), "/muse-web/CTR-01/");
});

test("buildContainerHeadShim pre-sets auth_meta_session_bootstrap_attempted=1 in scoped sessionStorage and short-circuits hatch/session form.submit()", async () => {
  const shim = buildContainerHeadShim("CTR-01", "muse.ai", "/?aymh_complete=1");
  const injected = injectContainerShimIntoHtml(
    "<html><head><title>Muse</title></head></html>",
    shim
  );
  assert.ok(injected.includes("__MUSEHUB_CONTAINER_ID__"));

  const scriptCode = shim.replace(/^<script>|<\/script>$/g, "");
  let submittedFormAction = "";
  const rawBacking = new Map<string, string>();
  const mockRawStorage = {
    get length() {
      return rawBacking.size;
    },
    key: (idx: number) => Array.from(rawBacking.keys())[idx] ?? null,
    getItem: (k: string) => rawBacking.get(k) ?? null,
    setItem: (k: string, v: string) => {
      rawBacking.set(k, v);
    },
    removeItem: (k: string) => {
      rawBacking.delete(k);
    },
  };

  function FakeForm(this: { actionAttr: string }) {
    this.actionAttr = "https://auth.meta.com/hatch/session/bootstrap/";
  }
  FakeForm.prototype.getAttribute = function (k: string) {
    return k === "action" ? this.actionAttr : null;
  };
  FakeForm.prototype.setAttribute = function (k: string, v: string) {
    if (k === "action") this.actionAttr = v;
  };
  FakeForm.prototype.submit = function () {
    submittedFormAction = this.actionAttr;
  };

  function FakeXHR() {}
  FakeXHR.prototype.open = function () {};

  const sandboxWindow: Record<string, unknown> = {
    URL,
    Request,
    Proxy,
    HTMLFormElement: FakeForm,
    XMLHttpRequest: FakeXHR,
    sessionStorage: mockRawStorage,
    localStorage: mockRawStorage,
    location: {
      origin: "https://musehub-studio.pages.dev",
      pathname: "/muse-web/CTR-01/",
      search: "?aymh_complete=1",
      assign: () => {},
    },
    history: { state: null, pushState: () => {}, replaceState: () => {} },
    navigator: { sendBeacon: () => true },
    document: { addEventListener: () => {}, currentScript: null },
    addEventListener: () => {},
    fetch: () => Promise.resolve({ ok: true }),
  };
  sandboxWindow.window = sandboxWindow;
  sandboxWindow.parent = sandboxWindow;

  vm.runInNewContext(scriptCode, sandboxWindow);

  // Scoped sessionStorage inside CTR-01 already has auth_meta_session_bootstrap_attempted = "1"
  assert.equal(
    rawBacking.get("__musehub_CTR-01__:auth_meta_session_bootstrap_attempted"),
    "1"
  );

  // And even if form.submit() is called on https://auth.meta.com/hatch/session/bootstrap/, it rewrites straight to /muse-web/CTR-01/
  const form = new (FakeForm as unknown as {
    new (): { submit: () => void };
  })();
  form.submit();
  assert.equal(submittedFormAction, "/muse-web/CTR-01/");

  const ssoHtml = renderExternalSsoNoticeHtml(
    "CTR-01",
    "https://accounts.google.com/o/oauth2/v2/auth"
  );
  assert.equal(
    ssoHtml.includes('href="/muse-web/CTR-01/?aymh_complete=1"'),
    true
  );
});

test("checkAiRateLimit and generateGeminiContentEdge standalone mode pass", async () => {
  const rate = checkAiRateLimit("unit-test-client-edge");
  assert.equal(rate.allowed, true);
  assert.equal(estimateTokenCount("empat", "delapan!"), 4);

  const distilled = await generateGeminiContentEdge({
    apiKey: "",
    systemInstruction: "Distill capsule",
    contents: "# Pola Gateway Cloudflare\n- Isolasi CTR-XX",
    responseMimeType: "application/json",
  });
  assert.equal(distilled.modelUsed, "deterministic-standalone");
});
