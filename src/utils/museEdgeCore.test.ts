import test from "node:test";
import assert from "node:assert/strict";
import {
  type MuseEdgeEnv,
  type MuseKvNamespace,
  applyUpstreamSetCookiesToJar,
  buildContainerHeadShim,
  checkAiRateLimit,
  clearContainerCookieJar,
  estimateTokenCount,
  generateGeminiContentEdge,
  loadContainerCookieJar,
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

test("buildContainerHeadShim and renderExternalSsoNoticeHtml scope container prefix safely", () => {
  const shim = buildContainerHeadShim("CTR-03", "muse.ai", "/dashboard");
  assert.equal(shim.includes('"containerId":"CTR-03"'), true);
  assert.equal(shim.includes('"storagePrefix":"__musehub_CTR-03__:"'), true);
  assert.equal(shim.includes('"gatewayPrefix":"/muse-web/CTR-03"'), true);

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
