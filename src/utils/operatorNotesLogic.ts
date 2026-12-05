import { isValidContainerId } from "./museBrowserLogic";
import type { BridgeChannel, MuseAccount } from "./museWorkspaceLogic";
import {
  getNextAvailableContainerId,
  normalizeHandle,
} from "./museWorkspaceLogic";
import type {
  EpisodicEntry,
  ProjectCapsule,
  SharedCortexState,
} from "./sharedCortexLogic";
import {
  ACCENT_COLOR_OPTIONS,
  MAX_EPISODIC_ENTRIES,
  MAX_EPISODIC_TOTAL_CHARS,
  clampCapsuleFields,
  clampGlobalDna,
  isValidSharedCortexState,
  normalizeAccentColor,
  normalizeCapsuleSlug,
} from "./sharedCortexLogic";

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

export interface WorkspaceMergeSnapshot {
  accounts: MuseAccount[];
  bridges: BridgeChannel[];
  operatorNotes: OperatorNote[];
  sharedCortex: SharedCortexState;
}

export interface ReallocatedContainerRecord {
  accountName: string;
  fromContainerId: string;
  toContainerId: string;
}

export interface WorkspaceMergeSummary {
  addedAccounts: number;
  skippedExistingAccounts: number;
  reallocatedContainers: ReallocatedContainerRecord[];
  addedCapsules: number;
  updatedCapsules: number;
  keptNewerLocalCapsules: number;
  addedNotes: number;
  addedEpisodicEntries: number;
  addedBridges: number;
}

function compareBackupTimestamps(localTs: string, incomingTs: string): number {
  const cleanLocal = (localTs || "").trim();
  const cleanIncoming = (incomingTs || "").trim();
  if (!cleanLocal && cleanIncoming) return 1;
  if (cleanLocal && !cleanIncoming) return -1;
  if (cleanLocal === cleanIncoming) return 0;

  const parsedLocal = Date.parse(cleanLocal);
  const parsedIncoming = Date.parse(cleanIncoming);
  if (!Number.isNaN(parsedLocal) && !Number.isNaN(parsedIncoming)) {
    return parsedIncoming - parsedLocal;
  }

  // Fallback for "HH:MM" or "YYYY-MM-DD HH:MM" lexicographical comparison
  return cleanIncoming.localeCompare(cleanLocal);
}

function clampMergedEpisodicBus(entries: EpisodicEntry[]): EpisodicEntry[] {
  const deduped: EpisodicEntry[] = [];
  const seenIds = new Set<string>();
  for (const item of entries) {
    if (!item || !item.id || seenIds.has(item.id)) continue;
    const cleanDecision = item.decisionSummary
      .trim()
      .replace(/\s+/g, " ")
      .slice(0, 240);
    if (!cleanDecision) continue;
    seenIds.add(item.id);
    deduped.push({
      ...item,
      accountName: item.accountName.trim().slice(0, 60),
      decisionSummary: cleanDecision,
    });
    if (deduped.length >= MAX_EPISODIC_ENTRIES) break;
  }

  const bounded: EpisodicEntry[] = [];
  let runningChars = 0;
  for (const item of deduped) {
    const lineCost =
      item.containerId.length +
      item.accountName.length +
      item.decisionSummary.length +
      item.timestamp.length +
      10;
    if (bounded.length > 0 && runningChars + lineCost > MAX_EPISODIC_TOTAL_CHARS) {
      break;
    }
    if (runningChars + lineCost > MAX_EPISODIC_TOTAL_CHARS) {
      const allowedLen = Math.max(
        40,
        MAX_EPISODIC_TOTAL_CHARS -
          (item.containerId.length +
            item.accountName.length +
            item.timestamp.length +
            10)
      );
      bounded.push({
        ...item,
        decisionSummary: item.decisionSummary.slice(0, allowedLen),
      });
      break;
    }
    bounded.push(item);
    runningChars += lineCost;
  }

  return bounded;
}

/**
 * Non-destructive Smart Upsert for MuseHub Studio JSON backups:
 * - Upserts projectCapsules by id or slug (keeping whichever has newer updatedAt, never deleting local capsules).
 * - Merges episodicBus (deduplicating by id, clamped to <= 15 entries / <= 1,200 chars).
 * - Merges operatorNotes (deduplicating by id without overwriting existing local notes).
 * - Appends new accounts without overwriting existing local accounts; reallocates colliding CTR-XX via getNextAvailableContainerId().
 */
