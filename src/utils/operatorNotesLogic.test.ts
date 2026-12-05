import test from "node:test";
import assert from "node:assert/strict";
import {
  addNoteChecklistItem,
  appendQuickTextToNote,
  computeNoteMetrics,
  createOperatorNote,
  exportNotesToMarkdown,
  filterAndSortNotes,
  parseTagsInput,
  removeNoteChecklistItem,
  toggleNoteChecklistItem,
  toggleNotePin,
  validateNoteInput,
  validateWorkspaceBackupPayload,
  mergeWorkspaceBackupPayload,
  previewWorkspaceBackupMerge,
} from "./operatorNotesLogic";

test("validateNoteInput rejects empty title+content and accepts valid notes", () => {
  assert.equal(
    validateNoteInput({ title: "   ", content: "  ", category: "ide" }).valid,
    false
  );
  assert.equal(
    validateNoteInput({
      title: "Eksperimen Harga Paket Agensi",
      content: "Uji coba paket tahunan dengan diskon 15%.",
      category: "ide",
    }).valid,
    true
  );
});

test("parseTagsInput normalizes hashtags, deduplicates, and caps tag count", () => {
  const tags = parseTagsInput("#Strategi, produk baru, #strategi, Q4");
  assert.deepEqual(tags, ["strategi", "produk-baru", "q4"]);
});

test("filterAndSortNotes keeps pinned notes on top and filters by category and search", () => {
  const n1 = createOperatorNote(
    {
      title: "Catatan Biasa",
      content: "Evaluasi mingguan operasional",
      category: "agenda",
      tagsRaw: "tim",
    },
    "09:00"
  );
  const n2 = createOperatorNote(
    {
      title: "Ide Utama Peluncuran",
      content: "Integrasi alur kerja kreatif",
      category: "ide",
      tagsRaw: "prioritas",
    },
    "09:05"
  );
  const notes = toggleNotePin([n1, n2], n2.id, "09:06");

  const sortedAll = filterAndSortNotes(notes, "", "all", false);
  assert.equal(sortedAll[0].id, n2.id);

  const byTag = filterAndSortNotes(notes, "#tim", "all", false);
  assert.equal(byTag.length, 1);
  assert.equal(byTag[0].id, n1.id);

  const byCategory = filterAndSortNotes(notes, "", "ide", false);
  assert.equal(byCategory.length, 1);
  assert.equal(byCategory[0].id, n2.id);
});

