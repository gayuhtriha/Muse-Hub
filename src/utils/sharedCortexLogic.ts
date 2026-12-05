export type AccentColorKey =
  | "indigo"
  | "cyan"
  | "emerald"
  | "amber"
  | "rose"
  | "violet";

export interface ProjectCapsule {
  id: string;
  slug: string;
  name: string;
  accentColor: AccentColorKey;
  summary: string;
  architecturePatterns: string;
  workflowRules: string;
  lessonsLearned: string;
  updatedAt: string;
  sourceContainerIds: string[];
}

export interface EpisodicEntry {
  id: string;
  containerId: string;
  accountName: string;
  projectId?: string;
  decisionSummary: string;
  timestamp: string;
}

export interface SharedCortexState {
  globalEngineeringDna: string;
  projectCapsules: ProjectCapsule[];
  episodicBus: EpisodicEntry[];
}

export interface NewProjectCapsuleInput {
  name: string;
  slug?: string;
  accentColor?: AccentColorKey;
  summary: string;
  architecturePatterns: string;
  workflowRules: string;
  lessonsLearned: string;
  sourceContainerIds?: string[];
}

export interface DistilledPatternPayload {
  suggestedName?: string;
  summary: string;
  architecturePatterns: string;
  workflowRules: string;
  lessonsLearned: string;
}

export interface CortexAccountShape {
  id: string;
  containerId: string;
  name: string;
  handle: string;
  role: string;
  systemPrompt: string;
  memoryContext: string;
  inheritGlobalDna?: boolean;
  subscribedCapsuleIds?: string[];
  accentColor?: string;
}

export interface MemoryBudgetBreakdown {
  localChars: number;
  dnaChars: number;
  capsuleChars: number;
  episodicChars: number;
  totalChars: number;
  maxSafeChars: number;
  serverCapChars: number;
  effectiveText: string;
}

export const MAX_GLOBAL_DNA_CHARS = 1200;
export const MAX_PROJECT_CAPSULE_CHARS = 1800;
export const MAX_EPISODIC_ENTRIES = 15;
export const MAX_EPISODIC_TOTAL_CHARS = 1200;

export const BUDGET_LOCAL_MEMORY = 1600;
export const BUDGET_GLOBAL_DNA = 1200;
export const BUDGET_PROJECT_CAPSULES = 1800;
export const BUDGET_EPISODIC_BUS = 1000;
export const MAX_EFFECTIVE_MEMORY_CHARS = 5700;
export const SERVER_MAX_MEMORY_CHARS = 6000;

export interface AccentThemeClasses {
  key: AccentColorKey;
  label: string;
  ring: string;
  activeTabBorder: string;
  topAccentBar: string;
  text: string;
  softBg: string;
  swatchBg: string;
  buttonActive: string;
}

