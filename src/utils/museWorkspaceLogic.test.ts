import test from "node:test";
import assert from "node:assert/strict";
import {
  type BridgeChannel,
  type MuseAccount,
  appendAccountMessage,
  appendBoundedMemoryNote,
  computeWorkspaceSummary,
  filterAccounts,
  forwardMessageBetweenAccounts,
  generateContainerId,
  getNextAvailableContainerId,
  getNextRelayAccounts,
  isSafeAvatarUrl,
  normalizeHandle,
  validateAccountInput,
  validateBridgeInput,
} from "./museWorkspaceLogic";
import {
  INITIAL_BRIDGE_CHANNELS,
  INITIAL_MUSE_ACCOUNTS,
  INITIAL_OPERATOR_NOTES,
  INITIAL_SHARED_CORTEX,
  purgeLegacyDummySeedData,
} from "../data/seedWorkspace";

const FIXTURE_ACCOUNTS: MuseAccount[] = [
  {
    id: "acc-1",
    containerId: "CTR-01",
    name: "Akun Riset",
    handle: "@muse.strategi",
    email: "akun1@example.com",
    role: "Riset Produk",
    portalUrl: "https://muse.ai/",
    status: "active",
    systemPrompt: "Fokus riset produk",
    memoryContext: "Konteks awal CTR-01",
    quickPrompts: [],
    lastActiveAt: "09:42",
    messages: [
      {
        id: "m-101",
        senderRole: "user",
        senderLabel: "Operator",
        content: "Rangkum fokus proyek",
        timestamp: "09:40",
      },
      {
        id: "m-102",
        senderRole: "assistant",
        senderLabel: "Akun Riset",
        content: "Fokus efisiensi multi-kontainer.",
        timestamp: "09:42",
      },
    ],
  },
  {
    id: "acc-2",
    containerId: "CTR-02",
    name: "Akun Kreatif",
    handle: "@muse.kreatif",
    email: "akun2@example.com",
    role: "Kreatif",
    portalUrl: "https://muse.ai/",
    status: "active",
    systemPrompt: "Fokus penulisan",
    memoryContext: "",
    quickPrompts: [],
    lastActiveAt: "09:45",
    messages: [],
  },
  {
    id: "acc-3",
    containerId: "CTR-03",
    name: "Akun Arsitek",
    handle: "@muse.arsitek",
    email: "akun3@example.com",
    role: "Arsitektur",
    portalUrl: "https://muse.ai/",
    status: "active",
    systemPrompt: "Fokus arsitektur",
    memoryContext: "",
    quickPrompts: [],
    lastActiveAt: "09:30",
    messages: [],
  },
  {
    id: "acc-4",
    containerId: "CTR-04",
    name: "Akun Operasional",
    handle: "@muse.ops",
    email: "akun4@example.com",
    role: "Operasional",
    portalUrl: "https://muse.ai/",
    status: "paused",
    systemPrompt: "Fokus SOP",
    memoryContext: "",
    quickPrompts: [],
    lastActiveAt: "Kemarin",
    messages: [],
  },
];

const FIXTURE_BRIDGES: BridgeChannel[] = [
  {
    id: "br-1",
    name: "Bridge 1",
    topic: "Topik 1",
    participantIds: ["acc-1", "acc-2"],
    autoSyncMemory: true,
    updatedAt: "09:48",
    messages: [],
  },
  {
    id: "br-2",
    name: "Bridge 2",
    topic: "Topik 2",
    participantIds: ["acc-1", "acc-3", "acc-2"],
    autoSyncMemory: true,
    updatedAt: "09:35",
    messages: [],
  },
];

