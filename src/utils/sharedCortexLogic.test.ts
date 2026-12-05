import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_EFFECTIVE_MEMORY_CHARS,
  MAX_EPISODIC_ENTRIES,
  MAX_EPISODIC_TOTAL_CHARS,
  MAX_PROJECT_CAPSULE_CHARS,
  appendEpisodicEntry,
  buildDeterministicHandoffBundle,
  buildMuseWebBootstrapMarkdown,
  composeEffectiveAgentMemory,
  computeMemoryBudgetBreakdown,
  copyTextSafely,
  createProjectCapsule,
  getCapsuleContentLength,
  mergeDistilledPatternIntoCapsule,
  promoteNoteToCapsule,
} from "./sharedCortexLogic";
import { validateWorkspaceBackupPayload } from "./operatorNotesLogic";

test("composeEffectiveAgentMemory strictly stays <= 5700 chars even under extreme oversized inputs", () => {
  const hugeString = "A".repeat(10000);
  const capsules = Array.from({ length: 6 }, (_, idx) =>
    createProjectCapsule(
      {
        name: `Proyek Besar ${idx + 1}`,
        accentColor: "indigo",
        summary: hugeString,
        architecturePatterns: hugeString,
        workflowRules: hugeString,
        lessonsLearned: hugeString,
        sourceContainerIds: ["CTR-01"],
      },
      "10:00"
    )
  );

  for (const cap of capsules) {
    assert.ok(
      getCapsuleContentLength(cap) <= MAX_PROJECT_CAPSULE_CHARS,
      "Each capsule total content must be <= 1800 chars"
    );
  }

  let bus = [] as ReturnType<typeof appendEpisodicEntry>;
  for (let i = 0; i < 25; i++) {
    bus = appendEpisodicEntry(bus, {
      containerId: `CTR-${String((i % 5) + 1).padStart(2, "0")}`,
      accountName: "Citra Arsitek",
      decisionSummary: `Keputusan penting nomor ${i}: ${"X".repeat(300)}`,
      timestamp: "10:15",
    });
  }

  assert.ok(bus.length <= MAX_EPISODIC_ENTRIES);

  const cortex = {
    globalEngineeringDna: hugeString,
    projectCapsules: capsules,
    episodicBus: bus,
  };

  const account = {
    id: "acc-test",
    containerId: "CTR-05",
    name: "Nadia Sistem",
    handle: "@muse.nadia",
    role: "Principal Engineer",
    systemPrompt: "Fokus arsitektur terdistribusi",
    memoryContext: hugeString,
    inheritGlobalDna: true,
    subscribedCapsuleIds: capsules.map((c) => c.id),
  };

  const breakdown = computeMemoryBudgetBreakdown(account, cortex);
  const composed = composeEffectiveAgentMemory(account, cortex);

  assert.equal(composed, breakdown.effectiveText);
  assert.ok(
    composed.length <= MAX_EFFECTIVE_MEMORY_CHARS,
    `Expected <= ${MAX_EFFECTIVE_MEMORY_CHARS}, got ${composed.length}`
  );
  assert.ok(composed.includes("[Memori Lokal CTR-05]"));
  assert.ok(composed.includes("[Global Engineering DNA]"));
  assert.ok(composed.includes("[Kapsul Pola Proyek Aktif]"));
  assert.ok(composed.includes("[Episodic Bus"));

  // Verify disabling inheritGlobalDna omits DNA segment
  const noDnaBreakdown = computeMemoryBudgetBreakdown(
    { ...account, inheritGlobalDna: false },
    cortex
  );
  assert.equal(noDnaBreakdown.dnaChars, 0);
  assert.ok(!noDnaBreakdown.effectiveText.includes("[Global Engineering DNA]"));
});