export const ACCENT_COLOR_OPTIONS: AccentThemeClasses[] = [
  {
    key: "indigo",
    label: "Indigo Elektrik",
    ring: "ring-2 ring-indigo-500/70",
    activeTabBorder: "border-b-2 border-indigo-400",
    topAccentBar: "bg-indigo-500",
    text: "text-indigo-300",
    softBg: "bg-indigo-500/15 border-indigo-400/30 text-indigo-200",
    swatchBg: "bg-indigo-500",
    buttonActive: "bg-indigo-600 hover:bg-indigo-500 text-white",
  },
  {
    key: "cyan",
    label: "Sian Arsitek",
    ring: "ring-2 ring-cyan-400/70",
    activeTabBorder: "border-b-2 border-cyan-400",
    topAccentBar: "bg-cyan-400",
    text: "text-cyan-300",
    softBg: "bg-cyan-500/15 border-cyan-400/30 text-cyan-200",
    swatchBg: "bg-cyan-400",
    buttonActive: "bg-cyan-600 hover:bg-cyan-500 text-white",
  },
  {
    key: "emerald",
    label: "Zamrud Sistem",
    ring: "ring-2 ring-emerald-400/70",
    activeTabBorder: "border-b-2 border-emerald-400",
    topAccentBar: "bg-emerald-400",
    text: "text-emerald-300",
    softBg: "bg-emerald-500/15 border-emerald-400/30 text-emerald-200",
    swatchBg: "bg-emerald-400",
    buttonActive: "bg-emerald-600 hover:bg-emerald-500 text-white",
  },
  {
    key: "amber",
    label: "Amber Operasional",
    ring: "ring-2 ring-amber-400/70",
    activeTabBorder: "border-b-2 border-amber-400",
    topAccentBar: "bg-amber-400",
    text: "text-amber-300",
    softBg: "bg-amber-500/15 border-amber-400/30 text-amber-200",
    swatchBg: "bg-amber-400",
    buttonActive: "bg-amber-600 hover:bg-amber-500 text-white",
  },
  {
    key: "rose",
    label: "Merah Koral",
    ring: "ring-2 ring-rose-400/70",
    activeTabBorder: "border-b-2 border-rose-400",
    topAccentBar: "bg-rose-400",
    text: "text-rose-300",
    softBg: "bg-rose-500/15 border-rose-400/30 text-rose-200",
    swatchBg: "bg-rose-400",
    buttonActive: "bg-rose-600 hover:bg-rose-500 text-white",
  },
  {
    key: "violet",
    label: "Violet Kognitif",
    ring: "ring-2 ring-violet-400/70",
    activeTabBorder: "border-b-2 border-violet-400",
    topAccentBar: "bg-violet-400",
    text: "text-violet-300",
    softBg: "bg-violet-500/15 border-violet-400/30 text-violet-200",
    swatchBg: "bg-violet-400",
    buttonActive: "bg-violet-600 hover:bg-violet-500 text-white",
  },
];

export function isValidAccentColor(val: unknown): val is AccentColorKey {
  return (
    val === "indigo" ||
    val === "cyan" ||
    val === "emerald" ||
    val === "amber" ||
    val === "rose" ||
    val === "violet"
  );
}

export function normalizeAccentColor(raw?: string): AccentColorKey {
  if (!raw) return "indigo";
  const lower = raw.trim().toLowerCase();
  if (isValidAccentColor(lower)) return lower;
  if (lower.includes("cyan") || lower.includes("06b6d4")) return "cyan";
  if (lower.includes("emerald") || lower.includes("10b981")) return "emerald";
  if (lower.includes("amber") || lower.includes("f59e0b")) return "amber";
  if (lower.includes("rose") || lower.includes("f43f5e")) return "rose";
  if (lower.includes("violet") || lower.includes("8b5cf6")) return "violet";
  return "indigo";
}

export function getAccentThemeClasses(accentColor?: string): AccentThemeClasses {
  const key = normalizeAccentColor(accentColor);
  return (
    ACCENT_COLOR_OPTIONS.find((opt) => opt.key === key) ?? ACCENT_COLOR_OPTIONS[0]
  );
}

export function normalizeCapsuleSlug(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return cleaned || "kapsul-proyek";
}

export function getCapsuleContentLength(
  capsule: Pick<
    ProjectCapsule,
    "summary" | "architecturePatterns" | "workflowRules" | "lessonsLearned"
  >
): number {
  return (
    capsule.summary.length +
    capsule.architecturePatterns.length +
    capsule.workflowRules.length +
    capsule.lessonsLearned.length
  );
}

export function clampCapsuleFields(input: {
  summary: string;
  architecturePatterns: string;
  workflowRules: string;
  lessonsLearned: string;
}): {
  summary: string;
  architecturePatterns: string;
  workflowRules: string;
  lessonsLearned: string;
} {
  let summary = input.summary.trim().slice(0, 380);
  let architecturePatterns = input.architecturePatterns.trim().slice(0, 520);
  let workflowRules = input.workflowRules.trim().slice(0, 450);
  let lessonsLearned = input.lessonsLearned.trim().slice(0, 450);

  const total =
    summary.length +
    architecturePatterns.length +
    workflowRules.length +
    lessonsLearned.length;

  if (total > MAX_PROJECT_CAPSULE_CHARS) {
    const ratio = MAX_PROJECT_CAPSULE_CHARS / total;
    summary = summary.slice(0, Math.floor(summary.length * ratio));
    architecturePatterns = architecturePatterns.slice(
      0,
      Math.floor(architecturePatterns.length * ratio)
    );
    workflowRules = workflowRules.slice(
      0,
      Math.floor(workflowRules.length * ratio)
    );
    lessonsLearned = lessonsLearned.slice(
      0,
      Math.floor(lessonsLearned.length * ratio)
    );
  }

  return { summary, architecturePatterns, workflowRules, lessonsLearned };
}