test("production initial workspace state is 100% clean with zero dummy records and purges legacy cached seed items", () => {
  assert.equal(INITIAL_MUSE_ACCOUNTS.length, 0);
  assert.equal(INITIAL_BRIDGE_CHANNELS.length, 0);
  assert.equal(INITIAL_OPERATOR_NOTES.length, 0);
  assert.equal(INITIAL_SHARED_CORTEX.globalEngineeringDna, "");
  assert.equal(INITIAL_SHARED_CORTEX.projectCapsules.length, 0);
  assert.equal(INITIAL_SHARED_CORTEX.episodicBus.length, 0);

  const realUserAccount: MuseAccount = {
    ...FIXTURE_ACCOUNTS[0],
    id: "acc-real-user-1",
    containerId: "CTR-01",
    name: "Muse Utama",
    handle: "@muse.utama",
    subscribedCapsuleIds: ["cap-modular-graph", "cap-real-1"],
  };

  const cleaned = purgeLegacyDummySeedData({
    accounts: [
      { ...FIXTURE_ACCOUNTS[0], id: "acc-strategist" },
      realUserAccount,
    ],
    bridges: [
      {
        id: "bridge-launch-campaign",
        name: "Dummy Bridge",
        topic: "Dummy",
        participantIds: ["acc-strategist", "acc-real-user-1"],
        autoSyncMemory: true,
        updatedAt: "09:00",
        messages: [],
      },
    ],
    operatorNotes: [
      {
        id: "note-seed-1",
        title: "Dummy Note",
        content: "Dummy",
        category: "ide",
        tags: [],
        pinned: false,
        checklist: [],
        createdAt: "09:00",
        updatedAt: "09:00",
      },
      {
        id: "note-real-1",
        title: "Catatan Asli",
        content: "Catatan produksi nyata",
        category: "riset",
        tags: ["produksi"],
        pinned: true,
        checklist: [],
        createdAt: "10:00",
        updatedAt: "10:00",
      },
    ],
    sharedCortex: {
      globalEngineeringDna:
        "• Pisahkan logika bisnis/state murni (src/utils/*) dari komponen antarmuka (src/components/*)",
      projectCapsules: [
        {
          id: "cap-modular-graph",
          slug: "dummy",
          name: "Dummy",
          accentColor: "indigo",
          summary: "Dummy",
          architecturePatterns: "",
          workflowRules: "",
          lessonsLearned: "",
          updatedAt: "09:00",
          sourceContainerIds: [],
        },
        {
          id: "cap-real-1",
          slug: "real-project",
          name: "Proyek Produksi Nyata",
          accentColor: "emerald",
          summary: "Pola produksi nyata",
          architecturePatterns: "- Serverless Cloudflare",
          workflowRules: "- CI otomatis",
          lessonsLearned: "- Isolasi KV",
          updatedAt: "10:00",
          sourceContainerIds: ["CTR-01"],
        },
      ],
      episodicBus: [
        {
          id: "ep-seed-1",
          containerId: "CTR-03",
          accountName: "Citra Wijaya",
          decisionSummary: "Dummy",
          timestamp: "09:00",
        },
      ],
    },
  });

  assert.equal(cleaned.accounts.length, 1);
  assert.equal(cleaned.accounts[0].id, "acc-real-user-1");
  assert.deepEqual(cleaned.accounts[0].subscribedCapsuleIds, ["cap-real-1"]);
  assert.equal(cleaned.bridges.length, 0);
  assert.equal(cleaned.operatorNotes.length, 1);
  assert.equal(cleaned.operatorNotes[0].id, "note-real-1");
  assert.equal(cleaned.sharedCortex.globalEngineeringDna, "");
  assert.equal(cleaned.sharedCortex.projectCapsules.length, 1);
  assert.equal(cleaned.sharedCortex.projectCapsules[0].id, "cap-real-1");
  assert.equal(cleaned.sharedCortex.episodicBus.length, 0);
});

test("generateContainerId, getNextAvailableContainerId, and isSafeAvatarUrl work safely", () => {
  assert.equal(generateContainerId(1), "CTR-01");
  assert.equal(generateContainerId(12), "CTR-12");
  assert.equal(getNextAvailableContainerId([]), "CTR-01");
  const afterDelete = FIXTURE_ACCOUNTS.slice(1);
  assert.equal(getNextAvailableContainerId(afterDelete), "CTR-05");

  assert.equal(isSafeAvatarUrl("/src/assets/images/custom_avatar.jpg"), true);
  assert.equal(isSafeAvatarUrl("https://cdn.example.com/avatar.png"), true);
  assert.equal(isSafeAvatarUrl("javascript:alert(1)"), false);
  assert.equal(isSafeAvatarUrl("data:text/html,<h1>x</h1>"), false);
  assert.equal(isSafeAvatarUrl("/src/assets/../secret"), false);

  const bounded = appendBoundedMemoryNote(
    "A".repeat(2390),
    "Baris baru penting",
    2400
  );
  assert.ok(bounded.length <= 2400);
  assert.match(bounded, /Baris baru penting/);

  assert.equal(normalizeHandle("Muse Riset"), "@muse.riset");
  assert.equal(normalizeHandle("@muse.kreatif"), "@muse.kreatif");
});