test("appendEpisodicEntry rotates at 15 entries and caps total summary budget <= 1200 chars", () => {
  let bus = [] as ReturnType<typeof appendEpisodicEntry>;
  for (let i = 1; i <= 20; i++) {
    bus = appendEpisodicEntry(bus, {
      containerId: "CTR-01",
      accountName: "Alya",
      decisionSummary: `Ringkasan kolaborasi pendek ke-${i}`,
      timestamp: `11:${String(i).padStart(2, "0")}`,
    });
  }

  assert.equal(bus.length, MAX_EPISODIC_ENTRIES);
  assert.match(bus[0].decisionSummary, /ke-20/);

  const totalCost = bus.reduce(
    (sum, item) =>
      sum +
      item.containerId.length +
      item.accountName.length +
      item.decisionSummary.length +
      item.timestamp.length +
      10,
    0
  );
  assert.ok(totalCost <= MAX_EPISODIC_TOTAL_CHARS);
});

test("buildMuseWebBootstrapMarkdown produces structured Context Handshake Packet and capsule helpers merge cleanly", () => {
  let cap = createProjectCapsule(
    {
      name: "Mesin Graph Deterministik",
      slug: "Graph Engine V2",
      accentColor: "emerald",
      summary: "Mesin orkestrasi node deterministik.",
      architecturePatterns: "Pisahkan pure graph traversal dari layer DOM.",
      workflowRules: "Selalu jalankan tsx --test sebelum kompilasi.",
      lessonsLearned: "Hindari siklus referensi langsung antar-node.",
      sourceContainerIds: ["CTR-03"],
    },
    "12:00"
  );

  assert.equal(cap.slug, "graph-engine-v2");

  cap = mergeDistilledPatternIntoCapsule(
    cap,
    {
      summary: "Mesin orkestrasi node deterministik lintas kontainer.",
      architecturePatterns: "Tambahkan validasi topologi DAG.",
      workflowRules: "Wajibkan batas karakter pada serialisasi state.",
      lessonsLearned: "Gunakan Map terindeks untuk pencarian O(1).",
    },
    "CTR-01",
    "12:05"
  );
  assert.ok(cap.sourceContainerIds.includes("CTR-01"));
  assert.ok(cap.architecturePatterns.includes("DAG"));

  cap = promoteNoteToCapsule(
    cap,
    "Catatan Optimasi Memori",
    "Batasi antrean riwayat maksimal 15 item per bus.",
    "12:10"
  );
  assert.ok(cap.lessonsLearned.includes("Catatan Optimasi Memori"));

  const markdown = buildMuseWebBootstrapMarkdown(
    {
      id: "acc-new",
      containerId: "CTR-06",
      name: "Raka Backend",
      handle: "@muse.raka",
      role: "Backend & Systems Architect",
      systemPrompt: "Rancang endpoint cepat dan aman",
      memoryContext: "Fokus modul autentikasi kontainer.",
      inheritGlobalDna: true,
      subscribedCapsuleIds: [cap.id],
    },
    {
      globalEngineeringDna: "Utamakan fungsi murni dan keamanan server-side.",
      projectCapsules: [cap],
      episodicBus: [
        {
          id: "ep-1",
          containerId: "CTR-03",
          accountName: "Citra",
          decisionSummary: "Skema kapsul v5 disetujui.",
          timestamp: "12:08",
        },
      ],
    },
    "Bangun skema API sinkronisasi batch untuk klien agensi."
  );

  assert.match(markdown, /# Context Handshake Packet — Raka Backend \(CTR-06\)/);
  assert.match(markdown, /Global Engineering DNA/);
  assert.match(markdown, /Mesin Graph Deterministik/);
  assert.match(markdown, /Skema kapsul v5 disetujui/);
  assert.match(markdown, /Bangun skema API sinkronisasi batch/);
});

test("validateWorkspaceBackupPayload validates v5 sharedCortex schema strictly", () => {
  const baseValid = {
    accounts: [
      {
        id: "acc-1",
        name: "Alya",
        handle: "@muse.strategi",
        role: "Strategis",
        systemPrompt: "Fokus B2B",
        memoryContext: "",
        containerId: "CTR-01",
        messages: [],
      },
    ],
    bridges: [],
    operatorNotes: [],
  };

  assert.equal(
    validateWorkspaceBackupPayload({
      ...baseValid,
      sharedCortex: {
        globalEngineeringDna: "Standar pengujian ketat.",
        projectCapsules: [
          {
            id: "cap-1",
            slug: "proyek-inti",
            name: "Proyek Inti",
            accentColor: "indigo",
            summary: "Ringkasan",
            architecturePatterns: "Pola",
            workflowRules: "Aturan",
            lessonsLearned: "Pelajaran",
            updatedAt: "10:00",
            sourceContainerIds: ["CTR-01"],
          },
        ],
        episodicBus: [],
      },
    }).valid,
    true
  );

  // Reject invalid sharedCortex structure
  assert.equal(
    validateWorkspaceBackupPayload({
      ...baseValid,
      sharedCortex: {
        globalEngineeringDna: 12345,
        projectCapsules: "not-an-array",
      },
    }).valid,
    false
  );
});

test("buildDeterministicHandoffBundle generates structured AGENTS.md and valid PROJECT_STATE.json v5.1", () => {
  const cap = createProjectCapsule(
    {
      name: "Orkestrator Multi-Agen",
      slug: "multi-agent-orchestrator",
      accentColor: "cyan",
      summary: "Koordinasi antrean deterministik lintas kontainer.",
      architecturePatterns: "Gunakan AbortController dan sliding-window rate limit.",
      workflowRules: "Validasi skema JSON sebelum mutasi state.",
      lessonsLearned: "Isolasi localStorage kontainer memakai prefiks unik.",
      sourceContainerIds: ["CTR-01", "CTR-02"],
    },
    "2026-12-05T10:00:00Z"
  );

  const bundle = buildDeterministicHandoffBundle(
    {
      id: "acc-lead",
      containerId: "CTR-01",
      name: "Alya Strategis",
      handle: "@muse.alya",
      role: "Lead Systems Strategist",
      systemPrompt: "Susun kontrak antarmuka yang bersih dan teruji.",
      memoryContext: "Konteks lokal CTR-01",
      inheritGlobalDna: true,
      subscribedCapsuleIds: [cap.id],
    },
    {
      globalEngineeringDna: "Pisahkan pure logic dari komponen React.",
      projectCapsules: [cap],
      episodicBus: [
        {
          id: "ep-101",
          containerId: "CTR-02",
          accountName: "Bima",
          projectId: cap.id,
          decisionSummary: "Menambahkan rem estafet AbortController.",
          timestamp: "10:15",
        },
      ],
    },
    "Siapkan spesifikasi endpoint audit kuota sesi.",
    "2026-12-05T12:00:00.000Z"
  );

  assert.match(bundle.agentsMd, /# AGENTS\.md/);
  assert.match(bundle.agentsMd, /CTR-01/);
  assert.match(bundle.agentsMd, /Pisahkan pure logic dari komponen React/);
  assert.match(bundle.agentsMd, /Orkestrator Multi-Agen/);
  assert.match(bundle.agentsMd, /Siapkan spesifikasi endpoint audit kuota sesi/);

  const parsedState = JSON.parse(bundle.projectStateJson) as {
    schemaVersion: string;
    generatedAt: string;
    originContainer: { containerId: string; handle: string };
    activeCapsules: Array<{ slug: string }>;
    episodicCheckpoints: Array<{ id: string }>;
    activeObjective: string;
  };

  assert.equal(parsedState.schemaVersion, "5.1");
  assert.equal(parsedState.generatedAt, "2026-12-05T12:00:00.000Z");
  assert.equal(parsedState.originContainer.containerId, "CTR-01");
  assert.equal(parsedState.activeCapsules.length, 1);
  assert.equal(parsedState.activeCapsules[0].slug, "multi-agent-orchestrator");
  assert.equal(parsedState.episodicCheckpoints.length, 1);
  assert.equal(
    parsedState.activeObjective,
    "Siapkan spesifikasi endpoint audit kuota sesi."
  );
  assert.ok(bundle.combinedClipboardText.includes("## PROJECT_STATE.json"));
});

test("copyTextSafely handles rejected Clipboard.writeText without throwing unhandled errors", async () => {
  const result = await copyTextSafely("tes papan klip aman");
  assert.equal(typeof result, "boolean");
});

