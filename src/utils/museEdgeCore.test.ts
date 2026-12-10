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
  assert.equal(step1.mutated, true);
  await saveContainerCookieJar(env, "CTR-01", step1.jar);

  const step2 = applyUpstreamSetCookiesToJar({}, [
    "muse_session=beta999; Path=/; HttpOnly; Secure",
  ]);
  await saveContainerCookieJar(env, "CTR-02", step2.jar);

  const loaded1 = await loadContainerCookieJar(env, "CTR-01");
  const loaded2 = await loadContainerCookieJar(env, "CTR-02");
  assert.equal(loaded1.muse_session, "alpha123");
  assert.equal(loaded1.theme, "obsidian");
  assert.equal(loaded2.muse_session, "beta999");
  assert.equal(
    serializeCookieJarHeader(loaded1),
    "muse_session=alpha123; theme=obsidian"
  );

  const expired = applyUpstreamSetCookiesToJar(loaded1, [
    "theme=; Path=/; Max-Age=0",
  ]);
  assert.equal(expired.mutated, true);
  await saveContainerCookieJar(env, "CTR-01", expired.jar);

  const afterExpire = await loadContainerCookieJar(env, "CTR-01");
  assert.equal(Object.keys(afterExpire).length, 1);
  assert.equal(afterExpire.muse_session, "alpha123");

  await clearContainerCookieJar(env, "CTR-01");
  const cleared1 = await loadContainerCookieJar(env, "CTR-01");
  const intact2 = await loadContainerCookieJar(env, "CTR-02");
  assert.equal(Object.keys(cleared1).length, 0);
  assert.equal(intact2.muse_session, "beta999");
});

test("Hatch Native Auth 18-cookie burst (Max-Age=0 clear + fresh Strict cookies), datr domain sharing, and multi-isolate mirror cookie work atomically", async () => {
  const hatchSetCookies = [
    "datr=device_datr_01; Max-Age=63072000; Path=/; Domain=.muse.ai; SameSite=Lax; HttpOnly; Secure",
    "hatch_native_auth_csrf=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict",
    "hatch_native_auth_temp=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict",
    "hatch_native_auth_device=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict",
    "hatch_native_auth_state=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict",
    "hatch_native_auth_csrf=csrf_fresh_01; Path=/; HttpOnly; Secure; SameSite=Strict",
    "hatch_native_auth_temp=temp_fresh_01; Path=/; HttpOnly; Secure; SameSite=Strict",
    "hatch_native_auth_device=dev_fresh_01; Path=/; HttpOnly; Secure; SameSite=Strict",
    "hatch_native_auth_state=state_started_01; Path=/; HttpOnly; Secure; SameSite=Strict",
  ];

  const applied = applyUpstreamSetCookiesToJar(
    { hatch_native_auth_csrf: "stale_csrf" },
    hatchSetCookies
  );
  assert.equal(applied.mutated, true);
  assert.equal(applied.jar.hatch_native_auth_csrf, "csrf_fresh_01");
  assert.equal(applied.jar.datr, "device_datr_01");
  assert.equal(Object.keys(applied.jar).length, 5);

  // Domain=.muse.ai cookie (datr) MUST be forwarded to auth.muse.ai while host-only hatch_native_auth_* stays on muse.ai
  assert.equal(
    serializeCookieJarHeader(applied.jar, "auth.muse.ai"),
    "datr=device_datr_01"
  );
  assert.equal(
    serializeCookieJarHeader(applied.jar, "muse.ai").includes(
      "hatch_native_auth_csrf=csrf_fresh_01"
    ),
    true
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
  );
  assert.ok(mirrorSetCookie);
  assert.ok(mirrorSetCookie.includes("Path=/muse-web/CTR-09"));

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

  const siblingResolved = await readContainerCookieJarWithRequestMirror(
    { MUSEHUB_KV: emptyLaggingKv },
    "CTR-10",
    nextReqOnIsolate2,
    nowMs + 15
  );
  assert.equal(Object.keys(siblingResolved.jar).length, 0);
});

