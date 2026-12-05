import { isValidContainerId } from "./museBrowserLogic";
import { isValidSharedCortexState } from "./sharedCortexLogic";

export type NoteCategory = "ide" | "riset" | "agenda" | "konten" | "pribadi";

export interface NoteChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export interface OperatorNote {
  id: string;
  title: string;
  content: string;
  category: NoteCategory;
  tags: string[];
  pinned: boolean;
  checklist: NoteChecklistItem[];
  createdAt: string;
  updatedAt: string;
}

export interface NewNoteInput {
  title: string;
  content: string;
  category: NoteCategory;
  tagsRaw?: string;
}

export const NOTE_CATEGORY_LABELS: Record<NoteCategory, string> = {
  ide: "Ide Produk",
  riset: "Riset & Strategi",
  agenda: "Agenda & Rapat",
  konten: "Draf Konten",
  pribadi: "Catatan Pribadi",
};

export function isValidNoteCategory(val: unknown): val is NoteCategory {
  return (
    val === "ide" ||
    val === "riset" ||
    val === "agenda" ||
    val === "konten" ||
    val === "pribadi"
  );
}

export function parseTagsInput(raw?: string): string[] {
  if (!raw) return [];
  const parts = raw
    .split(/[,;\n]+/)
    .map((item) => item.trim().replace(/^#+/, "").toLowerCase())
    .filter(Boolean)
    .map((tag) => tag.replace(/\s+/g, "-").slice(0, 24));

  return Array.from(new Set(parts)).slice(0, 8);
}

export function validateNoteInput(input: NewNoteInput): {
  valid: boolean;
  error?: string;
} {
  const cleanTitle = input.title.trim();
  const cleanContent = input.content.trim();

  if (!cleanTitle && !cleanContent) {
    return {
      valid: false,
      error: "Judul atau isi catatan wajib diisi terlebih dahulu.",
    };
  }

  if (cleanTitle.length > 160) {
    return {
      valid: false,
      error: "Judul catatan maksimal 160 karakter.",
    };
  }

  if (cleanContent.length > 20000) {
    return {
      valid: false,
      error: "Isi catatan melebihi batas maksimal 20.000 karakter.",
    };
  }

  if (!isValidNoteCategory(input.category)) {
    return {
      valid: false,
      error: "Kategori catatan tidak valid.",
    };
  }

  return { valid: true };
}

export function createOperatorNote(
  input: NewNoteInput,
  timestamp: string
): OperatorNote {
  const cleanTitle = input.title.trim();
  const cleanContent = input.content.trim();
  const derivedTitle =
    cleanTitle || cleanContent.split("\n")[0].slice(0, 64) || "Catatan Tanpa Judul";

  return {
    id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title: derivedTitle,
    content: cleanContent,
    category: input.category,
    tags: parseTagsInput(input.tagsRaw),
    pinned: false,
    checklist: [],
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

export function filterAndSortNotes(
  notes: OperatorNote[],
  query: string,
  category: "all" | NoteCategory,
  onlyPinned = false
): OperatorNote[] {
  const q = query.trim().toLowerCase();

  const filtered = notes.filter((note) => {
    if (onlyPinned && !note.pinned) return false;
    if (category !== "all" && note.category !== category) return false;
    if (!q) return true;

    const inTitle = note.title.toLowerCase().includes(q);
    const inContent = note.content.toLowerCase().includes(q);
    const inTags = note.tags.some((t) => t.toLowerCase().includes(q.replace(/^#/, "")));
    const inChecklist = note.checklist.some((item) =>
      item.text.toLowerCase().includes(q)
    );

    return inTitle || inContent || inTags || inChecklist;
  });

  // Pinned notes always surface first while preserving relative recency order
  return [...filtered].sort((a, b) => {
    if (a.pinned !== b.pinned) {
      return a.pinned ? -1 : 1;
    }
    return 0;
  });
}

export function toggleNotePin(
  notes: OperatorNote[],
  noteId: string,
  timestamp: string
): OperatorNote[] {
  return notes.map((n) =>
    n.id === noteId ? { ...n, pinned: !n.pinned, updatedAt: timestamp } : n
  );
}

export function addNoteChecklistItem(
  notes: OperatorNote[],
  noteId: string,
  rawText: string,
  timestamp: string
): OperatorNote[] {
  const clean = rawText.trim().slice(0, 280);
  if (!clean) return notes;

  return notes.map((n) => {
    if (n.id !== noteId) return n;
    const item: NoteChecklistItem = {
      id: `chk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      text: clean,
      done: false,
    };
    return {
      ...n,
      checklist: [...n.checklist, item],
      updatedAt: timestamp,
    };
  });
}

export function toggleNoteChecklistItem(
  notes: OperatorNote[],
  noteId: string,
  itemId: string,
  timestamp: string
): OperatorNote[] {
  return notes.map((n) => {
    if (n.id !== noteId) return n;
    return {
      ...n,
      checklist: n.checklist.map((item) =>
        item.id === itemId ? { ...item, done: !item.done } : item
      ),
      updatedAt: timestamp,
    };
  });
}

export function removeNoteChecklistItem(
  notes: OperatorNote[],
  noteId: string,
  itemId: string,
  timestamp: string
): OperatorNote[] {
  return notes.map((n) => {
    if (n.id !== noteId) return n;
    return {
      ...n,
      checklist: n.checklist.filter((item) => item.id !== itemId),
      updatedAt: timestamp,
    };
  });
}

export function appendQuickTextToNote(
  notes: OperatorNote[],
  noteId: string,
  bulletText: string,
  timestamp: string
): OperatorNote[] {
  const clean = bulletText.trim();
  if (!clean) return notes;
  return notes.map((n) => {
    if (n.id !== noteId) return n;
    const nextContent = n.content.trim()
      ? `${n.content.trim()}\n\n• [${timestamp}] ${clean}`
      : `• [${timestamp}] ${clean}`;
    return {
      ...n,
      content: nextContent.slice(0, 20000),
      updatedAt: timestamp,
    };
  });
}

export function computeNoteMetrics(note: OperatorNote): {
  wordCount: number;
  charCount: number;
  completedTasks: number;
  totalTasks: number;
} {
  const trimmed = note.content.trim();
  const wordCount = trimmed ? trimmed.split(/\s+/).filter(Boolean).length : 0;
  const charCount = note.content.length;
  const totalTasks = note.checklist.length;
  const completedTasks = note.checklist.filter((c) => c.done).length;

  return { wordCount, charCount, completedTasks, totalTasks };
}

export function formatSingleNoteMarkdown(note: OperatorNote): string {
  const lines: string[] = [];
  lines.push(`# ${note.title}`);
  lines.push(
    `Kategori: ${NOTE_CATEGORY_LABELS[note.category]} · Diperbarui: ${note.updatedAt}${
      note.tags.length > 0 ? ` · Tag: ${note.tags.map((t) => `#${t}`).join(" ")}` : ""
    }`
  );
  lines.push("");
  if (note.content.trim()) {
    lines.push(note.content.trim());
    lines.push("");
  }
  if (note.checklist.length > 0) {
    lines.push("## Daftar Tindak Lanjut");
    for (const item of note.checklist) {
      lines.push(`- [${item.done ? "x" : " "}] ${item.text}`);
    }
    lines.push("");
  }
  return lines.join("\n");
}

export function exportNotesToMarkdown(notes: OperatorNote[]): string {
  if (notes.length === 0) {
    return "# Catatan & Ide Pribadi MuseHub\n\nBelum ada catatan tersimpan.\n";
  }
  return [
    "# Arsip Catatan & Ide Pribadi (Lokal — Di Luar Konteks AI)",
    "",
    ...notes.map((n) => formatSingleNoteMarkdown(n)),
  ].join("\n---\n\n");
}

export function validateWorkspaceBackupPayload(raw: unknown): {
  valid: boolean;
  error?: string;
} {
  if (!raw || typeof raw !== "object") {
    return { valid: false, error: "File cadangan harus berupa objek JSON yang valid." };
  }
  const candidate = raw as Record<string, unknown>;
  if (!Array.isArray(candidate.accounts) || !Array.isArray(candidate.bridges)) {
    return {
      valid: false,
      error: "Struktur file cadangan tidak lengkap (daftar akun atau bridge tidak ditemukan).",
    };
  }
  if (candidate.accounts.length > 50 || candidate.bridges.length > 50) {
    return {
      valid: false,
      error: "Jumlah entri cadangan melebihi batas aman (maksimal 50 item).",
    };
  }
  const seenAccountIds = new Set<string>();
  const seenContainerIds = new Set<string>();
  for (const acc of candidate.accounts) {
    if (!acc || typeof acc !== "object") {
      return { valid: false, error: "Format data akun di dalam cadangan tidak valid." };
    }
    const rec = acc as Record<string, unknown>;
    if (
      typeof rec.id !== "string" ||
      !rec.id.trim() ||
      typeof rec.name !== "string" ||
      !rec.name.trim() ||
      typeof rec.handle !== "string" ||
      typeof rec.role !== "string" ||
      typeof rec.systemPrompt !== "string" ||
      typeof rec.memoryContext !== "string" ||
      typeof rec.containerId !== "string" ||
      !isValidContainerId(rec.containerId) ||
      !Array.isArray(rec.messages)
    ) {
      return { valid: false, error: "Format data akun atau ID kontainer pada cadangan tidak valid." };
    }
    if (seenAccountIds.has(rec.id) || seenContainerIds.has(rec.containerId)) {
      return {
        valid: false,
        error: "Ditemukan duplikasi ID akun atau kontainer (CTR-XX) di dalam file cadangan.",
      };
    }
    seenAccountIds.add(rec.id);
    seenContainerIds.add(rec.containerId);
  }
  for (const br of candidate.bridges) {
    if (!br || typeof br !== "object") {
      return { valid: false, error: "Format kanal jembatan pada cadangan tidak valid." };
    }
    const rec = br as Record<string, unknown>;
    if (
      typeof rec.id !== "string" ||
      typeof rec.name !== "string" ||
      typeof rec.topic !== "string" ||
      !Array.isArray(rec.participantIds) ||
      !Array.isArray(rec.messages)
    ) {
      return { valid: false, error: "Struktur kanal jembatan pada cadangan tidak lengkap." };
    }
  }
  if (candidate.operatorNotes !== undefined) {
    if (!Array.isArray(candidate.operatorNotes) || candidate.operatorNotes.length > 200) {
      return { valid: false, error: "Format daftar catatan pada file cadangan tidak valid." };
    }
    for (const note of candidate.operatorNotes) {
      if (!note || typeof note !== "object") {
        return { valid: false, error: "Entri catatan pribadi pada cadangan tidak valid." };
      }
      const nRec = note as Record<string, unknown>;
      if (
        typeof nRec.id !== "string" ||
        typeof nRec.title !== "string" ||
        typeof nRec.content !== "string" ||
        !isValidNoteCategory(nRec.category) ||
        !Array.isArray(nRec.tags) ||
        !Array.isArray(nRec.checklist)
      ) {
        return { valid: false, error: "Struktur atribut catatan pribadi pada cadangan tidak valid." };
      }
    }
  }
  if (candidate.sharedCortex !== undefined) {
    if (!isValidSharedCortexState(candidate.sharedCortex)) {
      return {
        valid: false,
        error: "Struktur memori proyek (Shared Cortex) pada file cadangan tidak valid.",
      };
    }
  }
  return { valid: true };
}
