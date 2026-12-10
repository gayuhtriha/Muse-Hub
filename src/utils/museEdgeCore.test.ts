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

  // Max-Age=0 expires a single cookie without touching other containers
  const expired = applyUpstreamSetCookiesToJar(loaded1, [
    "theme=; Path=/; Max-Age=0",
  ]);
  assert.equal(expired.mutated, true);
  await saveContainerCookieJar(env, "CTR-01", expired.jar);

  const afterExpire = await loadContainerCookieJar(env, "CTR-01");
  assert.equal(Object.keys(afterExpire).length, 1);
  assert.equal(afterExpire.muse_session, "alpha123");

  // Clear CTR-01 completely while CTR-02 remains intact
  await clearContainerCookieJar(env, "CTR-01");
  const cleared1 = await loadContainerCookieJar(env, "CTR-01");
  const intact2 = await loadContainerCookieJar(env, "CTR-02");
  assert.equal(Object.keys(cleared1).length, 0);
  assert.equal(intact2.muse_session, "beta999");
});

test("Hatch Native Auth 18-cookie burst (Max-Age=0 clear + fresh Strict cookies) and multi-isolate mirror cookie work atomically", async () => {
  const hatchSetCookies = [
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
  assert.equal(applied.jar.hatch_native_auth_state, "state_started_01");
  assert.equal(Object.keys(applied.jar).length, 4);

  // Host-only hatch_native_auth_* cookies must NOT leak to api.muse.ai
  assert.equal(serializeCookieJarHeader(applied.jar, "api.muse.ai"), "");
  assert.equal(
    serializeCookieJarHeader(applied.jar, "muse.ai").includes(
      "hatch_native_auth_csrf=csrf_fresh_01"
    ),
    true
  );

  // Simulate Isolate #2 receiving the path-scoped mirror cookie 5ms later before KV propagation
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
  assert.ok(mirrorSetCookie.includes("HttpOnly"));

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
  assert.equal(resolved.staleMirrorDetected, false);
  assert.equal(resolved.jar.hatch_native_auth_csrf, "csrf_fresh_01");

  // Sibling container CTR-10 must NEVER read CTR-09's mirror cookie
  const siblingResolved = await readContainerCookieJarWithRequestMirror(
    { MUSEHUB_KV: emptyLaggingKv },
    "CTR-10",
    nextReqOnIsolate2,
    nowMs + 15
  );
  assert.equal(Object.keys(siblingResolved.jar).length, 0);

  // If KV was explicitly wiped > 60s ago, stale mirror cookie is rejected & flagged for expiry
  const expiredMirrorCheck = await readContainerCookieJarWithRequestMirror(
    { MUSEHUB_KV: emptyLaggingKv },
    "CTR-09",
    nextReqOnIsolate2,
    nowMs + 120_000
  );
  assert.equal(expiredMirrorCheck.staleMirrorDetected, true);
  assert.equal(Object.keys(expiredMirrorCheck.jar).length, 0);
});

test("buildUpstreamGatewayHeaders synthesizes Fetch Metadata (Sec-Fetch-*) and Hatch CSRF headers for Meta Muse Auth", () => {
  const restartReq = new Request(
    "https://musehub-studio.pages.dev/muse-web/CTR-01/api/auth/native/restart",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Hatch-Waterfall-Id": "wf-12345",
        "X-Hatch-CSRF-Token": "csrf-abc",
        "Sec-CH-UA-Mobile": "?1",
        "X-Requested-With": "MuseHub",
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
  assert.equal(apiHdrs.get("Referer"), "https://muse.ai/");
  assert.equal(apiHdrs.get("Sec-Fetch-Site"), "same-origin");
  assert.equal(apiHdrs.get("Sec-Fetch-Mode"), "cors");
  assert.equal(apiHdrs.get("Sec-Fetch-Dest"), "empty");
  assert.equal(apiHdrs.get("X-Hatch-Waterfall-Id"), "wf-12345");
  assert.equal(apiHdrs.get("X-Hatch-CSRF-Token"), "csrf-abc");
  assert.equal(apiHdrs.get("Sec-CH-UA-Mobile"), "?1");
  assert.equal(apiHdrs.get("X-Requested-With"), null);
  assert.equal(apiHdrs.get("Cookie"), "hatch_native_auth_csrf=csrf-abc");

  // Iframe document navigation normalizes Sec-Fetch-Dest: iframe -> document
  const iframeNavReq = new Request(
    "https://musehub-studio.pages.dev/muse-web/CTR-01/",
    {
      method: "GET",
      headers: {
        Accept: "text/html,application/xhtml+xml",
        "Sec-Fetch-Dest": "iframe",
        "Sec-Fetch-Mode": "navigate",
      },
    }
  );
  const navHdrs = buildUpstreamGatewayHeaders(
    iframeNavReq,
    "muse.ai",
    "/",
    "/",
    ""
  );
  assert.equal(navHdrs.get("Sec-Fetch-Site"), "same-origin");
  assert.equal(navHdrs.get("Sec-Fetch-Mode"), "navigate");
  assert.equal(navHdrs.get("Sec-Fetch-Dest"), "document");

  // api.muse.ai cross-subdomain call sets Origin: https://muse.ai & Sec-Fetch-Site: same-site
  const patriqueReq = new Request(
    "https://musehub-studio.pages.dev/muse-web/CTR-01/patrique/pages/landing/images?__site=api.muse.ai",
    {
      method: "GET",
      headers: { "X-API-Version": "1.0.0" },
    }
  );
  const patriqueHdrs = buildUpstreamGatewayHeaders(
    patriqueReq,
    "api.muse.ai",
    "/patrique/pages/landing/images",
    "/patrique/pages/landing/images",
    ""
  );
  assert.equal(patriqueHdrs.get("Origin"), "https://muse.ai");
  assert.equal(patriqueHdrs.get("Sec-Fetch-Site"), "same-site");
  assert.equal(patriqueHdrs.get("X-API-Version"), "1.0.0");
});

test("handleMuseContainerGatewayEdge completes end-to-end Hatch Native Auth restart -> start flow with mocked upstream", async () => {
  const kv = createMockKv();
  const env: MuseEdgeEnv = { MUSEHUB_KV: kv };
  const origFetch = globalThis.fetch;

  const capturedCalls: Array<{ url: string; headers: Headers }> = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = typeof input === "string" ? input : input.toString();
    const hdrs = new Headers(init?.headers);
    capturedCalls.push({ url: urlStr, headers: hdrs });

    // Enforce the exact Meta Proxygen rule: 403 Forbidden if Sec-Fetch-Site !== same-origin
    if (hdrs.get("sec-fetch-site") !== "same-origin") {
      return new Response(JSON.stringify({ error: "Forbidden" }), {
        status: 403,
        headers: { "Content-Type": "application/json" },
      });
    }

    if (urlStr === "https://muse.ai/api/auth/native/restart") {
      const respHeaders = new Headers({
        "Content-Type": "application/json",
      });
      respHeaders.append(
        "Set-Cookie",
        "hatch_native_auth_csrf=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict"
      );
      respHeaders.append(
        "Set-Cookie",
        "hatch_native_auth_csrf=tok_777; Path=/; HttpOnly; Secure; SameSite=Strict"
      );
      respHeaders.append(
        "Set-Cookie",
        "hatch_native_auth_state=flow_started; Path=/; HttpOnly; Secure; SameSite=Strict"
      );
      return new Response(
        JSON.stringify({ csrf_token: "tok_777", flow_state: "started" }),
        { status: 201, headers: respHeaders }
      );
    }

    if (urlStr === "https://muse.ai/api/auth/native/saved-accounts") {
      const cookieHdr = hdrs.get("cookie") ?? "";
      const csrfHdr = hdrs.get("x-hatch-csrf-token") ?? "";
      if (
        !cookieHdr.includes("hatch_native_auth_csrf=tok_777") ||
        csrfHdr !== "tok_777"
      ) {
        return new Response(JSON.stringify({ error: "CSRF mismatch" }), {
          status: 403,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ saved_accounts: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    return new Response("Not Found", { status: 404 });
  }) as typeof fetch;

  try {
    const res1 = await handleMuseContainerGatewayEdge({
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
    assert.equal(res1.status, 201);
    const json1 = (await res1.json()) as { csrf_token: string };
    assert.equal(json1.csrf_token, "tok_777");
    const mirrorHdr = res1.headers.get("set-cookie") ?? "";
    assert.ok(mirrorHdr.includes(containerMirrorCookieName("CTR-05")));

    const res2 = await handleMuseContainerGatewayEdge({
      env,
      request: new Request(
        "https://musehub-studio.pages.dev/muse-web/CTR-05/api/auth/native/saved-accounts",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Hatch-CSRF-Token": "tok_777",
          },
          body: "{}",
        }
      ),
    });
    assert.equal(res2.status, 200);
    const json2 = (await res2.json()) as { saved_accounts: unknown[] };
    assert.deepEqual(json2.saved_accounts, []);
    assert.equal(capturedCalls.length, 2);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("buildContainerHeadShim rewrites fetch(string | URL | Request), api.muse.ai, XHR, and strip meta CSP", async () => {
  const shim = buildContainerHeadShim("CTR-03", "muse.ai", "/");
  assert.equal(shim.includes('"containerId":"CTR-03"'), true);
  assert.equal(shim.includes('"storagePrefix":"__musehub_CTR-03__:"'), true);
  assert.equal(shim.includes('"gatewayPrefix":"/muse-web/CTR-03"'), true);

  // Verify meta Content-Security-Policy tags are stripped during injection
  const injected = injectContainerShimIntoHtml(
    '<html><head><meta http-equiv="Content-Security-Policy" content="script-src \'none\'"><title>Muse</title></head></html>',
    shim
  );
  assert.equal(injected.toLowerCase().includes("http-equiv"), false);

  // Execute shim JS inside a VM context to verify runtime fetch(string | URL | Request) & form.submit()
  const scriptCode = shim.replace(/^<script>|<\/script>$/g, "");
  const fetchedTargets: Array<{ input: unknown; init: unknown }> = [];
  let submittedFormAction = "";

  function FakeForm(this: { actionAttr: string }) {
    this.actionAttr = "/api/oidc/start";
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
      assign: () => {},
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
  await patchedFetch("/_next/static/immutable/chunks/app.js");

  assert.equal(fetchedTargets[0].input, "/muse-web/CTR-03/api/auth/native/restart");
  assert.equal(
    fetchedTargets[1].input,
    "/muse-web/CTR-03/patrique/pages/landing/images?locale=en&__site=api.muse.ai"
  );
  assert.equal(fetchedTargets[2].input, "/muse-web/CTR-03/api/auth/native/send-otp");
  assert.equal(
    (fetchedTargets[2].init as { duplex?: string })?.duplex,
    "half"
  );
  assert.equal(
    fetchedTargets[3].input,
    "/_next/static/immutable/chunks/app.js"
  );

  // Verify XHR with URL object & programmatic form.submit()
  const xhr = new (FakeXHR as unknown as {
    new (): { open: (m: string, u: URL) => void };
  })();
  xhr.open("POST", new URL("https://muse.ai/api/auth/native/start"));
  assert.equal(xhrOpenedUrl, "/muse-web/CTR-03/api/auth/native/start");

  const form = new (FakeForm as unknown as {
    new (): { submit: () => void };
  })();
  form.submit();
  assert.equal(submittedFormAction, "/muse-web/CTR-03/api/oidc/start");

  const ssoHtml = renderExternalSsoNoticeHtml(
    "CTR-03",
    "https://accounts.google.com/o/oauth2/v2/auth"
  );
  assert.equal(ssoHtml.includes("Kontainer CTR-03"), true);
  assert.equal(ssoHtml.includes("accounts.google.com"), true);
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
  assert.equal(parsed.architecturePatterns.includes("CTR-XX"), true);

  const relay = await generateGeminiContentEdge({
    apiKey: "",
    systemInstruction: "Relay turn",
    contents: "Verifikasi skema migrasi edge KV",
  });
  assert.equal(relay.modelUsed, "deterministic-standalone");
  assert.equal(relay.text.includes("Mode Mandiri Tanpa API Eksternal"), true);
});