test("buildUpstreamGatewayHeaders synthesizes Fetch Metadata (Sec-Fetch-*) across muse.ai, auth.muse.ai, and api.muse.ai", () => {
  const restartReq = new Request(
    "https://musehub-studio.pages.dev/muse-web/CTR-01/api/auth/native/restart",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Hatch-Waterfall-Id": "wf-12345",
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

  // auth.muse.ai AYMH document navigation uses Sec-Fetch-Site: same-site & Sec-Fetch-Mode: navigate
  const aymhNavReq = new Request(
    "https://musehub-studio.pages.dev/muse-web/CTR-01/aymh/?origin=https%3A%2F%2Fmuse.ai&__site=auth.muse.ai",
    {
      method: "GET",
      headers: {
        Accept: "text/html,application/xhtml+xml",
        "Sec-Fetch-Dest": "iframe",
        "Sec-Fetch-Mode": "navigate",
      },
    }
  );
  const aymhHdrs = buildUpstreamGatewayHeaders(
    aymhNavReq,
    "auth.muse.ai",
    "/aymh/",
    "/aymh/?origin=https%3A%2F%2Fmuse.ai",
    "datr=dev1"
  );
  assert.equal(aymhHdrs.get("Sec-Fetch-Site"), "same-site");
  assert.equal(aymhHdrs.get("Sec-Fetch-Mode"), "navigate");
  assert.equal(aymhHdrs.get("Sec-Fetch-Dest"), "document");
  assert.equal(aymhHdrs.get("Referer"), "https://muse.ai/");
  assert.equal(aymhHdrs.get("Origin"), null);
  assert.equal(aymhHdrs.get("Cookie"), "datr=dev1");
});

test("handleMuseContainerGatewayEdge keeps 307 auth.muse.ai/aymh -> 302 muse.ai/?aymh_complete=1 -> Hatch Auth inside CTR-XX and auto-recovers legacy /__external-sso", async () => {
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

    if (urlStr === "https://auth.muse.ai/aymh/?origin=https%3A%2F%2Fmuse.ai") {
      assert.equal(hdrs.get("sec-fetch-site"), "same-site");
      assert.equal(hdrs.get("sec-fetch-mode"), "navigate");
      assert.equal(hdrs.get("cookie"), "datr=datr_live_01");
      return new Response(null, {
        status: 302,
        headers: { Location: "https://muse.ai/?aymh_complete=1" },
      });
    }

    if (urlStr === "https://muse.ai/?aymh_complete=1") {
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
    // 0. Auto-recovery if user reloads legacy /__external-sso?provider=auth.muse.ai
    const recoverRes = await handleMuseContainerGatewayEdge({
      env,
      request: new Request(
        "https://musehub-studio.pages.dev/muse-web/CTR-05/__external-sso?provider=auth.muse.ai&target=" +
          encodeURIComponent(
            "https://auth.muse.ai/aymh/?origin=https%3A%2F%2Fmuse.ai"
          )
      ),
    });
    assert.equal(recoverRes.status, 302);
    assert.equal(
      recoverRes.headers.get("location"),
      "/muse-web/CTR-05/aymh/?origin=https%3A%2F%2Fmuse.ai&__site=auth.muse.ai"
    );

    // 1. Initial GET /muse-web/CTR-05/ -> 307 to in-container auth.muse.ai/aymh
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
    assert.equal(stepA.status, 307);
    assert.equal(
      stepA.headers.get("location"),
      "/muse-web/CTR-05/aymh/?origin=https%3A%2F%2Fmuse.ai&__site=auth.muse.ai"
    );
    assert.ok(
      (stepA.headers.get("set-cookie") ?? "").includes(
        containerMirrorCookieName("CTR-05")
      )
    );

    // 2. Follow GET /muse-web/CTR-05/aymh/?origin=https://musehub-studio.pages.dev&__site=auth.muse.ai -> origin normalized to https://muse.ai -> 302 back to /muse-web/CTR-05/?aymh_complete=1
    const stepB = await handleMuseContainerGatewayEdge({
      env,
      request: new Request(
        "https://musehub-studio.pages.dev/muse-web/CTR-05/aymh/?origin=https%3A%2F%2Fmusehub-studio.pages.dev&__site=auth.muse.ai",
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
    assert.equal(stepB.status, 302);
    assert.equal(
      stepB.headers.get("location"),
      "/muse-web/CTR-05/?aymh_complete=1"
    );

    // 3. Follow GET /muse-web/CTR-05/?aymh_complete=1 -> 200 HTML with injected shim
    const stepC = await handleMuseContainerGatewayEdge({
      env,
      request: new Request(
        "https://musehub-studio.pages.dev/muse-web/CTR-05/?aymh_complete=1",
        {
          method: "GET",
          headers: { Accept: "text/html,application/xhtml+xml" },
        }
      ),
    });
    assert.equal(stepC.status, 200);
    const htmlC = await stepC.text();
    assert.ok(htmlC.includes("__MUSEHUB_CONTAINER_ID__"));

    // 4. POST /muse-web/CTR-05/api/auth/native/restart -> 201 Created
    const stepD = await handleMuseContainerGatewayEdge({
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
    assert.equal(stepD.status, 201);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("buildContainerHeadShim rewrites fetch(string | URL | Request), auth.muse.ai, api.muse.ai, XHR, and strips meta CSP", async () => {
  const shim = buildContainerHeadShim("CTR-03", "muse.ai", "/");
  assert.equal(shim.includes('"containerId":"CTR-03"'), true);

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
  let xhrOpenedUrl = "";
  FakeXHR.prototype.open = function (_method: string, url: string) {
    xhrOpenedUrl = url;
  };

  const sandboxWindow: Record<string, unknown> = {
    URL,
    Request,
    Proxy,
    HTMLFormElement: FakeForm,
    XMLHttpRequest: FakeXHR,
    location: {
      origin: "https://musehub-studio.pages.dev",
      pathname: "/muse-web/CTR-03/",
      search: "",
      assign: (u: string) => {
        assignedNavUrl = u;
      },
    },
    history: {
      state: null,
      pushState: () => {},
      replaceState: () => {},
    },
    navigator: {
      sendBeacon: () => true,
    },
    document: {
      addEventListener: () => {},
      currentScript: null,
    },
    addEventListener: () => {},
    fetch: (input: unknown, init?: unknown) => {
      fetchedTargets.push({ input, init });
      return Promise.resolve({ ok: true });
    },
  };
  sandboxWindow.window = sandboxWindow;
  sandboxWindow.parent = sandboxWindow;

  vm.runInNewContext(scriptCode, sandboxWindow);

  const patchedFetch = sandboxWindow.fetch as (
    input: unknown,
    init?: unknown
  ) => Promise<unknown>;

  await patchedFetch("/api/auth/native/restart", { method: "POST" });
  await patchedFetch(
    new URL("https://api.muse.ai/patrique/pages/landing/images?locale=en")
  );
  await patchedFetch(
    new Request("https://muse.ai/api/auth/native/send-otp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: '{"contact_point":"user@example.com"}',
    })
  );

  // window.open to auth.muse.ai stays inside /muse-web/CTR-03 with normalized origin
  (sandboxWindow.open as (u: string) => void)(
    "https://auth.muse.ai/aymh/?origin=https%3A%2F%2Fmusehub-studio.pages.dev"
  );
  assert.equal(
    assignedNavUrl,
    "/muse-web/CTR-03/aymh/?origin=https%3A%2F%2Fmuse.ai&__site=auth.muse.ai"
  );

  assert.equal(fetchedTargets[0].input, "/muse-web/CTR-03/api/auth/native/restart");
  assert.equal(
    fetchedTargets[1].input,
    "/muse-web/CTR-03/patrique/pages/landing/images?locale=en&__site=api.muse.ai"
  );
  assert.equal(fetchedTargets[2].input, "/muse-web/CTR-03/api/auth/native/send-otp");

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
  assert.equal(ssoHtml.includes("Kontainer CTR-03"), true);
});

test("checkAiRateLimit and estimateTokenCount enforce quota window accurately", () => {
  const rate = checkAiRateLimit("unit-test-client-edge");
  assert.equal(rate.allowed, true);
  assert.equal(rate.remaining, 19);
  assert.equal(estimateTokenCount("empat", "delapan!"), 4);
});

test("generateGeminiContentEdge runs 100% standalone without GEMINI_API_KEY", async () => {
  const distilled = await generateGeminiContentEdge({
    apiKey: "",
    systemInstruction: "Distill capsule",
    contents:
      "# Pola Gateway Cloudflare\n- Pisahkan cookie kontainer per CTR-XX di Cloudflare KV\n- Gunakan paket AGENTS.md untuk estafet deterministik",
    responseMimeType: "application/json",
  });
  assert.equal(distilled.modelUsed, "deterministic-standalone");
  const parsed = JSON.parse(distilled.text) as Record<string, string>;
  assert.equal(parsed.suggestedName, "Pola Gateway Cloudflare");
});
