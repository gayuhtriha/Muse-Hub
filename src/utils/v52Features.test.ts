import test from "node:test";
import assert from "node:assert/strict";
import {
  buildContainerHeadShim,
  type EdgeExecutionContext,
  type MuseKvNamespace,
} from "../edge/museEdgeCore";
import {
  derivePinHashHex,
  handleAuthStatusGet,
  handleChangeOrRemovePinPost,
  handleCloudWorkspaceSyncGet,
  handleCloudWorkspaceSyncPost,
  handleLogoutPinPost,
  handleSetupFirstPinPost,
  handleVerifyPinPost,
  mintAuthSessionToken,
  requireEdgeAuth,
  timingSafeEqualHex,
  verifyAuthSessionToken,
} from "../edge/museAuthAndSync";
import {
  DEFAULT_PROMPT_TEMPLATES,
  clearExpiredCooldowns,
  createPromptTemplate,
  formatCooldownRemaining,
  isAccountInCooldown,
  planQuotaFailover,
  renderPromptTemplate,
  validatePromptTemplateInput,
} from "./v52FeaturesLogic";
import type { MuseAccount } from "./museWorkspaceLogic";
import type { SharedCortexState } from "./sharedCortexLogic";

function createMockKv(): MuseKvNamespace & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    async get(k: string) {
      return store.get(k) ?? null;
    },
    async put(k: string, v: string) {
      store.set(k, v);
    },
    async delete(k: string) {
      store.delete(k);
    },
  };
}

