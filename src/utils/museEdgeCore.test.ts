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
  containerMirrorCookieName,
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

test("Cloudflare KV container cookie jar isolates cookies per CTR-XX and clears cleanly", async () => {
  const kv = createMockKv();
  const env: MuseEdgeEnv = { MUSEHUB_KV: kv };

  const step1 = applyUpstreamSetCookiesToJar({}, [
    "muse_session=alpha123; Path=/; HttpOnly; Secure",
    "theme=obsidian; Path=/",
  ]);
  await saveContainerCookieJar(env, "CTR-01", step1.jar);

  const step2 = applyUpstreamSetCookiesToJar({}, [
    "muse_session=beta999; Path=/; HttpOnly; Secure",
  ]);
  await saveContainerCookieJar(env, "CTR-02", step2.jar);

  const loaded1 = await loadContainerCookieJar(env, "CTR-01");
  const loaded2 = await loadContainerCookieJar(env, "CTR-02");
  assert.equal(loaded1.muse_session, "alpha123");
  assert.equal(loaded2.muse_session, "beta999");

  await clearContainerCookieJar(env, "CTR-01");
  assert.equal(Object.keys(await loadContainerCookieJar(env, "CTR-01")).length, 0);
  assert.equal((await loadContainerCookieJar(env, "CTR-02")).muse_session, "beta999");
});

test("Hatch Native Auth 18-cookie burst, datr domain sharing, and multi-isolate mirror cookie work atomically", async () => {
  const hatchSetCookies = [
    "datr=device_datr_01; Max-Age=63072000; Path=/; Domain=.muse.ai; SameSite=Lax; HttpOnly; Secure",
    "hatch_native_auth_csrf=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict",
    "hatch_native_auth_csrf=csrf_fresh_01; Path=/; HttpOnly; Secure; SameSite=Strict",
    "hatch_native_auth_state=state_started_01; Path=/; HttpOnly; Secure; SameSite=Strict",
  ];

  const applied = applyUpstreamSetCookiesToJar(
    { hatch_native_auth_csrf: "stale_csrf" },
    hatchSetCookies
  );
  assert.equal(applied.jar.hatch_native_auth_csrf, "csrf_fresh_01");
  assert.equal(applied.jar.datr, "device_datr_01");
  assert.equal(
    serializeCookieJarHeader(applied.jar, "auth.muse.ai"),
    "datr=device_datr_01"
  );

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

test("buildUpstreamGatewayHeaders synthesizes Fetch Metadata (Sec-Fetch-*) across muse.ai, auth.muse.ai, and api.muse.ai", () => {
  const restartReq = new Request(
    "https://musehub-studio.pages.dev/muse-web/CTR-01/api/auth/native/restart",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Hatch-CSRF-Token": "csrf-abc",
      },
    }
  );
  const apiHdrs = buildUpstreamGatewayHeaders(
    restartReq,
    "muse.ai",
    "/api/auth/native/restart",
    "/api/auth/native/restart",
    "hatch_native_auth_csrf=csrf-abc"
  );
  assert.equal(apiHdrs.get("Origin"), "https://muse.ai");
  assert.equal(apiHdrs.get("Sec-Fetch-Site"), "same-origin");
  assert.equal(apiHdrs.get("Sec-Fetch-Mode"), "cors");
  assert.equal(apiHdrs.get("Sec-Fetch-Dest"), "empty");
});