export function validateProjectCapsuleInput(input: NewProjectCapsuleInput): {
  valid: boolean;
  error?: string;
} {
  const name = input.name.trim();
  if (!name || name.length < 2) {
    return { valid: false, error: "Nama kapsul proyek minimal 2 karakter." };
  }
  if (name.length > 100) {
    return { valid: false, error: "Nama kapsul proyek maksimal 100 karakter." };
  }
  const hasContent =
    Boolean(input.summary.trim()) ||
    Boolean(input.architecturePatterns.trim()) ||
    Boolean(input.workflowRules.trim()) ||
    Boolean(input.lessonsLearned.trim());
  if (!hasContent) {
    return {
      valid: false,
      error: "Isi minimal ringkasan atau satu bagian pola teknis kapsul.",
    };
  }
  return { valid: true };
}

export function createProjectCapsule(
  input: NewProjectCapsuleInput,
  timestamp: string
): ProjectCapsule {
  const clamped = clampCapsuleFields(input);
  const name = input.name.trim().slice(0, 100);
  return {
    id: `cap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    slug: normalizeCapsuleSlug(input.slug || name),
    name,
    accentColor: normalizeAccentColor(input.accentColor),
    ...clamped,
    updatedAt: timestamp,
    sourceContainerIds: Array.from(new Set(input.sourceContainerIds ?? [])),
  };
}

export function mergeDistilledPatternIntoCapsule(
  capsule: ProjectCapsule,
  distilled: DistilledPatternPayload,
  sourceContainerId: string,
  timestamp: string
): ProjectCapsule {
  const combined = clampCapsuleFields({
    summary: distilled.summary.trim() || capsule.summary,
    architecturePatterns: [
      capsule.architecturePatterns.trim(),
      distilled.architecturePatterns.trim(),
    ]
      .filter(Boolean)
      .join("\n"),
    workflowRules: [
      capsule.workflowRules.trim(),
      distilled.workflowRules.trim(),
    ]
      .filter(Boolean)
      .join("\n"),
    lessonsLearned: [
      capsule.lessonsLearned.trim(),
      distilled.lessonsLearned.trim(),
    ]
      .filter(Boolean)
      .join("\n"),
  });

  const nextSources = sourceContainerId
    ? Array.from(new Set([...capsule.sourceContainerIds, sourceContainerId]))
    : capsule.sourceContainerIds;

  return {
    ...capsule,
    ...combined,
    sourceContainerIds: nextSources,
    updatedAt: timestamp,
  };
}

export function promoteNoteToCapsule(
  capsule: ProjectCapsule,
  noteTitle: string,
  noteContent: string,
  timestamp: string
): ProjectCapsule {
  const snippet = `[Promosi Catatan: ${noteTitle.trim().slice(0, 60)}] ${noteContent
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, 320)}`;
  const clamped = clampCapsuleFields({
    summary: capsule.summary,
    architecturePatterns: capsule.architecturePatterns,
    workflowRules: capsule.workflowRules,
    lessonsLearned: [capsule.lessonsLearned.trim(), snippet]
      .filter(Boolean)
      .join("\n"),
  });
  return {
    ...capsule,
    ...clamped,
    updatedAt: timestamp,
  };
}

export function clampGlobalDna(rawDna: string): string {
  return rawDna.trim().slice(0, MAX_GLOBAL_DNA_CHARS);
}

export function appendEpisodicEntry(
  existingBus: EpisodicEntry[],
  newEntry: Omit<EpisodicEntry, "id"> & { id?: string }
): EpisodicEntry[] {
  const cleanDecision = newEntry.decisionSummary
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, 240);
  if (!cleanDecision) return existingBus;

  const entry: EpisodicEntry = {
    id:
      newEntry.id ??
      `ep-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    containerId: newEntry.containerId,
    accountName: newEntry.accountName.trim().slice(0, 60),
    projectId: newEntry.projectId,
    decisionSummary: cleanDecision,
    timestamp: newEntry.timestamp,
  };

  // Newest entries first, capped at MAX_EPISODIC_ENTRIES (15)
  const combined = [entry, ...existingBus].slice(0, MAX_EPISODIC_ENTRIES);

  // Enforce total serialized summary budget <= MAX_EPISODIC_TOTAL_CHARS (1,200)
  const bounded: EpisodicEntry[] = [];
  let runningChars = 0;
  for (const item of combined) {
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
      const allowedSummaryLen = Math.max(
        40,
        MAX_EPISODIC_TOTAL_CHARS -
          (item.containerId.length +
            item.accountName.length +
            item.timestamp.length +
            10)
      );
      bounded.push({
        ...item,
        decisionSummary: item.decisionSummary.slice(0, allowedSummaryLen),
      });
      break;
    }
    bounded.push(item);
    runningChars += lineCost;
  }

  return bounded;
}