export function mergeWorkspaceBackupPayload(
  currentState: WorkspaceMergeSnapshot,
  rawPayload: unknown
): {
  valid: boolean;
  error?: string;
  merged?: WorkspaceMergeSnapshot;
  summary?: WorkspaceMergeSummary;
} {
  const check = validateWorkspaceBackupPayload(rawPayload);
  if (!check.valid) {
    return { valid: false, error: check.error };
  }

  const incoming = rawPayload as {
    accounts: MuseAccount[];
    bridges: BridgeChannel[];
    operatorNotes?: OperatorNote[];
    sharedCortex?: SharedCortexState;
  };

  const summary: WorkspaceMergeSummary = {
    addedAccounts: 0,
    skippedExistingAccounts: 0,
    reallocatedContainers: [],
    addedCapsules: 0,
    updatedCapsules: 0,
    keptNewerLocalCapsules: 0,
    addedNotes: 0,
    addedEpisodicEntries: 0,
    addedBridges: 0,
  };

  // 1. Upsert Project Capsules by id or slug
  const mergedCapsules: ProjectCapsule[] = currentState.sharedCortex.projectCapsules.map(
    (c) => ({ ...c, sourceContainerIds: [...c.sourceContainerIds] })
  );
  const capsuleIdRemap = new Map<string, string>();

  const incomingCapsules = incoming.sharedCortex?.projectCapsules ?? [];
  for (const incCap of incomingCapsules) {
    const normalizedSlug = normalizeCapsuleSlug(incCap.slug || incCap.name);
    const matchIndex = mergedCapsules.findIndex(
      (localCap) =>
        localCap.id === incCap.id ||
        normalizeCapsuleSlug(localCap.slug) === normalizedSlug
    );

    const clampedFields = clampCapsuleFields({
      summary: incCap.summary,
      architecturePatterns: incCap.architecturePatterns,
      workflowRules: incCap.workflowRules,
      lessonsLearned: incCap.lessonsLearned,
    });

    if (matchIndex >= 0) {
      const existingCap = mergedCapsules[matchIndex];
      capsuleIdRemap.set(incCap.id, existingCap.id);

      const cmp = compareBackupTimestamps(
        existingCap.updatedAt,
        incCap.updatedAt || ""
      );
      if (cmp >= 0) {
        mergedCapsules[matchIndex] = {
          ...existingCap,
          name: incCap.name.trim() || existingCap.name,
          slug: existingCap.slug,
          accentColor: normalizeAccentColor(
            incCap.accentColor || existingCap.accentColor
          ),
          ...clampedFields,
          updatedAt: incCap.updatedAt || existingCap.updatedAt,
          sourceContainerIds: Array.from(
            new Set([
              ...existingCap.sourceContainerIds,
              ...(incCap.sourceContainerIds ?? []),
            ])
          ),
        };
        summary.updatedCapsules += 1;
      } else {
        summary.keptNewerLocalCapsules += 1;
      }
    } else {
      const addedCap: ProjectCapsule = {
        id: incCap.id,
        slug: normalizedSlug,
        name: incCap.name.trim(),
        accentColor: normalizeAccentColor(incCap.accentColor),
        ...clampedFields,
        updatedAt: incCap.updatedAt || "Baru saja",
        sourceContainerIds: Array.from(
          new Set(incCap.sourceContainerIds ?? [])
        ),
      };
      mergedCapsules.push(addedCap);
      capsuleIdRemap.set(incCap.id, addedCap.id);
      summary.addedCapsules += 1;
    }
  }

  // 2. Merge Episodic Bus (deduplicate by id, bounded <= 15 entries / <= 1,200 chars)
  const localEpIds = new Set(
    currentState.sharedCortex.episodicBus.map((ep) => ep.id)
  );
  const incomingEpisodic = incoming.sharedCortex?.episodicBus ?? [];
  for (const ep of incomingEpisodic) {
    if (ep && ep.id && !localEpIds.has(ep.id)) {
      summary.addedEpisodicEntries += 1;
    }
  }
  const mergedEpisodicBus = clampMergedEpisodicBus([
    ...incomingEpisodic.map((ep) => ({
      ...ep,
      projectId: ep.projectId
        ? capsuleIdRemap.get(ep.projectId) ?? ep.projectId
        : undefined,
    })),
    ...currentState.sharedCortex.episodicBus,
  ]);

  // 3. Preserve local Global Engineering DNA unless empty
  const mergedGlobalDna = currentState.sharedCortex.globalEngineeringDna.trim()
    ? clampGlobalDna(currentState.sharedCortex.globalEngineeringDna)
    : clampGlobalDna(incoming.sharedCortex?.globalEngineeringDna ?? "");

  // 4. Merge Operator Notes (deduplicate by id, never overwrite local notes)
  const mergedNotes: OperatorNote[] = [...currentState.operatorNotes];
  const seenNoteIds = new Set(mergedNotes.map((n) => n.id));
  for (const incNote of incoming.operatorNotes ?? []) {
    if (seenNoteIds.has(incNote.id)) continue;
    seenNoteIds.add(incNote.id);
    mergedNotes.push({
      ...incNote,
      pinned: Boolean(incNote.pinned),
      createdAt: incNote.createdAt || incNote.updatedAt || "Baru saja",
      updatedAt: incNote.updatedAt || incNote.createdAt || "Baru saja",
    });
    summary.addedNotes += 1;
  }

  // 5. Merge Accounts (never overwrite existing local accounts; resolve CTR-XX collisions)
  const mergedAccounts: MuseAccount[] = [...currentState.accounts];
  const accountIdRemap = new Map<string, string>();
  for (const localAcc of currentState.accounts) {
    accountIdRemap.set(localAcc.id, localAcc.id);
  }

  for (let i = 0; i < incoming.accounts.length; i++) {
    const incAcc = incoming.accounts[i];
    const normIncHandle = normalizeHandle(incAcc.handle || incAcc.name);
    const matchingLocal = mergedAccounts.find(
      (loc) =>
        loc.id === incAcc.id ||
        normalizeHandle(loc.handle).toLowerCase() === normIncHandle.toLowerCase()
    );

    if (matchingLocal) {
      accountIdRemap.set(incAcc.id, matchingLocal.id);
      summary.skippedExistingAccounts += 1;
      continue;
    }

    let finalContainerId = incAcc.containerId;
    const containerCollision = mergedAccounts.some(
      (loc) => loc.containerId === finalContainerId
    );
    if (containerCollision || !isValidContainerId(finalContainerId)) {
      finalContainerId = getNextAvailableContainerId(mergedAccounts);
      summary.reallocatedContainers.push({
        accountName: incAcc.name,
        fromContainerId: incAcc.containerId,
        toContainerId: finalContainerId,
      });
    }

    const mappedCapsuleIds = Array.isArray(incAcc.subscribedCapsuleIds)
      ? Array.from(
          new Set(
            incAcc.subscribedCapsuleIds
              .map((cid) => capsuleIdRemap.get(cid) ?? cid)
              .filter((cid) => mergedCapsules.some((c) => c.id === cid))
          )
        )
      : mergedCapsules.map((c) => c.id);

    const hydratedNewAcc: MuseAccount = {
      ...incAcc,
      handle: normIncHandle || `@muse.${finalContainerId.toLowerCase()}`,
      email:
        typeof incAcc.email === "string" && incAcc.email.trim()
          ? incAcc.email.trim()
          : `${finalContainerId.toLowerCase()}@muse.local`,
      portalUrl:
        typeof incAcc.portalUrl === "string" && incAcc.portalUrl.trim()
          ? incAcc.portalUrl.trim()
          : "https://muse.ai/",
      containerId: finalContainerId,
      accentColor: incAcc.accentColor
        ? normalizeAccentColor(incAcc.accentColor)
        : ACCENT_COLOR_OPTIONS[
            mergedAccounts.length % ACCENT_COLOR_OPTIONS.length
          ].key,
      inheritGlobalDna: incAcc.inheritGlobalDna !== false,
      subscribedCapsuleIds: mappedCapsuleIds,
      status: incAcc.status === "paused" ? "paused" : "active",
      quickPrompts: Array.isArray(incAcc.quickPrompts)
        ? incAcc.quickPrompts
        : [],
      lastActiveAt: incAcc.lastActiveAt || "Baru saja",
    };

    mergedAccounts.push(hydratedNewAcc);
    accountIdRemap.set(incAcc.id, hydratedNewAcc.id);
    summary.addedAccounts += 1;
  }

  // 6. Merge Bridge Channels (append non-colliding bridges with >= 2 valid participants)
  const mergedBridges: BridgeChannel[] = [...currentState.bridges];
  const seenBridgeIds = new Set(mergedBridges.map((b) => b.id));
  for (const incBridge of incoming.bridges) {
    if (seenBridgeIds.has(incBridge.id)) continue;
    const remappedParticipants = Array.from(
      new Set(
        incBridge.participantIds
          .map((pid) => accountIdRemap.get(pid) ?? pid)
          .filter((pid) => mergedAccounts.some((a) => a.id === pid))
      )
    );
    if (remappedParticipants.length < 2) continue;
    seenBridgeIds.add(incBridge.id);
    mergedBridges.push({
      ...incBridge,
      participantIds: remappedParticipants,
      autoSyncMemory: Boolean(incBridge.autoSyncMemory),
      updatedAt: incBridge.updatedAt || "Baru saja",
    });
    summary.addedBridges += 1;
  }

  return {
    valid: true,
    merged: {
      accounts: mergedAccounts,
      bridges: mergedBridges,
      operatorNotes: mergedNotes,
      sharedCortex: {
        globalEngineeringDna: mergedGlobalDna,
        projectCapsules: mergedCapsules,
        episodicBus: mergedEpisodicBus,
      },
    },
    summary,
  };
}

export function previewWorkspaceBackupMerge(
  currentState: WorkspaceMergeSnapshot,
  rawPayload: unknown
): {
  valid: boolean;
  error?: string;
  summary?: WorkspaceMergeSummary;
} {
  const res = mergeWorkspaceBackupPayload(currentState, rawPayload);
  if (!res.valid) {
    return { valid: false, error: res.error };
  }
  return { valid: true, summary: res.summary };
}