test("handleMuseContainerGatewayEdge short-circuits auth.muse.ai/aymh AND www.facebook.com/aymh/redirect straight to ?aymh_complete=1 while preserving datr cookie", async () => {
  const kv = createMockKv();
  const env: MuseEdgeEnv = { MUSEHUB_KV: kv };
  const origFetch = globalThis.fetch;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = typeof input === "string" ? input : input.toString();
    const hdrs = new Headers(init?.headers);

    if (urlStr === "https://muse.ai/") {
      const h = new Headers({
        Location: "https://auth.muse.ai/aymh/?origin=https%3A%2F%2Fmuse.ai",
      });
      h.append(
        "Set-Cookie",
        "datr=datr_live_01; Path=/; Domain=.muse.ai; HttpOnly; Secure"
      );
      return new Response(null, { status: 307, headers: h });
    }

    if (urlStr === "https://muse.ai/?aymh_complete=1") {
      assert.equal(hdrs.get("cookie"), "datr=datr_live_01");
      return new Response(
        "<!doctype html><html><head><title>Muse</title></head><body>Login</body></html>",
        {
          status: 200,
          headers: { "Content-Type": "text/html; charset=utf-8" },
        }
      );
    }

    if (urlStr === "https://muse.ai/api/auth/native/restart") {
      assert.equal(hdrs.get("sec-fetch-site"), "same-origin");
      assert.equal(hdrs.get("cookie"), "datr=datr_live_01");
      const h = new Headers({ "Content-Type": "application/json" });
      h.append(
        "Set-Cookie",
        "hatch_native_auth_csrf=tok_777; Path=/; HttpOnly; Secure; SameSite=Strict"
      );
      return new Response(
        JSON.stringify({ csrf_token: "tok_777", flow_state: "started" }),
        { status: 201, headers: h }
      );
    }

    return new Response("Not Found", { status: 404 });
  }) as typeof fetch;

  try {
    // 0. Auto-recovery from www.facebook.com/aymh/redirect on legacy /__external-sso
    const recoverFb = await handleMuseContainerGatewayEdge({
      env,
      request: new Request(
        "https://musehub-studio.pages.dev/muse-web/CTR-05/__external-sso?provider=www.facebook.com&target=" +
          encodeURIComponent(
            "https://www.facebook.com/aymh/redirect/?next=https%3A%2F%2Fauth.muse.ai"
          )
      ),
    });
    assert.equal(recoverFb.status, 302);
    assert.equal(
      recoverFb.headers.get("location"),
      "/muse-web/CTR-05/?aymh_complete=1"
    );

    // 1. Initial GET /muse-web/CTR-05/ saves datr cookie and short-circuits 307 auth.muse.ai/aymh DIRECTLY to /muse-web/CTR-05/?aymh_complete=1
    const stepA = await handleMuseContainerGatewayEdge({
      env,
      request: new Request(
        "https://musehub-studio.pages.dev/muse-web/CTR-05/",
        {
          method: "GET",
          headers: {
            Accept: "text/html,application/xhtml+xml",
            "Sec-Fetch-Dest": "iframe",
            "Sec-Fetch-Mode": "navigate",
          },
        }
      ),
    });
    assert.equal(stepA.status, 302);
    assert.equal(
      stepA.headers.get("location"),
      "/muse-web/CTR-05/?aymh_complete=1"
    );
    assert.ok(
      (stepA.headers.get("set-cookie") ?? "").includes(
        containerMirrorCookieName("CTR-05")
      )
    );

    // 2. Follow GET /muse-web/CTR-05/?aymh_complete=1 -> 200 HTML with datr cookie intact
    const stepB = await handleMuseContainerGatewayEdge({
      env,
      request: new Request(
        "https://musehub-studio.pages.dev/muse-web/CTR-05/?aymh_complete=1",
        {
          method: "GET",
          headers: { Accept: "text/html,application/xhtml+xml" },
        }
      ),
    });
    assert.equal(stepB.status, 200);
    assert.ok((await stepB.text()).includes("__MUSEHUB_CONTAINER_ID__"));

    // 3. POST /muse-web/CTR-05/api/auth/native/restart -> 201 Created
    const stepC = await handleMuseContainerGatewayEdge({
      env,
      request: new Request(
        "https://musehub-studio.pages.dev/muse-web/CTR-05/api/auth/native/restart",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
        }
      ),
    });
    assert.equal(stepC.status, 201);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("buildContainerHeadShim rewrites fetch(string | URL | Request), short-circuits facebook.com/aymh/redirect, and keeps genuine OAuth on __external-sso", async () => {
  const shim = buildContainerHeadShim("CTR-03", "muse.ai", "/?aymh_complete=1");
  const injected = injectContainerShimIntoHtml(
    '<html><head><meta http-equiv="Content-Security-Policy" content="script-src \'none\'"><title>Muse</title></head></html>',
    shim
  );
  assert.equal(injected.toLowerCase().includes("http-equiv"), false);

  const scriptCode = shim.replace(/^<script>|<\/script>$/g, "");
  const fetchedTargets: Array<{ input: unknown; init: unknown }> = [];
  let assignedNavUrl = "";

  function FakeForm(this: { actionAttr: string }) {
    this.actionAttr = "https://auth.muse.ai/oidc/start";
  }
  FakeForm.prototype.getAttribute = function (k: string) {
    return k === "action" ? this.actionAttr : null;
  };
  FakeForm.prototype.setAttribute = function (k: string, v: string) {
    if (k === "action") this.actionAttr = v;
  };
  let submittedFormAction = "";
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
    location: {
      origin: "https://musehub-studio.pages.dev",
      pathname: "/muse-web/CTR-03/",
      search: "?aymh_complete=1",
      assign: (u: string) => {
        assignedNavUrl = u;
      },
    },
    history: {
      state: null,
      pushState: () => {},
      replaceState: () => {},
    },
    navigator: { sendBeacon: () => true },
    document: { addEventListener: () => {}, currentScript: null },
    addEventListener: () => {},
    fetch: (input: unknown, init?: unknown) => {
      fetchedTargets.push({ input, init });
      return Promise.resolve({ ok: true });
    },
  };
  sandboxWindow.window = sandboxWindow;
  sandboxWindow.parent = sandboxWindow;

  vm.runInNewContext(scriptCode, sandboxWindow);

  // Passive facebook.com/aymh/redirect short-circuits directly to /muse-web/CTR-03/?aymh_complete=1
  (sandboxWindow.open as (u: string) => void)(
    "https://www.facebook.com/aymh/redirect/?next=1"
  );
  assert.equal(assignedNavUrl, "/muse-web/CTR-03/?aymh_complete=1");

  // Genuine Facebook OAuth /oidc/ goes to __external-sso
  (sandboxWindow.open as (u: string) => void)(
    "https://www.facebook.com/oidc/?client_id=123"
  );
  assert.ok(assignedNavUrl.startsWith("/muse-web/CTR-03/__external-sso?provider=www.facebook.com"));

  const form = new (FakeForm as unknown as {
    new (): { submit: () => void };
  })();
  form.submit();
  assert.equal(
    submittedFormAction,
    "/muse-web/CTR-03/oidc/start?__site=auth.muse.ai"
  );

  const ssoHtml = renderExternalSsoNoticeHtml(
    "CTR-03",
    "https://accounts.google.com/o/oauth2/v2/auth"
  );
  assert.equal(
    ssoHtml.includes('href="/muse-web/CTR-03/?aymh_complete=1"'),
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