function formatSubscribedCapsulesSegment(
  capsules: ProjectCapsule[],
  maxBudget: number
): string {
  if (capsules.length === 0) return "";
  const header = "[Kapsul Pola Proyek Aktif]\n";
  const bodyBudget = Math.max(120, maxBudget - header.length);
  const perCapsuleBudget = Math.max(
    80,
    Math.floor(bodyBudget / capsules.length) - 4
  );

  const formattedBlocks = capsules.map((cap) => {
    const rawBlock = [
      `• Proyek: ${cap.name} (${cap.slug})`,
      cap.summary ? `  Ringkasan: ${cap.summary}` : "",
      cap.architecturePatterns
        ? `  Arsitektur: ${cap.architecturePatterns}`
        : "",
      cap.workflowRules ? `  Aturan Kerja: ${cap.workflowRules}` : "",
      cap.lessonsLearned ? `  Pelajaran Penting: ${cap.lessonsLearned}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    return rawBlock.slice(0, perCapsuleBudget);
  });

  return `${header}${formattedBlocks.join("\n\n")}`.slice(0, maxBudget);
}

function formatEpisodicBusSegment(
  entries: EpisodicEntry[],
  maxBudget: number
): string {
  if (entries.length === 0) return "";
  const header = "[Episodic Bus — Keputusan Lintas Akun Terbaru]\n";
  const lines: string[] = [];
  let used = header.length;

  for (const item of entries) {
    const line = `- [${item.timestamp} | ${item.containerId} ${item.accountName}] ${item.decisionSummary}`;
    if (used + line.length + 1 > maxBudget) break;
    lines.push(line);
    used += line.length + 1;
  }

  if (lines.length === 0) return "";
  return `${header}${lines.join("\n")}`.slice(0, maxBudget);
}

export function computeMemoryBudgetBreakdown(
  account: CortexAccountShape,
  cortexState: SharedCortexState
): MemoryBudgetBreakdown {
  const rawLocal = account.memoryContext.trim();
  const localBlock = rawLocal
    ? `[Memori Lokal ${account.containerId}]\n${rawLocal}`.slice(
        0,
        BUDGET_LOCAL_MEMORY
      )
    : "";

  const inheritDna = account.inheritGlobalDna !== false;
  const rawDna = cortexState.globalEngineeringDna.trim();
  const dnaBlock =
    inheritDna && rawDna
      ? `[Global Engineering DNA]\n${rawDna}`.slice(0, BUDGET_GLOBAL_DNA)
      : "";

  const subscribedIds = account.subscribedCapsuleIds ?? [];
  const subscribedCapsules = cortexState.projectCapsules.filter((c) =>
    subscribedIds.includes(c.id)
  );
  const capsuleBlock = formatSubscribedCapsulesSegment(
    subscribedCapsules,
    BUDGET_PROJECT_CAPSULES
  );

  const episodicBlock = formatEpisodicBusSegment(
    cortexState.episodicBus,
    BUDGET_EPISODIC_BUS
  );

  const sections = [localBlock, dnaBlock, capsuleBlock, episodicBlock].filter(
    Boolean
  );
  const effectiveText = sections
    .join("\n\n")
    .slice(0, MAX_EFFECTIVE_MEMORY_CHARS);

  return {
    localChars: localBlock.length,
    dnaChars: dnaBlock.length,
    capsuleChars: capsuleBlock.length,
    episodicChars: episodicBlock.length,
    totalChars: effectiveText.length,
    maxSafeChars: MAX_EFFECTIVE_MEMORY_CHARS,
    serverCapChars: SERVER_MAX_MEMORY_CHARS,
    effectiveText,
  };
}

/**
 * Deterministically composes Local Account Memory + Global Engineering DNA +
 * Subscribed Project Capsules + Cross-Account Episodic Bus.
 * Guaranteed <= 5,700 characters (strictly below server MAX_MEMORY_CHARS = 6,000).
 */
export function composeEffectiveAgentMemory(
  account: CortexAccountShape,
  cortexState: SharedCortexState
): string {
  return computeMemoryBudgetBreakdown(account, cortexState).effectiveText;
}

/**
 * Generates a structured Markdown "Context Handshake Packet" for 1-click copy or .md download
 * so a fresh account inside a live https://muse.ai/ browser tab immediately understands
 * prior project architecture, workflow rules, and cross-account decisions.
 */
export function buildMuseWebBootstrapMarkdown(
  account: CortexAccountShape,
  cortexState: SharedCortexState,
  currentObjective?: string
): string {
  const inheritDna = account.inheritGlobalDna !== false;
  const subscribedIds = account.subscribedCapsuleIds ?? [];
  const subscribedCapsules = cortexState.projectCapsules.filter((c) =>
    subscribedIds.includes(c.id)
  );

  const lines: string[] = [
    `# Context Handshake Packet — ${account.name} (${account.containerId})`,
    `> Paket sinkronisasi konteks lintas akun & proyek dari **MuseHub Shared Engineering Cortex**.`,
    "",
    "## 1. Identitas & Peran Sesi Aktif",
    `- **Kontainer**: \`${account.containerId}\` (${account.handle})`,
    `- **Peran Spesialisasi**: ${account.role}`,
  ];

  if (account.systemPrompt.trim()) {
    lines.push(`- **Fokus Kerja**: ${account.systemPrompt.trim()}`);
  }

  if (inheritDna && cortexState.globalEngineeringDna.trim()) {
    lines.push(
      "",
      "## 2. Global Engineering DNA (Standar Universal)",
      cortexState.globalEngineeringDna.trim().slice(0, MAX_GLOBAL_DNA_CHARS)
    );
  }

  if (subscribedCapsules.length > 0) {
    lines.push("", "## 3. Kapsul Pola Proyek yang Diwarisi");
    for (const cap of subscribedCapsules) {
      lines.push(`### Proyek: ${cap.name} (\`${cap.slug}\`)`);
      if (cap.summary) lines.push(`- **Ringkasan**: ${cap.summary}`);
      if (cap.architecturePatterns) {
        lines.push(`- **Pola Arsitektur**:\n${cap.architecturePatterns}`);
      }
      if (cap.workflowRules) {
        lines.push(`- **Aturan Alur Kerja**:\n${cap.workflowRules}`);
      }
      if (cap.lessonsLearned) {
        lines.push(`- **Pelajaran & Anti-Regresi**:\n${cap.lessonsLearned}`);
      }
      lines.push("");
    }
  }

  if (cortexState.episodicBus.length > 0) {
    lines.push("", "## 4. Keputusan Terbaru Lintas Akun (Episodic Bus)");
    for (const ep of cortexState.episodicBus.slice(0, 8)) {
      lines.push(
        `- \`[${ep.timestamp} · ${ep.containerId} ${ep.accountName}]\` ${ep.decisionSummary}`
      );
    }
  }

  if (account.memoryContext.trim()) {
    lines.push(
      "",
      `## 5. Catatan Memori Lokal (${account.containerId})`,
      account.memoryContext.trim()
    );
  }

  lines.push(
    "",
    "## 6. Instruksi & Sasaran Saat Ini",
    currentObjective?.trim()
      ? currentObjective.trim()
      : "Konfirmasi bahwa Anda telah memahami standar arsitektur, pola proyek, dan konteks lintas akun di atas, lalu siapkan langkah eksekusi pertama sesuai peran Anda."
  );

  return lines.join("\n");
}

export interface DeterministicProjectState {
  schemaVersion: "5.1";
  generatedAt: string;
  originContainer: {
    containerId: string;
    accountId: string;
    accountName: string;
    handle: string;
    role: string;
  };
  inheritGlobalDna: boolean;
  activeCapsules: Array<{
    id: string;
    slug: string;
    name: string;
    summary: string;
    updatedAt: string;
    sourceContainerIds: string[];
  }>;
  episodicCheckpoints: Array<{
    id: string;
    containerId: string;
    accountName: string;
    projectId?: string;
    decisionSummary: string;
    timestamp: string;
  }>;
  activeObjective: string;
}

export interface DeterministicHandoffBundle {
  agentsMd: string;
  projectStateJson: string;
  projectState: DeterministicProjectState;
  combinedClipboardText: string;
}

/**
 * Generates a deterministic AGENTS.md working constitution + valid PROJECT_STATE.json
 * bundle so any external Muse AI session or engineering workspace can inherit exact
 * architecture rules, workflow invariants, and episodic checkpoints.
 */
export function buildDeterministicHandoffBundle(
  account: CortexAccountShape,
  cortexState: SharedCortexState,
  activeObjective?: string,
  generatedAt = new Date().toISOString()
): DeterministicHandoffBundle {
  const inheritDna = account.inheritGlobalDna !== false;
  const subscribedIds = account.subscribedCapsuleIds ?? [];
  const subscribedCapsules = cortexState.projectCapsules.filter((c) =>
    subscribedIds.includes(c.id)
  );
  const resolvedObjective =
    activeObjective?.trim() ||
    "Lanjutkan eksekusi modul sesuai standar AGENTS.md dan perbarui checkpoint pada PROJECT_STATE.json.";

  const mdLines: string[] = [
    "# AGENTS.md — Konstitusi Kerja Agen Deterministik",
    "",
    "## 1. Peran & Identitas Kontainer",
    `- **Kontainer Aktif**: \`${account.containerId}\``,
    `- **Nama & Handle Agen**: ${account.name} (\`${account.handle}\`)`,
    `- **Peran Spesialisasi**: ${account.role}`,
  ];

  if (account.systemPrompt.trim()) {
    mdLines.push(`- **Mandat Persona**: ${account.systemPrompt.trim()}`);
  }

  if (inheritDna && cortexState.globalEngineeringDna.trim()) {
    mdLines.push(
      "",
      "## 2. Global Engineering DNA",
      cortexState.globalEngineeringDna.trim().slice(0, MAX_GLOBAL_DNA_CHARS)
    );
  }

  mdLines.push("", "## 3. Standar Arsitektur & Aturan Alur Kerja (Kapsul Aktif)");
  if (subscribedCapsules.length === 0) {
    mdLines.push(
      "- Belum ada kapsul pola proyek yang dilanggankan pada kontainer ini."
    );
  } else {
    for (const cap of subscribedCapsules) {
      mdLines.push(`### ${cap.name} (\`${cap.slug}\`)`);
      if (cap.summary) {
        mdLines.push(`- **Ringkasan**: ${cap.summary}`);
      }
      if (cap.architecturePatterns) {
        mdLines.push(`- **Standar Arsitektur**:\n${cap.architecturePatterns}`);
      }
      if (cap.workflowRules) {
        mdLines.push(`- **Aturan Alur Kerja**:\n${cap.workflowRules}`);
      }
      if (cap.lessonsLearned) {
        mdLines.push(`- **Pencegahan Regresi**:\n${cap.lessonsLearned}`);
      }
      mdLines.push("");
    }
  }

  mdLines.push(
    "## 4. Protokol Pelaporan Status Deterministik",
    "- Setiap selesai menyelesaikan satu tonggak kerja, ringkas keputusan arsitektur maksimal 180 karakter untuk dicatat ke **Episodic Bus**.",
    "- Pastikan seluruh perubahan logika murni dapat diuji secara terisolasi sebelum memperbarui antarmuka.",
    `- **Sasaran Aktif Saat Ini**: ${resolvedObjective}`
  );

  const agentsMd = mdLines.join("\n");

  const projectState: DeterministicProjectState = {
    schemaVersion: "5.1",
    generatedAt,
    originContainer: {
      containerId: account.containerId,
      accountId: account.id,
      accountName: account.name,
      handle: account.handle,
      role: account.role,
    },
    inheritGlobalDna: inheritDna,
    activeCapsules: subscribedCapsules.map((cap) => ({
      id: cap.id,
      slug: cap.slug,
      name: cap.name,
      summary: cap.summary,
      updatedAt: cap.updatedAt,
      sourceContainerIds: [...cap.sourceContainerIds],
    })),
    episodicCheckpoints: cortexState.episodicBus.slice(0, 10).map((ep) => ({
      id: ep.id,
      containerId: ep.containerId,
      accountName: ep.accountName,
      ...(ep.projectId ? { projectId: ep.projectId } : {}),
      decisionSummary: ep.decisionSummary,
      timestamp: ep.timestamp,
    })),
    activeObjective: resolvedObjective,
  };

  const projectStateJson = JSON.stringify(projectState, null, 2);

  const combinedClipboardText = [
    agentsMd,
    "",
    "---",
    "",
    "## PROJECT_STATE.json",
    "```json",
    projectStateJson,
    "```",
  ].join("\n");

  return {
    agentsMd,
    projectStateJson,
    projectState,
    combinedClipboardText,
  };
}

export function isValidSharedCortexState(
  raw: unknown
): raw is SharedCortexState {
  if (!raw || typeof raw !== "object") return false;
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.globalEngineeringDna !== "string" ||
    obj.globalEngineeringDna.length > 5000
  ) {
    return false;
  }
  if (
    !Array.isArray(obj.projectCapsules) ||
    obj.projectCapsules.length > 50 ||
    !Array.isArray(obj.episodicBus) ||
    obj.episodicBus.length > 50
  ) {
    return false;
  }

  const seenCapIds = new Set<string>();
  for (const cap of obj.projectCapsules) {
    if (!cap || typeof cap !== "object") return false;
    const c = cap as Record<string, unknown>;
    if (
      typeof c.id !== "string" ||
      !c.id.trim() ||
      typeof c.slug !== "string" ||
      typeof c.name !== "string" ||
      typeof c.summary !== "string" ||
      typeof c.architecturePatterns !== "string" ||
      typeof c.workflowRules !== "string" ||
      typeof c.lessonsLearned !== "string" ||
      !Array.isArray(c.sourceContainerIds)
    ) {
      return false;
    }
    if (seenCapIds.has(c.id)) return false;
    seenCapIds.add(c.id);
  }

  for (const ep of obj.episodicBus) {
    if (!ep || typeof ep !== "object") return false;
    const e = ep as Record<string, unknown>;
    if (
      typeof e.id !== "string" ||
      typeof e.containerId !== "string" ||
      typeof e.accountName !== "string" ||
      typeof e.decisionSummary !== "string" ||
      typeof e.timestamp !== "string"
    ) {
      return false;
    }
  }

  return true;
}

export async function copyTextSafely(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand('copy') fallback for cross-origin preview iframes
    }
  }

  if (typeof document !== "undefined" && document.body) {
    try {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.setAttribute("readonly", "");
      textarea.setAttribute("aria-hidden", "true");
      textarea.className =
        "sr-only fixed top-0 left-0 opacity-0 pointer-events-none";
      document.body.appendChild(textarea);
      textarea.focus({ preventScroll: true });
      textarea.select();
      const copied =
        typeof document.execCommand === "function"
          ? document.execCommand("copy")
          : false;
      document.body.removeChild(textarea);
      return copied;
    } catch {
      return false;
    }
  }

  return false;
}

