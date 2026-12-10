export type AccountStatus = "active" | "paused";

export type AccountFilter = "all" | "active" | "bridged" | "paused";

export type WorkspaceLayoutMode = 1 | 2 | 4;

export interface SessionMessage {
  id: string;
  senderRole: "user" | "assistant" | "bridge";
  senderLabel: string;
  sourceAccountHandle?: string;
  content: string;
  timestamp: string;
}

export interface MuseAccount {
  id: string;
  containerId: string;
  name: string;
  handle: string;
  email: string;
  role: string;
  portalUrl: string;
  avatarUrl?: string;
  accentColor?: string;
  inheritGlobalDna?: boolean;
  subscribedCapsuleIds?: string[];
  status: AccountStatus;
  cooldownUntilMs?: number;
  cooldownReason?: string;
  systemPrompt: string;
  memoryContext: string;
  quickPrompts: string[];
  messages: SessionMessage[];
  lastActiveAt: string;
}

export interface BridgeMessage {
  id: string;
  senderType: "operator" | "muse_account";
  accountId?: string;
  senderName: string;
  senderHandle: string;
  targetAccountHandle?: string;
  content: string;
  timestamp: string;
}

export interface BridgeChannel {
  id: string;
  name: string;
  topic: string;
  participantIds: string[];
  autoSyncMemory: boolean;
  messages: BridgeMessage[];
  updatedAt: string;
}

export interface NewAccountInput {
  name: string;
  handle: string;
  email: string;
  role: string;
  portalUrl?: string;
  accentColor?: string;
  inheritGlobalDna?: boolean;
  subscribedCapsuleIds?: string[];
  systemPrompt: string;
  memoryContext?: string;
}

export interface NewBridgeInput {
  name: string;
  topic: string;
  participantIds: string[];
  autoSyncMemory?: boolean;
}

export interface ValidationResult {
  valid: boolean;
  errors: Record<string, string>;
}

