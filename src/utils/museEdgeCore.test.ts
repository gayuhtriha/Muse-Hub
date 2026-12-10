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
  handleMuseStaticAssetEdge,
  injectContainerShimIntoHtml,
  loadContainerCookieJar,
  readContainerCookieJarWithRequestMirror,
  renderExternalSsoNoticeHtml,
  saveContainerCookieJar,
  serializeCookieJarHeader,
} from "../edge/museEdgeCore";
import {
  loadPinConfig,
  mintAuthSessionToken,
  verifyAuthSessionToken,
} from "../edge/museAuthAndSync";

function createMockKv(): MuseKvNamespace & {
  store: Map<string, string>;
  getCalls: number;
} {
  const store = new Map<string, string>();
  const mock = {
    store,
    getCalls: 0,
    async get(key: string) {
      mock.getCalls += 1;
      return store.get(key) ?? null;
    },
    async put(key: string, value: string) {
      store.set(key, value);
    },
    async delete(key: string) {
      store.delete(key);
    },
  };
  return mock;
}

test("Cloudflare KV container cookie jar isolates cookies per CTR-XX, scopes __Host-* strictly to apex muse.ai, and hits L1 RAM cache", async () => {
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

  const getCallsBeforeReads = kv.getCalls;
  const loaded1 = await loadContainerCookieJar(env, "CTR-01");
  const loaded2 = await loadContainerCookieJar(env, "CTR-01");
  // saveContainerCookieJar populated L1 cache so subsequent reads make 0 extra KV network calls
  assert.equal(kv.getCalls, getCallsBeforeReads);
  assert.deepEqual(loaded1, loaded2);

  assert.equal(
    serializeCookieJarHeader(loaded1, "muse.ai"),
    "datr=muse_datr_01; hatch_sess=sess_alpha123; __Host-hatch_one_tap=onetap_xyz"
  );
  // Subdomain auth.muse.ai receives shared .muse.ai cookies (datr, hatch_sess) but NOT __Host-*
  assert.equal(
    serializeCookieJarHeader(loaded1, "auth.muse.ai"),
    "datr=muse_datr_01; hatch_sess=sess_alpha123"
  );
  assert.equal(
    serializeCookieJarHeader(loaded1, "auth.meta.com"),
    "datr=meta_datr_99"
  );

  await clearContainerCookieJar(env, "CTR-01");
  assert.equal(Object.keys(await loadContainerCookieJar(env, "CTR-01")).length, 0);
});

