import type { MuseAccount } from "./museWorkspaceLogic";
import type { SharedCortexState } from "./sharedCortexLogic";
import {
  appendEpisodicEntry,
  buildDeterministicHandoffBundle,
  buildMuseWebBootstrapMarkdown,
} from "./sharedCortexLogic";

export type PromptCategory = "bootstrap" | "audit" | "failover" | "custom";

export interface PromptTemplate {
  id: string;
  title: string;
  category: PromptCategory;
  description: string;
  content: string;
  updatedAt: string;
}

export interface NewPromptTemplateInput {
  title: string;
  category: PromptCategory;
  description?: string;
  content: string;
}

export const PROMPT_CATEGORY_LABELS: Record<PromptCategory, string> = {
  bootstrap: "Bootstrap Proyek",
  audit: "Audit & QA",
  failover: "Oper Estafet Kuota",
  custom: "Kustom Operator",
};

export const COOLDOWN_PRESET_MINUTES: Array<{
  minutes: number;
  label: string;
}> = [
  { minutes: 60, label: "1 Jam" },
  { minutes: 180, label: "3 Jam" },
  { minutes: 360, label: "6 Jam" },
  { minutes: 720, label: "12 Jam" },
];

export const DEFAULT_PROMPT_TEMPLATES: PromptTemplate[] = [
  {
    id: "tpl-bootstrap-handshake",
    title: "Bootstrap Konteks Proyek Penuh (Handshake)",
    category: "bootstrap",
    description:
      "Menyuntikkan Global Engineering DNA, Kapsul Proyek aktif, dan Episodic Bus ke sesi chat muse.ai baru.",
    content: "{{BOOTSTRAP_PACKET}}",
    updatedAt: "Standar v5.2",
  },
  {
    id: "tpl-agents-state-bundle",
    title: "Suntikkan Paket AGENTS.md + PROJECT_STATE.json",
    category: "bootstrap",
    description:
      "Menyuntikkan spesifikasi deterministik AGENTS.md beserta snapshot JSON proyek aktif.",
    content: "{{AGENTS_STATE_BUNDLE}}",
    updatedAt: "Standar v5.2",
  },
  {
    id: "tpl-architecture-audit",
    title: "Audit Arsitektur, Keamanan & Anti-Regresi",
    category: "audit",
    description:
      "Meminta akun Muse memeriksa celah regresi, batas tipe TypeScript, dan efisiensi eksekusi single-batch.",
    content: [
      "Bertindaklah sebagai Principal Architect pada kontainer {{CONTAINER_ID}} ({{ACCOUNT_NAME}} · {{ACCOUNT_HANDLE}}).",
      "Lakukan audit menyeluruh terhadap rancangan/kode saat ini dengan fokus:",
      "1. Isolasi state & keamanan input/output tanpa efek samping tersembunyi.",
      "2. Potensi regresi pada edge-case kosong, batas ukuran payload, dan kompatibilitas produksi.",
      "3. Rencana eksekusi ringkas beserta verifikasi pengujian otomatis end-to-end.",
      "",
      "Fokus spesifik saat ini: {{OBJECTIVE}}",
    ].join("\n"),
    updatedAt: "Standar v5.2",
  },
  {
    id: "tpl-extract-checkpoint",
    title: "Rangkum Checkpoint untuk Estafet ke Akun Berikutnya",
    category: "failover",
    description:
      "Meminta akun Muse merangkum status teknis padat sebelum berpindah kontainer akun.",
    content: [
      "Susun ringkasan checkpoint teknis padat (maksimal 200 kata) untuk dioper ke kontainer akun Muse berikutnya:",
      "- Keputusan arsitektur & file/komponen yang sudah selesai",
      "- Status verifikasi/pengujian terakhir",
      "- Langkah konkret berikutnya yang harus langsung dilanjutkan tanpa mengulang dari awal",
    ].join("\n"),
    updatedAt: "Standar v5.2",
  },
];