function makeCtx(
  url: string,
  method: string,
  kv: MuseKvNamespace,
  body?: unknown,
  headers?: Record<string, string>
): EdgeExecutionContext {
  const reqHeaders = new Headers({
    "X-Requested-With": "MuseHub",
    ...(headers ?? {}),
  });
  if (body !== undefined) {
    reqHeaders.set("Content-Type", "application/json");
  }
  return {
    request: new Request(url, {
      method,
      headers: reqHeaders,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
    env: { MUSEHUB_KV: kv },
  };
}

test("WebCrypto PBKDF2 PIN Gate enforces first-run setup, 401 lock, session unlock, change-pin, logout, and remove-pin", async () => {
  const kv = createMockKv();

  // 1. Before PIN is configured: status is pinConfigured=false, authenticated=true, requireEdgeAuth allows
  const st0 = await (
    await handleAuthStatusGet(makeCtx("https://musehub.local/api/auth/status", "GET", kv))
  ).json();
  assert.equal(st0.pinConfigured, false);
  assert.equal(st0.authenticated, true);
  assert.equal(
    await requireEdgeAuth(makeCtx("https://musehub.local/api/muse/container-info", "GET", kv)),
    null
  );

  // 2. First-time PIN setup creates PBKDF2 hash in KV and issues HttpOnly session cookie
  const setupRes = await handleSetupFirstPinPost(
    makeCtx("https://musehub.local/api/auth/setup-pin", "POST", kv, {
      pin: "884299",
    })
  );
  assert.equal(setupRes.status, 200);
  const setCookie = setupRes.headers.get("set-cookie") || "";
  assert.ok(setCookie.includes("musehub_auth="));
  assert.ok(setCookie.includes("HttpOnly"));
  const cookiePair = setCookie.split(";")[0];

  // 3. Unauthenticated request without cookie is now strictly blocked with 401!
  const lockedResp = await requireEdgeAuth(
    makeCtx("https://musehub.local/api/muse/container-info", "GET", kv)
  );
  assert.ok(lockedResp);
  assert.equal(lockedResp.status, 401);

  // 4. Request WITH valid session cookie is authorized!
  const unlockedResp = await requireEdgeAuth(
    makeCtx("https://musehub.local/api/muse/container-info", "GET", kv, undefined, {
      Cookie: cookiePair,
    })
  );
  assert.equal(unlockedResp, null);

  // 5. Wrong PIN is rejected with 401; correct PIN issues valid cookie
  const wrongVerify = await handleVerifyPinPost(
    makeCtx("https://musehub.local/api/auth/verify-pin", "POST", kv, {
      pin: "0000",
    })
  );
  assert.equal(wrongVerify.status, 401);

  const rightVerify = await handleVerifyPinPost(
    makeCtx("https://musehub.local/api/auth/verify-pin", "POST", kv, {
      pin: "884299",
    })
  );
  assert.equal(rightVerify.status, 200);

  // 6. Change PIN rotates signing key (invalidating old cookie) and issues new cookie
  const changeRes = await handleChangeOrRemovePinPost(
    makeCtx("https://musehub.local/api/auth/change-pin", "POST", kv, {
      currentPin: "884299",
      newPin: "SovereignPass2026",
      action: "change",
    })
  );
  assert.equal(changeRes.status, 200);
  const newCookiePair = (changeRes.headers.get("set-cookie") || "").split(";")[0];

  // Old cookie must now be rejected (rotated secretKeyHex)
  const oldCookieDenied = await requireEdgeAuth(
    makeCtx("https://musehub.local/api/muse/container-info", "GET", kv, undefined, {
      Cookie: cookiePair,
    })
  );
  assert.ok(oldCookieDenied && oldCookieDenied.status === 401);

  // New cookie succeeds
  const newCookieAllowed = await requireEdgeAuth(
    makeCtx("https://musehub.local/api/muse/container-info", "GET", kv, undefined, {
      Cookie: newCookiePair,
    })
  );
  assert.equal(newCookieAllowed, null);

  // 7. Logout clears cookie; Remove PIN with verified currentPin disables lock cleanly
  const logoutRes = await handleLogoutPinPost(
    makeCtx("https://musehub.local/api/auth/logout", "POST", kv)
  );
  assert.ok((logoutRes.headers.get("set-cookie") || "").includes("Max-Age=0"));

  const removeRes = await handleChangeOrRemovePinPost(
    makeCtx("https://musehub.local/api/auth/change-pin", "POST", kv, {
      currentPin: "SovereignPass2026",
      action: "remove",
    })
  );
  assert.equal(removeRes.status, 200);
  const stEnd = await (
    await handleAuthStatusGet(makeCtx("https://musehub.local/api/auth/status", "GET", kv))
  ).json();
  assert.equal(stEnd.pinConfigured, false);
});

test("Cloud Workspace KV Sync persists accounts, Shared Cortex, and air-gapped notes setting behind PIN gate", async () => {
  const kv = createMockKv();
  const setup = await handleSetupFirstPinPost(
    makeCtx("https://musehub.local/api/auth/setup-pin", "POST", kv, {
      pin: "123456",
    })
  );
  const cookiePair = (setup.headers.get("set-cookie") || "").split(";")[0];

  // Blocked without cookie
  const unauthSync = await handleCloudWorkspaceSyncGet(
    makeCtx("https://musehub.local/api/muse/workspace-sync", "GET", kv)
  );
  assert.equal(unauthSync.status, 401);

  // Authorized POST saves snapshot while excluding operatorNotes when syncNotesToCloud=false
  const postRes = await handleCloudWorkspaceSyncPost(
    makeCtx(
      "https://musehub.local/api/muse/workspace-sync",
      "POST",
      kv,
      {
        updatedAtMs: 1700000000000,
        syncNotesToCloud: false,
        accounts: [{ id: "acc-1", containerId: "CTR-01", name: "Muse 1" }],
        bridges: [],
        sharedCortex: {
          globalEngineeringDna: "DNA Produksi",
          projectCapsules: [],
          episodicBus: [],
        },
        operatorNotes: [{ id: "n1", title: "Rahasia Lokal" }],
      },
      { Cookie: cookiePair }
    )
  );
  assert.equal(postRes.status, 200);

  const getRes = await handleCloudWorkspaceSyncGet(
    makeCtx("https://musehub.local/api/muse/workspace-sync", "GET", kv, undefined, {
      Cookie: cookiePair,
    })
  );
  const getJson = await getRes.json();
  assert.equal(getJson.ok, true);
  assert.equal(getJson.hasSnapshot, true);
  assert.equal(getJson.snapshot.accounts.length, 1);
  assert.equal(getJson.snapshot.operatorNotes, undefined);
});

test("Hot-Swap Quota Failover marks exhausted container in cooldown, wakes next active container, and builds handoff packet", () => {
  const nowMs = 1_800_000_000_000;
  const accounts: MuseAccount[] = [
    {
      id: "a1",
      containerId: "CTR-01",
      name: "Muse Satu",
      handle: "@muse.satu",
      email: "m1@example.com",
      role: "Arsitek",
      portalUrl: "https://muse.ai/",
      status: "active",
      systemPrompt: "S1",
      memoryContext: "Sedang merakit modul KV sync",
      quickPrompts: [],
      messages: [],
      lastActiveAt: "08:00",
    },
    {
      id: "a2",
      containerId: "CTR-02",
      name: "Muse Dua",
      handle: "@muse.dua",
      email: "m2@example.com",
      role: "Arsitek Cadangan",
      portalUrl: "https://muse.ai/",
      status: "active",
      systemPrompt: "S2",
      memoryContext: "",
      quickPrompts: [],
      messages: [],
      lastActiveAt: "08:00",
    },
  ];
  const cortex: SharedCortexState = {
    globalEngineeringDna: "Utamakan fungsi deterministik.",
    projectCapsules: [],
    episodicBus: [],
  };

  const outcome = planQuotaFailover({
    accounts,
    fromAccountId: "a1",
    sharedCortex: cortex,
    cooldownMinutes: 180,
    checkpointNote: "Selesaikan integrasi tombol Inject Iframe",
    nowMs,
    timestampLabel: "08:15",
  });

  assert.equal(outcome.ok, true);
  assert.equal(outcome.nextAccount?.containerId, "CTR-02");
  const updatedA1 = outcome.updatedAccounts.find((a) => a.id === "a1")!;
  assert.equal(isAccountInCooldown(updatedA1, nowMs), true);
  assert.equal(formatCooldownRemaining(updatedA1.cooldownUntilMs, nowMs), "3j");
  assert.ok(outcome.handoffPacket.includes("CTR-02"));
  assert.ok(outcome.handoffPacket.includes("Selesaikan integrasi tombol Inject Iframe"));
  assert.equal(outcome.updatedCortex.episodicBus.length, 1);
  assert.ok(outcome.updatedCortex.episodicBus[0].decisionSummary.includes("CTR-01 → CTR-02"));

  // After 3 hours pass, clearExpiredCooldowns restores CTR-01 back to active
  const restored = clearExpiredCooldowns(
    outcome.updatedAccounts,
    nowMs + 181 * 60_000
  );
  assert.equal(restored.changed, true);
  assert.equal(restored.accounts[0].status, "active");
  assert.equal(restored.accounts[0].cooldownUntilMs, undefined);
});

test("Prompt Vault templates validate, render variables cleanly, and head shim includes postMessage inject/pull bridge", async () => {
  assert.equal(DEFAULT_PROMPT_TEMPLATES.length >= 4, true);
  assert.equal(
    validatePromptTemplateInput({ title: "A", category: "custom", content: "" }).valid,
    false
  );
  const tpl = createPromptTemplate(
    {
      title: "Audit {{CONTAINER_ID}}",
      category: "audit",
      content: "Halo {{ACCOUNT_NAME}} ({{CONTAINER_ID}}): {{OBJECTIVE}}",
    },
    "08:20"
  );
  const rendered = renderPromptTemplate(
    tpl,
    {
      id: "a1",
      containerId: "CTR-07",
      name: "Muse Tujuh",
      handle: "@muse.7",
      email: "m7@example.com",
      role: "QA",
      portalUrl: "https://muse.ai/",
      status: "active",
      systemPrompt: "QA",
      memoryContext: "",
      quickPrompts: [],
      messages: [],
      lastActiveAt: "08:20",
    },
    { globalEngineeringDna: "", projectCapsules: [], episodicBus: [] },
    "Periksa keamanan cookie KV"
  );
  assert.equal(
    rendered,
    "Halo Muse Tujuh (CTR-07): Periksa keamanan cookie KV"
  );

  // Verify token signature helper & head shim postMessage bridge markers
  const h1 = await derivePinHashHex("9911", "00112233445566778899aabbccddeeff");
  assert.equal(timingSafeEqualHex(h1, h1), true);
  const tok = await mintAuthSessionToken("0123456789abcdef0123456789abcdef", 1000);
  assert.equal(
    await verifyAuthSessionToken(tok, "0123456789abcdef0123456789abcdef", 2000),
    true
  );

  const shim = buildContainerHeadShim("CTR-01", "muse.ai", "/");
  assert.equal(shim.includes("MUSEHUB_INJECT_PROMPT"), true);
  assert.equal(shim.includes("MUSEHUB_PULL_LAST_OUTPUT"), true);
});


test("Cloud Workspace KV Sync v5.4.0 preserves Android v1.3.0 fields on legacy Web POST and returns domSelectors on GET", async () => {
  const kv = createMockKv();
  await kv.put(
    "config:muse_dom_selectors",
    JSON.stringify({
      version: 2,
      chatInput: "textarea[data-testid='composer']",
      sendButton: "button[data-testid='send']",
      stopButton: "button[data-testid='stop']",
      artifactPanel: "iframe[src*='preview.muse.ai']",
    })
  );

  // 1. Android v1.3.0 POSTs full payload including 4 new fields
  const androidPost = await handleCloudWorkspaceSyncPost(
    makeCtx("https://musehub.local/api/muse/workspace-sync", "POST", kv, {
      version: "5.4",
      updatedAtMs: 1800000001000,
      syncNotesToCloud: true,
      accounts: [{ id: "acc-1", containerId: "CTR-01", name: "Utama" }],
      bridges: [],
      sharedCortex: { globalEngineeringDna: "DNA", projectCapsules: [], episodicBus: [] },
      projectWorkspaces: [{ id: "proj-1", title: "Kalkulator Pajak", projectArtifacts: [] }],
      skillVault: [{ id: "sk-1", category: "teknis", title: "Spaces Self-Test", confidenceScore: 0.9 }],
      capabilityLedger: [{ containerId: "CTR-02", kind: "CLI", name: "agent-reach" }],
      obsidianNotes: [{ id: "obs-1", title: "[[Arsitektur]]", content: "Catatan" }],
    })
  );
  assert.equal(androidPost.status, 200);

  // 2. Legacy Web v5.3.5 POSTs WITHOUT the 4 new fields (undefined)
  const legacyPost = await handleCloudWorkspaceSyncPost(
    makeCtx("https://musehub.local/api/muse/workspace-sync", "POST", kv, {
      updatedAtMs: 1800000002000,
      syncNotesToCloud: false,
      accounts: [{ id: "acc-1", containerId: "CTR-01", name: "Utama Web" }],
      bridges: [],
      sharedCortex: { globalEngineeringDna: "DNA Updated", projectCapsules: [], episodicBus: [] },
    })
  );
  assert.equal(legacyPost.status, 200);

  // 3. GET verifies accounts updated, 4 Android v1.3.0 fields preserved, and domSelectors included
  const getRes = await handleCloudWorkspaceSyncGet(
    makeCtx("https://musehub.local/api/muse/workspace-sync", "GET", kv)
  );
  assert.equal(getRes.status, 200);
  const body = await getRes.json();
  assert.equal(body.snapshot.accounts[0].name, "Utama Web");
  assert.equal(body.snapshot.projectWorkspaces.length, 1);
  assert.equal(body.snapshot.projectWorkspaces[0].id, "proj-1");
  assert.equal(body.snapshot.skillVault.length, 1);
  assert.equal(body.snapshot.capabilityLedger.length, 1);
  assert.equal(body.snapshot.obsidianNotes.length, 1);
  assert.equal(body.domSelectors.version, 2);
  assert.equal(body.domSelectors.artifactPanel, "iframe[src*='preview.muse.ai']");
});
