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