export function validatePromptTemplateInput(input: NewPromptTemplateInput): {
  valid: boolean;
  error?: string;
} {
  const title = input.title.trim();
  const content = input.content.trim();
  if (!title || title.length < 2) {
    return { valid: false, error: "Judul template prompt minimal 2 karakter." };
  }
  if (title.length > 100) {
    return {
      valid: false,
      error: "Judul template prompt maksimal 100 karakter.",
    };
  }
  if (!content) {
    return { valid: false, error: "Isi template prompt wajib diisi." };
  }
  if (content.length > 5500) {
    return {
      valid: false,
      error: "Isi template prompt maksimal 5.500 karakter.",
    };
  }
  return { valid: true };
}

export function createPromptTemplate(
  input: NewPromptTemplateInput,
  timestamp: string
): PromptTemplate {
  return {
    id: `tpl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: input.title.trim().slice(0, 100),
    category: input.category,
    description: (input.description ?? "").trim().slice(0, 220),
    content: input.content.trim().slice(0, 5500),
    updatedAt: timestamp,
  };
}

export function renderPromptTemplate(
  template: PromptTemplate,
  account: MuseAccount | null,
  sharedCortex: SharedCortexState,
  objective = ""
): string {
  const cleanObjective =
    objective.trim() || "Lanjutkan prioritas utama proyek saat ini.";

  if (!account) {
    return template.content
      .replace(/\{\{OBJECTIVE\}\}/g, cleanObjective)
      .replace(/\{\{ACCOUNT_NAME\}\}/g, "Akun Muse")
      .replace(/\{\{ACCOUNT_HANDLE\}\}/g, "@muse")
      .replace(/\{\{CONTAINER_ID\}\}/g, "CTR-01");
  }

  const bootstrapPacket = buildMuseWebBootstrapMarkdown(
    account,
    sharedCortex,
    objective.trim() || undefined
  );
  const agentsBundle = buildDeterministicHandoffBundle(
    account,
    sharedCortex,
    objective.trim() || undefined
  ).combinedClipboardText;

  return template.content
    .replace(/\{\{BOOTSTRAP_PACKET\}\}/g, bootstrapPacket)
    .replace(/\{\{AGENTS_STATE_BUNDLE\}\}/g, agentsBundle)
    .replace(/\{\{ACCOUNT_NAME\}\}/g, account.name)
    .replace(/\{\{ACCOUNT_HANDLE\}\}/g, account.handle)
    .replace(/\{\{CONTAINER_ID\}\}/g, account.containerId)
    .replace(/\{\{OBJECTIVE\}\}/g, cleanObjective);
}

export function isAccountInCooldown(
  account: Pick<MuseAccount, "cooldownUntilMs">,
  nowMs = Date.now()
): boolean {
  return (
    typeof account.cooldownUntilMs === "number" &&
    account.cooldownUntilMs > nowMs
  );
}

export function formatCooldownRemaining(
  cooldownUntilMs?: number,
  nowMs = Date.now()
): string | null {
  if (typeof cooldownUntilMs !== "number" || cooldownUntilMs <= nowMs) {
    return null;
  }
  const totalMinutes = Math.max(1, Math.ceil((cooldownUntilMs - nowMs) / 60_000));
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours > 0 && mins > 0) return `${hours}j ${mins}m`;
  if (hours > 0) return `${hours}j`;
  return `${mins}m`;
}

export function clearExpiredCooldowns(
  accounts: MuseAccount[],
  nowMs = Date.now()
): { accounts: MuseAccount[]; changed: boolean } {
  let changed = false;
  const next = accounts.map((acc) => {
    if (
      typeof acc.cooldownUntilMs === "number" &&
      acc.cooldownUntilMs <= nowMs
    ) {
      changed = true;
      return {
        ...acc,
        status: "active" as const,
        cooldownUntilMs: undefined,
        cooldownReason: undefined,
      };
    }
    return acc;
  });
  return { accounts: changed ? next : accounts, changed };
}

export interface QuotaFailoverOutcome {
  ok: boolean;
  error?: string;
  updatedAccounts: MuseAccount[];
  updatedCortex: SharedCortexState;
  nextAccount: MuseAccount | null;
  handoffPacket: string;
}

export function planQuotaFailover(opts: {
  accounts: MuseAccount[];
  fromAccountId: string;
  sharedCortex: SharedCortexState;
  cooldownMinutes: number;
  checkpointNote?: string;
  nowMs?: number;
  timestampLabel: string;
}): QuotaFailoverOutcome {
  const nowMs = opts.nowMs ?? Date.now();
  const safeMinutes = Math.max(5, Math.min(2880, Math.round(opts.cooldownMinutes)));
  const fromAcc = opts.accounts.find((a) => a.id === opts.fromAccountId);

  if (!fromAcc) {
    return {
      ok: false,
      error: "Akun asal tidak ditemukan.",
      updatedAccounts: opts.accounts,
      updatedCortex: opts.sharedCortex,
      nextAccount: null,
      handoffPacket: "",
    };
  }

  // Prefer active non-cooldown accounts first, then paused non-cooldown accounts
  const candidates = opts.accounts.filter((a) => a.id !== fromAcc.id);
  const nextAcc =
    candidates.find(
      (a) => a.status === "active" && !isAccountInCooldown(a, nowMs)
    ) ??
    candidates.find((a) => !isAccountInCooldown(a, nowMs)) ??
    null;

  const cooldownUntilMs = nowMs + safeMinutes * 60_000;
  const cleanNote = (opts.checkpointNote ?? "").trim();

  const decisionLine = nextAcc
    ? `[Failover Kuota ${fromAcc.containerId} → ${nextAcc.containerId}] ${
        cleanNote || `Estafet sesi aktif dari ${fromAcc.handle} ke ${nextAcc.handle}.`
      }`
    : `[Cooldown Kuota ${fromAcc.containerId}] ${
        cleanNote || `Akun ${fromAcc.handle} memasuki masa tunggu reset kuota.`
      }`;

  const nextEpisodicBus = appendEpisodicEntry(opts.sharedCortex.episodicBus, {
    containerId: fromAcc.containerId,
    accountName: fromAcc.name,
    projectId: opts.sharedCortex.projectCapsules[0]?.id,
    decisionSummary: decisionLine,
    timestamp: opts.timestampLabel,
  });

  const updatedCortex: SharedCortexState = {
    ...opts.sharedCortex,
    episodicBus: nextEpisodicBus,
  };

  const updatedAccounts = opts.accounts.map((acc) => {
    if (acc.id === fromAcc.id) {
      return {
        ...acc,
        status: "paused" as const,
        cooldownUntilMs,
        cooldownReason: cleanNote || "Menunggu reset limit kuota",
        lastActiveAt: opts.timestampLabel,
      };
    }
    if (nextAcc && acc.id === nextAcc.id) {
      return {
        ...acc,
        status: "active" as const,
        cooldownUntilMs: undefined,
        cooldownReason: undefined,
        lastActiveAt: opts.timestampLabel,
      };
    }
    return acc;
  });

  const resolvedNext = nextAcc
    ? updatedAccounts.find((a) => a.id === nextAcc.id) ?? nextAcc
    : null;

  const objectiveForNext = [
    `Lanjutkan estafet pekerjaan dari kontainer ${fromAcc.containerId} (${fromAcc.name} · ${fromAcc.handle}) yang sedang mengalami batas kuota.`,
    cleanNote ? `Checkpoint terakhir: ${cleanNote}` : "",
  ]
    .filter(Boolean)
    .join(" ");

  const handoffPacket = resolvedNext
    ? buildMuseWebBootstrapMarkdown(
        resolvedNext,
        updatedCortex,
        objectiveForNext
      )
    : buildMuseWebBootstrapMarkdown(fromAcc, updatedCortex, objectiveForNext);

  return {
    ok: true,
    updatedAccounts,
    updatedCortex,
    nextAccount: resolvedNext,
    handoffPacket,
  };
}