test("L1 PIN config & verified session token caches avoid repeated KV reads and HMAC re-derivations", async () => {
  const kv = createMockKv();
  const secretHex = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90";
  kv.store.set(
    "security:pin_config",
    JSON.stringify({
      saltHex: "00112233445566778899aabbccddeeff",
      pinHashHex: "ffeeddccbbaa99887766554433221100ffeeddccbbaa99887766554433221100",
      secretKeyHex: secretHex,
      updatedAt: "2026-12-10T00:00:00.000Z",
    })
  );
  const env: MuseEdgeEnv = { MUSEHUB_KV: kv };

  const cfg1 = await loadPinConfig(env);
  const cfg2 = await loadPinConfig(env);
  const cfg3 = await loadPinConfig(env);
  assert.equal(kv.getCalls, 1);
  assert.equal(cfg1?.secretKeyHex, secretHex);
  assert.equal(cfg2?.secretKeyHex, secretHex);
  assert.equal(cfg3?.secretKeyHex, secretHex);

  const now = Date.now();
  const token = await mintAuthSessionToken(secretHex, now);
  assert.equal(await verifyAuthSessionToken(token, secretHex, now + 10), true);
  assert.equal(await verifyAuthSessionToken(token, secretHex, now + 20), true);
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

test("buildUpstreamGatewayHeaders sends navigation headers to auth.meta.com and strips /muse-web/CTR-XX prefix from Next-Url RSC headers", () => {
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

  const rscReq = new Request(
    "https://musehub-studio.pages.dev/muse-web/CTR-01/inbox?_rsc=abc",
    {
      method: "GET",
      headers: {
        RSC: "1",
        "Next-Url": "/muse-web/CTR-01/inbox",
      },
    }
  );
  const rscHdrs = buildUpstreamGatewayHeaders(
    rscReq,
    "muse.ai",
    "/inbox",
    "/inbox?_rsc=abc",
    "hatch_sess=ok"
  );
  assert.equal(rscHdrs.get("RSC"), "1");
  assert.equal(rscHdrs.get("Next-Url"), "/inbox");
});

test("handleMuseStaticAssetEdge caches immutable /_next/static/* chunks in Cloudflare caches.default and serves warm hits with 0 upstream fetches", async () => {
  const prevFetch = globalThis.fetch;
  const g = globalThis as unknown as {
    caches?: {
      default: {
        match(req: Request): Promise<Response | undefined>;
        put(req: Request, res: Response): Promise<void>;
      };
    };
  };
  const prevCaches = g.caches;

  const cacheStore = new Map<string, Response>();
  let upstreamFetches = 0;
  let waitedPromises = 0;

  g.caches = {
    default: {
      async match(req: Request) {
        const hit = cacheStore.get(req.url);
        return hit ? hit.clone() : undefined;
      },
      async put(req: Request, res: Response) {
        cacheStore.set(req.url, res.clone());
      },
    },
  };

  globalThis.fetch = (async () => {
    upstreamFetches += 1;
    return new Response("console.log('chunk-v535');", {
      status: 200,
      headers: { "Content-Type": "application/javascript" },
    });
  }) as typeof fetch;

  try {
    const waitTasks: Promise<unknown>[] = [];
    const waitUntil = (p: Promise<unknown>) => {
      waitedPromises += 1;
      waitTasks.push(p);
    };
    const assetUrl =
      "https://musehub-studio.pages.dev/_next/static/immutable/chunks/0ibo8mput6zyu.js";

    const res1 = await handleMuseStaticAssetEdge(new Request(assetUrl), waitUntil);
    await Promise.all(waitTasks);
    assert.equal(res1.status, 200);
    assert.equal(
      res1.headers.get("Cache-Control"),
      "public, max-age=31536000, immutable"
    );
    assert.equal(await res1.text(), "console.log('chunk-v535');");
    assert.equal(upstreamFetches, 1);
    assert.equal(waitedPromises, 1);

    // Second request hits Edge Cache directly without touching upstream
    const res2 = await handleMuseStaticAssetEdge(new Request(assetUrl), waitUntil);
    assert.equal(res2.status, 200);
    assert.equal(await res2.text(), "console.log('chunk-v535');");
    assert.equal(upstreamFetches, 1);
  } finally {
    globalThis.fetch = prevFetch;
    g.caches = prevCaches;
  }
});

test("handleMuseContainerGatewayEdge streams HTML immediately via HTMLRewriter when available", async () => {
  const prevFetch = globalThis.fetch;
  const g = globalThis as unknown as {
    HTMLRewriter?: unknown;
  };
  const prevRewriter = g.HTMLRewriter;

  let rewriterUsed = false;
  let prependedShim = "";
  let metaRemoved = false;

  class MockHTMLRewriter {
    private handlers: Array<{
      selector: string;
      element?: (el: {
        getAttribute(name: string): string | null;
        prepend(content: string, opts?: { html?: boolean }): void;
        remove(): void;
      }) => void;
    }> = [];

    on(
      selector: string,
      h: {
        element?: (el: {
          getAttribute(name: string): string | null;
          prepend(content: string, opts?: { html?: boolean }): void;
          remove(): void;
        }) => void;
      }
    ) {
      this.handlers.push({ selector, element: h.element });
      return this;
    }

    transform(response: Response): Response {
      rewriterUsed = true;
      for (const h of this.handlers) {
        if (h.selector === "meta[http-equiv]" && h.element) {
          h.element({
            getAttribute: () => "Content-Security-Policy",
            prepend: () => {},
            remove: () => {
              metaRemoved = true;
            },
          });
        }
        if (h.selector === "head" && h.element) {
          h.element({
            getAttribute: () => null,
            prepend: (content: string) => {
              prependedShim = content;
            },
            remove: () => {},
          });
        }
      }
      return response;
    }
  }

  g.HTMLRewriter = MockHTMLRewriter;
  globalThis.fetch = (async () => {
    return new Response("<!doctype html><html><head><title>Muse</title></head><body>stream</body></html>", {
      status: 200,
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  }) as typeof fetch;

  try {
    const kv = createMockKv();
    const res = await handleMuseContainerGatewayEdge({
      env: { MUSEHUB_KV: kv },
      request: new Request("https://musehub-studio.pages.dev/muse-web/CTR-01/"),
    });
    assert.equal(res.status, 200);
    assert.equal(rewriterUsed, true);
    assert.equal(metaRemoved, true);
    assert.ok(prependedShim.includes("__MUSEHUB_CONTAINER_ID__"));
  } finally {
    globalThis.fetch = prevFetch;
    g.HTMLRewriter = prevRewriter;
  }
});

test("handleMuseContainerGatewayEdge short-circuits post-OTP auth.meta.com/hatch/session/* directly to /muse-web/CTR-01/ via 303", async () => {
  const kv = createMockKv();
  const env: MuseEdgeEnv = { MUSEHUB_KV: kv };

  const recoverMeta = await handleMuseContainerGatewayEdge({
    env,
    request: new Request(
      "https://musehub-studio.pages.dev/muse-web/CTR-01/__external-sso?provider=auth.meta.com&target=" +
        encodeURIComponent("https://auth.meta.com/hatch/session/bootstrap/")
    ),
  });
  assert.equal(recoverMeta.status, 303);
  assert.equal(recoverMeta.headers.get("location"), "/muse-web/CTR-01/");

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

test("buildContainerHeadShim rewrites fetch(Request) via arrayBuffer, rewrites EventSource, and short-circuits hatch/session form.submit()", async () => {
  const shim = buildContainerHeadShim("CTR-01", "muse.ai", "/?aymh_complete=1");
  const injected = injectContainerShimIntoHtml(
    "<html><head><title>Muse</title></head></html>",
    shim
  );
  assert.ok(injected.includes("__MUSEHUB_CONTAINER_ID__"));

  const scriptCode = shim.replace(/^<script>|<\/script>$/g, "");
  let submittedFormAction = "";
  let capturedFetchUrl = "";
  let capturedFetchBodyText = "";
  let capturedEventSourceUrl = "";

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

  class FakeEventSource {
    url: string;
    constructor(url: string | URL) {
      this.url = String(url);
      capturedEventSourceUrl = this.url;
    }
  }

  const sandboxWindow: Record<string, unknown> = {
    URL,
    Request,
    Headers,
    Proxy,
    HTMLFormElement: FakeForm,
    XMLHttpRequest: FakeXHR,
    EventSource: FakeEventSource,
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
    fetch: async (urlOrReq: unknown, init?: RequestInit) => {
      capturedFetchUrl = String(urlOrReq);
      if (init?.body instanceof ArrayBuffer) {
        capturedFetchBodyText = new TextDecoder().decode(init.body);
      }
      return { ok: true };
    },
  };
  sandboxWindow.window = sandboxWindow;
  sandboxWindow.parent = sandboxWindow;

  vm.runInNewContext(scriptCode, sandboxWindow);

  assert.equal(
    rawBacking.get("__musehub_CTR-01__:auth_meta_session_bootstrap_attempted"),
    "1"
  );

  // Test non-stalling fetch(new Request(...)) rewrite via arrayBuffer()
  const ShimmedFetch = sandboxWindow.fetch as (input: Request) => Promise<unknown>;
  await ShimmedFetch(
    new Request("https://api.muse.ai/v1/threads", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ hello: "muse" }),
    })
  );
  assert.equal(
    capturedFetchUrl,
    "/muse-web/CTR-01/v1/threads?__site=api.muse.ai"
  );
  assert.equal(capturedFetchBodyText, '{"hello":"muse"}');

  // Test EventSource rewrite
  const ShimmedES = sandboxWindow.EventSource as { new (u: string): { url: string } };
  new ShimmedES("https://api.muse.ai/v1/stream?token=1");
  assert.equal(
    capturedEventSourceUrl,
    "/muse-web/CTR-01/v1/stream?token=1&__site=api.muse.ai"
  );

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