export function formatTimeShort(isoOrLabel: string): string {
  if (/^\d{2}:\d{2}$/.test(isoOrLabel)) {
    return isoOrLabel;
  }
  const parsed = new Date(isoOrLabel);
  if (Number.isNaN(parsed.getTime())) {
    return "Baru saja";
  }
  const hh = String(parsed.getHours()).padStart(2, "0");
  const mm = String(parsed.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

export function generateContainerId(sequenceNumber: number): string {
  const safeNum = Math.max(1, Math.floor(sequenceNumber));
  return `CTR-${String(safeNum).padStart(2, "0")}`;
}

export function getNextAvailableContainerId(
  existingAccounts: Pick<MuseAccount, "containerId">[]
): string {
  let maxNum = 0;
  const used = new Set<string>();
  for (const acc of existingAccounts) {
    used.add(acc.containerId);
    const match = /^CTR-(\d+)$/.exec(acc.containerId);
    if (match) {
      const parsed = Number.parseInt(match[1], 10);
      if (!Number.isNaN(parsed) && parsed > maxNum) {
        maxNum = parsed;
      }
    }
  }
  let candidateNum = maxNum + 1;
  while (used.has(generateContainerId(candidateNum))) {
    candidateNum += 1;
  }
  return generateContainerId(candidateNum);
}

export function isSafeAvatarUrl(rawUrl?: string): boolean {
  if (!rawUrl || typeof rawUrl !== "string") return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 512) return false;
  if (
    trimmed.startsWith("/src/assets/") &&
    !trimmed.includes("..") &&
    !trimmed.includes("\\")
  ) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

export function appendBoundedMemoryNote(
  currentMemory: string,
  newNoteLine: string,
  maxChars = 2400
): string {
  const combined = currentMemory.trim()
    ? `${currentMemory.trim()}\n${newNoteLine.trim()}`
    : newNoteLine.trim();
  if (combined.length <= maxChars) {
    return combined;
  }
  const lines = combined.split("\n");
  while (lines.length > 1 && lines.join("\n").length > maxChars) {
    lines.shift();
  }
  return lines.join("\n").slice(-maxChars);
}

export function normalizeHandle(raw: string): string {
  const trimmed = raw.trim().toLowerCase().replace(/\s+/g, ".");
  if (!trimmed) return "";
  return trimmed.startsWith("@") ? trimmed : `@${trimmed}`;
}

export function validateAccountInput(
  input: NewAccountInput,
  existingAccounts: MuseAccount[],
  editingAccountId?: string
): ValidationResult {
  const errors: Record<string, string> = {};

  const name = input.name.trim();
  const normalizedHandle = normalizeHandle(input.handle);
  const email = input.email.trim();
  const role = input.role.trim();
  const systemPrompt = input.systemPrompt.trim();

  if (!name) {
    errors.name = "Nama akun Muse wajib diisi.";
  } else if (name.length < 2) {
    errors.name = "Nama akun minimal 2 karakter.";
  }

  if (!normalizedHandle || normalizedHandle === "@") {
    errors.handle = "Handle akun wajib diisi (contoh: @muse.riset).";
  } else {
    const duplicate = existingAccounts.some(
      (acc) =>
        acc.id !== editingAccountId &&
        acc.handle.toLowerCase() === normalizedHandle.toLowerCase()
    );
    if (duplicate) {
      errors.handle = "Handle akun sudah digunakan oleh kontainer lain.";
    }
  }

  if (!email) {
    errors.email = "Email profil sesi wajib diisi.";
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.email = "Format email tidak valid.";
  }

  if (!role) {
    errors.role = "Peran spesialisasi akun wajib diisi.";
  }

  if (!systemPrompt) {
    errors.systemPrompt = "Instruksi persona akun wajib diisi.";
  }

  if (input.portalUrl && input.portalUrl.trim()) {
    try {
      const parsed = new URL(input.portalUrl.trim());
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        errors.portalUrl = "URL sesi harus diawali http:// atau https://.";
      }
    } catch {
      errors.portalUrl = "Format URL portal tidak valid.";
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export function validateBridgeInput(input: NewBridgeInput): ValidationResult {
  const errors: Record<string, string> = {};

  if (!input.name.trim()) {
    errors.name = "Nama kanal Muse Chat wajib diisi.";
  }

  if (!input.topic.trim()) {
    errors.topic = "Topik atau tujuan kolaborasi wajib diisi.";
  }

  const uniqueIds = Array.from(new Set(input.participantIds.filter(Boolean)));
  if (uniqueIds.length < 2) {
    errors.participantIds = "Pilih minimal 2 akun Muse AI untuk dihubungkan.";
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export function isAccountInAnyBridge(
  accountId: string,
  bridges: BridgeChannel[]
): boolean {
  return bridges.some((b) => b.participantIds.includes(accountId));
}

export function filterAccounts(
  accounts: MuseAccount[],
  bridges: BridgeChannel[],
  query: string,
  filter: AccountFilter
): MuseAccount[] {
  const normalizedQuery = query.trim().toLowerCase();

  return accounts.filter((acc) => {
    if (filter === "active" && acc.status !== "active") return false;
    if (filter === "paused" && acc.status !== "paused") return false;
    if (filter === "bridged" && !isAccountInAnyBridge(acc.id, bridges)) {
      return false;
    }

    if (!normalizedQuery) return true;

    return (
      acc.name.toLowerCase().includes(normalizedQuery) ||
      acc.handle.toLowerCase().includes(normalizedQuery) ||
      acc.email.toLowerCase().includes(normalizedQuery) ||
      acc.role.toLowerCase().includes(normalizedQuery) ||
      acc.containerId.toLowerCase().includes(normalizedQuery)
    );
  });
}

export function appendAccountMessage(
  accounts: MuseAccount[],
  accountId: string,
  message: SessionMessage
): MuseAccount[] {
  return accounts.map((acc) => {
    if (acc.id !== accountId) return acc;
    return {
      ...acc,
      messages: [...acc.messages, message],
      lastActiveAt: message.timestamp,
    };
  });
}

export function forwardMessageBetweenAccounts(
  accounts: MuseAccount[],
  fromAccountId: string,
  toAccountId: string,
  messageId: string,
  note: string,
  timestamp: string
): { accounts: MuseAccount[]; transferredMessage: SessionMessage | null } {
  if (fromAccountId === toAccountId) {
    return { accounts, transferredMessage: null };
  }

  const fromAcc = accounts.find((a) => a.id === fromAccountId);
  const toAcc = accounts.find((a) => a.id === toAccountId);
  if (!fromAcc || !toAcc) {
    return { accounts, transferredMessage: null };
  }

  const targetMsg = fromAcc.messages.find((m) => m.id === messageId);
  if (!targetMsg) {
    return { accounts, transferredMessage: null };
  }

  const cleanNote = note.trim();
  const formattedContent = cleanNote
    ? `[Kiriman Muse Bridge dari ${fromAcc.name} (${fromAcc.handle})]\nCatatan Pengantar: ${cleanNote}\n\nIsi Pesan:\n${targetMsg.content}`
    : `[Kiriman Muse Bridge dari ${fromAcc.name} (${fromAcc.handle})]\n\n${targetMsg.content}`;

  const handoffMessage: SessionMessage = {
    id: `msg-bridge-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    senderRole: "bridge",
    senderLabel: `Transfer dari ${fromAcc.name}`,
    sourceAccountHandle: fromAcc.handle,
    content: formattedContent,
    timestamp,
  };

  const updated = accounts.map((acc) => {
    if (acc.id !== toAccountId) return acc;
    const syncLine = `• Sinkronisasi dari ${fromAcc.handle}: ${targetMsg.content.slice(0, 140)}`;
    return {
      ...acc,
      messages: [...acc.messages, handoffMessage],
      memoryContext: appendBoundedMemoryNote(acc.memoryContext, syncLine),
      lastActiveAt: timestamp,
    };
  });

  return { accounts: updated, transferredMessage: handoffMessage };
}

export function getNextRelayAccounts(
  bridge: BridgeChannel,
  accounts: MuseAccount[],
  maxSteps?: number
): MuseAccount[] {
  const activeParticipants = bridge.participantIds
    .map((id) => accounts.find((a) => a.id === id))
    .filter((a): a is MuseAccount => Boolean(a && a.status === "active"));

  if (typeof maxSteps === "number" && maxSteps > 0) {
    return activeParticipants.slice(0, maxSteps);
  }
  return activeParticipants;
}

export function computeWorkspaceSummary(
  accounts: MuseAccount[],
  bridges: BridgeChannel[]
): {
  totalAccounts: number;
  activeAccounts: number;
  bridgedAccounts: number;
  totalBridges: number;
  totalMessages: number;
} {
  const activeAccounts = accounts.filter((a) => a.status === "active").length;
  const bridgedAccounts = accounts.filter((a) =>
    isAccountInAnyBridge(a.id, bridges)
  ).length;
  const sessionMsgCount = accounts.reduce(
    (sum, acc) => sum + acc.messages.length,
    0
  );
  const bridgeMsgCount = bridges.reduce(
    (sum, br) => sum + br.messages.length,
    0
  );

  return {
    totalAccounts: accounts.length,
    activeAccounts,
    bridgedAccounts,
    totalBridges: bridges.length,
    totalMessages: sessionMsgCount + bridgeMsgCount,
  };
}