test("checklist operations, quick append, metrics, and markdown export work accurately", () => {
  const base = createOperatorNote(
    {
      title: "Rencana Konten",
      content: "Empat kata pembuka awal",
      category: "konten",
      tagsRaw: "editorial",
    },
    "10:00"
  );

  let list = [base];
  list = addNoteChecklistItem(list, base.id, "Siapkan outline artikel", "10:01");
  list = addNoteChecklistItem(list, base.id, "Review draf visual", "10:02");
  const firstChkId = list[0].checklist[0].id;
  list = toggleNoteChecklistItem(list, base.id, firstChkId, "10:03");

  const metrics = computeNoteMetrics(list[0]);
  assert.equal(metrics.wordCount, 4);
  assert.equal(metrics.totalTasks, 2);
  assert.equal(metrics.completedTasks, 1);

  const md = exportNotesToMarkdown(list);
  assert.match(md, /# Rencana Konten/);
  assert.match(md, /- \[x\] Siapkan outline artikel/);
  assert.match(md, /- \[ \] Review draf visual/);

  list = appendQuickTextToNote(list, base.id, "Tambahan ide cepat", "10:05");
  assert.match(list[0].content, /Tambahan ide cepat/);

  list = removeNoteChecklistItem(list, base.id, firstChkId, "10:06");
  assert.equal(list[0].checklist.length, 1);
});

test("validateWorkspaceBackupPayload validates structure, unique CTR-XX, and nested schemas strictly", () => {
  assert.equal(validateWorkspaceBackupPayload(null).valid, false);
  assert.equal(validateWorkspaceBackupPayload({ accounts: "bad" }).valid, false);

  const validAccount = {
    id: "acc-1",
    name: "Alya",
    handle: "@muse.strategi",
    role: "Strategis",
    systemPrompt: "Fokus B2B",
    memoryContext: "",
    containerId: "CTR-01",
    messages: [],
  };

  assert.equal(
    validateWorkspaceBackupPayload({
      accounts: [validAccount],
      bridges: [],
      operatorNotes: [],
    }).valid,
    true
  );

  // Reject path-traversal or malformed containerId
  assert.equal(
    validateWorkspaceBackupPayload({
      accounts: [{ ...validAccount, containerId: "CTR-../01" }],
      bridges: [],
    }).valid,
    false
  );

  // Reject duplicate containerId across two accounts
  assert.equal(
    validateWorkspaceBackupPayload({
      accounts: [
        validAccount,
        { ...validAccount, id: "acc-2", containerId: "CTR-01" },
      ],
      bridges: [],
    }).valid,
    false
  );

  // Reject malformed operatorNote category
  assert.equal(
    validateWorkspaceBackupPayload({
      accounts: [validAccount],
      bridges: [],
      operatorNotes: [
        {
          id: "n-1",
          title: "Catatan",
          content: "Isi",
          category: "invalid-cat",
          tags: [],
          checklist: [],
        },
      ],
    }).valid,
    false
  );
});

test("mergeWorkspaceBackupPayload performs non-destructive Smart Upsert and reallocates colliding CTR-XX", () => {
  const localState = {
    accounts: [
      {
        id: "acc-local-1",
        containerId: "CTR-01",
        name: "Alya Lokal",
        handle: "@muse.alya",
        email: "alya@muse.local",
        role: "Strategis",
        portalUrl: "https://muse.ai/",
        status: "active" as const,
        systemPrompt: "Prompt lokal",
        memoryContext: "Memori lokal utuh",
        quickPrompts: [],
        lastActiveAt: "10:00",
        messages: [],
      },
    ],
    bridges: [],
    operatorNotes: [
      {
        id: "note-local-1",
        title: "Catatan Pribadi Lokal",
        content: "Jangan ditimpa",
        category: "pribadi" as const,
        tags: ["aman"],
        pinned: true,
        checklist: [],
        createdAt: "09:00",
        updatedAt: "09:00",
      },
    ],
    sharedCortex: {
      globalEngineeringDna: "DNA Lokal Dipertahankan",
      projectCapsules: [
        {
          id: "cap-shared",
          slug: "graph-core",
          name: "Graph Core v1",
          accentColor: "indigo" as const,
          summary: "Ringkasan lama",
          architecturePatterns: "Pola v1",
          workflowRules: "Aturan v1",
          lessonsLearned: "Pelajaran v1",
          updatedAt: "2026-12-01T08:00:00Z",
          sourceContainerIds: ["CTR-01"],
        },
        {
          id: "cap-local-newer",
          slug: "local-only-cap",
          name: "Kapsul Lokal Terbaru",
          accentColor: "emerald" as const,
          summary: "Versi lokal lebih baru",
          architecturePatterns: "Pola lokal",
          workflowRules: "Aturan lokal",
          lessonsLearned: "Pelajaran lokal",
          updatedAt: "2026-12-05T12:00:00Z",
          sourceContainerIds: ["CTR-01"],
        },
      ],
      episodicBus: [
        {
          id: "ep-local-1",
          containerId: "CTR-01",
          accountName: "Alya Lokal",
          decisionSummary: "Keputusan lokal awal",
          timestamp: "09:30",
        },
      ],
    },
  };

  const incomingPayload = {
    accounts: [
      // Existing handle -> skipped without overwriting local account
      {
        id: "acc-local-1",
        containerId: "CTR-02",
        name: "Alya Versi Lama",
        handle: "@muse.alya",
        role: "Strategis",
        systemPrompt: "Jangan timpa",
        memoryContext: "",
        messages: [],
      },
      // Brand new account with colliding CTR-01 -> must reallocate to CTR-02
      {
        id: "acc-imported-new",
        containerId: "CTR-01",
        name: "Damar Keamanan",
        handle: "@muse.damar",
        role: "Security Engineer",
        systemPrompt: "Audit kontainer",
        memoryContext: "Konteks Damar",
        messages: [],
      },
    ],
    bridges: [],
    operatorNotes: [
      // Duplicate ID -> ignored
      {
        id: "note-local-1",
        title: "Coba Timpa",
        content: "Harus diabaikan",
        category: "pribadi",
        tags: [],
        pinned: false,
        checklist: [],
        createdAt: "08:00",
        updatedAt: "08:00",
      },
      // New Note -> appended
      {
        id: "note-imported-2",
        title: "Ide Ekspansi Klien",
        content: "Catatan tambahan dari berkas cadangan",
        category: "ide",
        tags: ["ekspansi"],
        pinned: false,
        checklist: [],
        createdAt: "11:00",
        updatedAt: "11:00",
      },
    ],
    sharedCortex: {
      globalEngineeringDna: "DNA Cadangan",
      projectCapsules: [
        // Newer updatedAt -> updates cap-shared
        {
          id: "cap-shared",
          slug: "graph-core",
          name: "Graph Core v2",
          accentColor: "cyan",
          summary: "Ringkasan diperbarui",
          architecturePatterns: "Pola v2 deterministik",
          workflowRules: "Aturan v2",
          lessonsLearned: "Pelajaran v2",
          updatedAt: "2026-12-05T10:00:00Z",
          sourceContainerIds: ["CTR-04"],
        },
        // Older updatedAt -> keeps local cap-local-newer
        {
          id: "cap-local-newer",
          slug: "local-only-cap",
          name: "Kapsul Versi Lama",
          accentColor: "amber",
          summary: "Versi lama jangan dipakai",
          architecturePatterns: "Lama",
          workflowRules: "Lama",
          lessonsLearned: "Lama",
          updatedAt: "2026-11-01T08:00:00Z",
          sourceContainerIds: ["CTR-02"],
        },
        // Brand new capsule -> added
        {
          id: "cap-brand-new",
          slug: "pipeline-automation",
          name: "Pipeline Automation",
          accentColor: "violet",
          summary: "Kapsul baru dari impor",
          architecturePatterns: "Queue worker",
          workflowRules: "Idempotent retry",
          lessonsLearned: "Hindari antrean tanpa batas",
          updatedAt: "2026-12-05T11:00:00Z",
          sourceContainerIds: ["CTR-03"],
        },
      ],
      episodicBus: [
        {
          id: "ep-local-1",
          containerId: "CTR-01",
          accountName: "Alya Lokal",
          decisionSummary: "Duplikat harus di-dedup",
          timestamp: "09:30",
        },
        {
          id: "ep-imported-2",
          containerId: "CTR-04",
          accountName: "Damar",
          decisionSummary: "Checkpoint keamanan kontainer disetujui",
          timestamp: "11:05",
        },
      ],
    },
  };

  const preview = previewWorkspaceBackupMerge(localState, incomingPayload);
  assert.equal(preview.valid, true);
  assert.equal(preview.summary?.addedAccounts, 1);
  assert.equal(preview.summary?.skippedExistingAccounts, 1);
  assert.equal(preview.summary?.reallocatedContainers.length, 1);
  assert.equal(preview.summary?.reallocatedContainers[0].toContainerId, "CTR-02");
  assert.equal(preview.summary?.addedCapsules, 1);
  assert.equal(preview.summary?.updatedCapsules, 1);
  assert.equal(preview.summary?.keptNewerLocalCapsules, 1);
  assert.equal(preview.summary?.addedNotes, 1);
  assert.equal(preview.summary?.addedEpisodicEntries, 1);

  const result = mergeWorkspaceBackupPayload(localState, incomingPayload);
  assert.equal(result.valid, true);
  const merged = result.merged!;

  // Local account untouched, new account allocated CTR-02
  assert.equal(merged.accounts.length, 2);
  assert.equal(merged.accounts[0].name, "Alya Lokal");
  assert.equal(merged.accounts[0].memoryContext, "Memori lokal utuh");
  assert.equal(merged.accounts[1].name, "Damar Keamanan");
  assert.equal(merged.accounts[1].containerId, "CTR-02");

  // Local note untouched, imported note appended
  assert.equal(merged.operatorNotes.length, 2);
  assert.equal(merged.operatorNotes[0].content, "Jangan ditimpa");
  assert.equal(merged.operatorNotes[1].title, "Ide Ekspansi Klien");

  // Capsules smart-upserted by updatedAt
  assert.equal(merged.sharedCortex.projectCapsules.length, 3);
  const updatedShared = merged.sharedCortex.projectCapsules.find(
    (c) => c.id === "cap-shared"
  )!;
  assert.equal(updatedShared.name, "Graph Core v2");
  assert.ok(updatedShared.sourceContainerIds.includes("CTR-01"));
  assert.ok(updatedShared.sourceContainerIds.includes("CTR-04"));

  const keptLocal = merged.sharedCortex.projectCapsules.find(
    (c) => c.id === "cap-local-newer"
  )!;
  assert.equal(keptLocal.name, "Kapsul Lokal Terbaru");
});