test("validateAccountInput rejects empty fields and duplicate handles", () => {
  const emptyCheck = validateAccountInput(
    {
      name: "",
      handle: "",
      email: "invalid-email",
      role: "",
      systemPrompt: "",
    },
    FIXTURE_ACCOUNTS
  );

  assert.equal(emptyCheck.valid, false);
  assert.ok(emptyCheck.errors.name);
  assert.ok(emptyCheck.errors.handle);
  assert.ok(emptyCheck.errors.email);
  assert.ok(emptyCheck.errors.role);
  assert.ok(emptyCheck.errors.systemPrompt);

  const duplicateHandleCheck = validateAccountInput(
    {
      name: "Akun Duplikat",
      handle: "muse.strategi",
      email: "baru@muse.id",
      role: "Riset",
      systemPrompt: "Fokus riset pasar",
    },
    FIXTURE_ACCOUNTS
  );

  assert.equal(duplicateHandleCheck.valid, false);
  assert.ok(duplicateHandleCheck.errors.handle);

  const validCheck = validateAccountInput(
    {
      name: "Akun SEO",
      handle: "muse.seo",
      email: "seo@muse-studio.id",
      role: "Spesialis SEO",
      portalUrl: "https://muse.ai/workspace/seo",
      systemPrompt: "Optimasi struktur konten organik.",
    },
    FIXTURE_ACCOUNTS
  );
  assert.equal(validCheck.valid, true);
});

test("validateBridgeInput requires name, topic, and at least 2 unique Muse accounts", () => {
  const invalidSingle = validateBridgeInput({
    name: "Jembatan Tunggal",
    topic: "Tes",
    participantIds: ["acc-1", "acc-1"],
  });
  assert.equal(invalidSingle.valid, false);
  assert.ok(invalidSingle.errors.participantIds);

  const validPair = validateBridgeInput({
    name: "Jembatan Strategi & Kreatif",
    topic: "Kolaborasi proyek",
    participantIds: ["acc-1", "acc-2"],
  });
  assert.equal(validPair.valid, true);
});

test("appendAccountMessage strictly isolates session messages per account", () => {
  const updated = appendAccountMessage(FIXTURE_ACCOUNTS, "acc-1", {
    id: "m-test-999",
    senderRole: "user",
    senderLabel: "Operator",
    content: "Pesan terisolasi untuk CTR-01",
    timestamp: "10:15",
  });

  const acc1 = updated.find((a) => a.id === "acc-1")!;
  const acc2 = updated.find((a) => a.id === "acc-2")!;

  assert.equal(acc1.messages.length, FIXTURE_ACCOUNTS[0].messages.length + 1);
  assert.equal(acc2.messages.length, FIXTURE_ACCOUNTS[1].messages.length);
});

test("forwardMessageBetweenAccounts bridges context from source account to target account", () => {
  const sourceMessageId = FIXTURE_ACCOUNTS[0].messages[1].id;
  const result = forwardMessageBetweenAccounts(
    FIXTURE_ACCOUNTS,
    "acc-1",
    "acc-2",
    sourceMessageId,
    "Ubah menjadi 3 poin eksekusi",
    "10:20"
  );

  assert.ok(result.transferredMessage);
  const targetAcc = result.accounts.find((a) => a.id === "acc-2")!;
  const lastMsg = targetAcc.messages[targetAcc.messages.length - 1];
  assert.equal(lastMsg.senderRole, "bridge");
  assert.ok(lastMsg.content.includes("@muse.strategi"));
  assert.ok(lastMsg.content.includes("Ubah menjadi 3 poin eksekusi"));
  assert.ok(targetAcc.memoryContext.includes("@muse.strategi"));
});

test("filterAccounts and getNextRelayAccounts return accurate subsets", () => {
  const pausedOnly = filterAccounts(
    FIXTURE_ACCOUNTS,
    FIXTURE_BRIDGES,
    "",
    "paused"
  );
  assert.equal(pausedOnly.length, 1);
  assert.equal(pausedOnly[0].id, "acc-4");

  const searchArchitect = filterAccounts(
    FIXTURE_ACCOUNTS,
    FIXTURE_BRIDGES,
    "CTR-03",
    "all"
  );
  assert.equal(searchArchitect.length, 1);
  assert.equal(searchArchitect[0].handle, "@muse.arsitek");

  const relayList = getNextRelayAccounts(FIXTURE_BRIDGES[1], FIXTURE_ACCOUNTS);
  assert.equal(relayList.length, 3);

  const summary = computeWorkspaceSummary(FIXTURE_ACCOUNTS, FIXTURE_BRIDGES);
  assert.equal(summary.totalAccounts, 4);
  assert.equal(summary.activeAccounts, 3);
  assert.equal(summary.totalBridges, 2);
});
