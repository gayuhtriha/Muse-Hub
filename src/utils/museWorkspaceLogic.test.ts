import test from "node:test";
import assert from "node:assert/strict";
import {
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
} from "../data/seedWorkspace";

test("generateContainerId, getNextAvailableContainerId, and isSafeAvatarUrl work safely", () => {
  assert.equal(generateContainerId(1), "CTR-01");
  assert.equal(generateContainerId(12), "CTR-12");
  // Even after deleting CTR-01 from [CTR-01..CTR-04], next container must be CTR-05, never colliding with CTR-04
  const afterDelete = INITIAL_MUSE_ACCOUNTS.slice(1);
  assert.equal(getNextAvailableContainerId(afterDelete), "CTR-05");

  assert.equal(isSafeAvatarUrl("/src/assets/images/avatar_muse_strategist_1796435709834.jpg"), true);
  assert.equal(isSafeAvatarUrl("https://cdn.example.com/avatar.png"), true);
  assert.equal(isSafeAvatarUrl("javascript:alert(1)"), false);
  assert.equal(isSafeAvatarUrl("data:text/html,<h1>x</h1>"), false);
  assert.equal(isSafeAvatarUrl("/src/assets/../secret"), false);

  const bounded = appendBoundedMemoryNote("A".repeat(2390), "Baris baru penting", 2400);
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
    INITIAL_MUSE_ACCOUNTS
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
    INITIAL_MUSE_ACCOUNTS
  );

  assert.equal(duplicateHandleCheck.valid, false);
  assert.ok(duplicateHandleCheck.errors.handle);

  const validCheck = validateAccountInput(
    {
      name: "Nadia SEO",
      handle: "muse.seo",
      email: "nadia@muse-studio.id",
      role: "Spesialis SEO",
      portalUrl: "https://muse.ai/workspace/seo",
      systemPrompt: "Optimasi struktur konten organik.",
    },
    INITIAL_MUSE_ACCOUNTS
  );
  assert.equal(validCheck.valid, true);
});

test("validateBridgeInput requires name, topic, and at least 2 unique Muse accounts", () => {
  const invalidSingle = validateBridgeInput({
    name: "Jembatan Tunggal",
    topic: "Tes",
    participantIds: ["acc-strategist", "acc-strategist"],
  });
  assert.equal(invalidSingle.valid, false);
  assert.ok(invalidSingle.errors.participantIds);

  const validPair = validateBridgeInput({
    name: "Jembatan Strategi & Kreatif",
    topic: "Kolaborasi kampanye Q4",
    participantIds: ["acc-strategist", "acc-creative"],
  });
  assert.equal(validPair.valid, true);
});

test("appendAccountMessage strictly isolates session messages per account", () => {
  const updated = appendAccountMessage(
    INITIAL_MUSE_ACCOUNTS,
    "acc-strategist",
    {
      id: "m-test-999",
      senderRole: "user",
      senderLabel: "Operator",
      content: "Pesan terisolasi untuk Alya",
      timestamp: "10:15",
    }
  );

  const strategist = updated.find((a) => a.id === "acc-strategist")!;
  const creative = updated.find((a) => a.id === "acc-creative")!;

  assert.equal(
    strategist.messages.length,
    INITIAL_MUSE_ACCOUNTS[0].messages.length + 1
  );
  assert.equal(
    creative.messages.length,
    INITIAL_MUSE_ACCOUNTS[1].messages.length
  );
});

test("forwardMessageBetweenAccounts bridges context from source account to target account", () => {
  const sourceMessageId = INITIAL_MUSE_ACCOUNTS[0].messages[1].id;
  const result = forwardMessageBetweenAccounts(
    INITIAL_MUSE_ACCOUNTS,
    "acc-strategist",
    "acc-creative",
    sourceMessageId,
    "Ubah menjadi 3 headline iklan",
    "10:20"
  );

  assert.ok(result.transferredMessage);
  const targetAcc = result.accounts.find((a) => a.id === "acc-creative")!;
  const lastMsg = targetAcc.messages[targetAcc.messages.length - 1];
  assert.equal(lastMsg.senderRole, "bridge");
  assert.ok(lastMsg.content.includes("@muse.strategi"));
  assert.ok(lastMsg.content.includes("Ubah menjadi 3 headline iklan"));
  assert.ok(targetAcc.memoryContext.includes("@muse.strategi"));
});

test("filterAccounts and getNextRelayAccounts return accurate subsets", () => {
  const pausedOnly = filterAccounts(
    INITIAL_MUSE_ACCOUNTS,
    INITIAL_BRIDGE_CHANNELS,
    "",
    "paused"
  );
  assert.equal(pausedOnly.length, 1);
  assert.equal(pausedOnly[0].id, "acc-ops");

  const searchArchitect = filterAccounts(
    INITIAL_MUSE_ACCOUNTS,
    INITIAL_BRIDGE_CHANNELS,
    "CTR-03",
    "all"
  );
  assert.equal(searchArchitect.length, 1);
  assert.equal(searchArchitect[0].handle, "@muse.arsitek");

  const relayList = getNextRelayAccounts(
    INITIAL_BRIDGE_CHANNELS[1],
    INITIAL_MUSE_ACCOUNTS
  );
  assert.equal(relayList.length, 3);

  const summary = computeWorkspaceSummary(
    INITIAL_MUSE_ACCOUNTS,
    INITIAL_BRIDGE_CHANNELS
  );
  assert.equal(summary.totalAccounts, 4);
  assert.equal(summary.activeAccounts, 3);
  assert.equal(summary.totalBridges, 2);
});
