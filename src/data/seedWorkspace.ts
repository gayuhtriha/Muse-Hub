import type { BridgeChannel, MuseAccount } from "../utils/museWorkspaceLogic";
import type { OperatorNote } from "../utils/operatorNotesLogic";
import type { SharedCortexState } from "../utils/sharedCortexLogic";

export const LEGACY_DUMMY_DNA_SNIPPET =
  "Pisahkan logika bisnis/state murni (src/utils/*) dari komponen antarmuka";

export const LEGACY_DUMMY_ACCOUNT_IDS = new Set([
  "acc-strategist",
  "acc-creative",
  "acc-architect",
  "acc-ops",
]);

export const LEGACY_DUMMY_BRIDGE_IDS = new Set([
  "bridge-launch-campaign",
  "bridge-product-spec",
]);

export const LEGACY_DUMMY_NOTE_IDS = new Set([
  "note-seed-1",
  "note-seed-2",
  "note-seed-3",
]);

export const LEGACY_DUMMY_CAPSULE_IDS = new Set([
  "cap-modular-graph",
  "cap-multi-agent-ops",
]);

export const LEGACY_DUMMY_EPISODIC_IDS = new Set([
  "ep-seed-1",
  "ep-seed-2",
  "ep-seed-3",
]);

export const INITIAL_SHARED_CORTEX: SharedCortexState = {
  globalEngineeringDna: "",
  projectCapsules: [],
  episodicBus: [],
};

export const INITIAL_MUSE_ACCOUNTS: MuseAccount[] = [];

export const INITIAL_BRIDGE_CHANNELS: BridgeChannel[] = [];

export const INITIAL_OPERATOR_NOTES: OperatorNote[] = [];

/**
 * Purges legacy demo/seed records from previously persisted browser localStorage
 * while preserving 100% of real user-created accounts, capsules, bridges, and notes.
 */
export function purgeLegacyDummySeedData(input: {
  accounts: MuseAccount[];
  bridges: BridgeChannel[];
  operatorNotes: OperatorNote[];
  sharedCortex: SharedCortexState;
}): {
  accounts: MuseAccount[];
  bridges: BridgeChannel[];
  operatorNotes: OperatorNote[];
  sharedCortex: SharedCortexState;
} {
  const cleanCapsules = (input.sharedCortex.projectCapsules ?? []).filter(
    (c) => !LEGACY_DUMMY_CAPSULE_IDS.has(c.id)
  );
  const cleanEpisodic = (input.sharedCortex.episodicBus ?? []).filter(
    (e) => !LEGACY_DUMMY_EPISODIC_IDS.has(e.id)
  );
  const rawDna = input.sharedCortex.globalEngineeringDna ?? "";
  const cleanDna = rawDna.includes(LEGACY_DUMMY_DNA_SNIPPET) ? "" : rawDna;

  const cleanAccounts = (input.accounts ?? [])
    .filter((a) => !LEGACY_DUMMY_ACCOUNT_IDS.has(a.id))
    .map((a) => ({
      ...a,
      subscribedCapsuleIds: Array.isArray(a.subscribedCapsuleIds)
        ? a.subscribedCapsuleIds.filter(
            (cid) => !LEGACY_DUMMY_CAPSULE_IDS.has(cid)
          )
        : [],
    }));

  const validAccountIds = new Set(cleanAccounts.map((a) => a.id));

  const cleanBridges = (input.bridges ?? [])
    .filter((b) => !LEGACY_DUMMY_BRIDGE_IDS.has(b.id))
    .map((b) => ({
      ...b,
      participantIds: b.participantIds.filter((pid) =>
        validAccountIds.has(pid)
      ),
    }))
    .filter((b) => b.participantIds.length >= 2);

  const cleanNotes = (input.operatorNotes ?? []).filter(
    (n) => !LEGACY_DUMMY_NOTE_IDS.has(n.id)
  );

  return {
    accounts: cleanAccounts,
    bridges: cleanBridges,
    operatorNotes: cleanNotes,
    sharedCortex: {
      globalEngineeringDna: cleanDna,
      projectCapsules: cleanCapsules,
      episodicBus: cleanEpisodic,
    },
  };
}
