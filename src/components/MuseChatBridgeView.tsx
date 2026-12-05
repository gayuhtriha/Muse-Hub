import { useState } from "react";
import type { FormEvent } from "react";
import {
  AlertCircle,
  ArrowRight,
  ArrowRightLeft,
  CheckCircle2,
  Link2,
  Play,
  Plus,
  Send,
  Trash2,
  X,
} from "lucide-react";
import type {
  BridgeChannel,
  MuseAccount,
  NewBridgeInput,
} from "../utils/museWorkspaceLogic";
import { validateBridgeInput } from "../utils/museWorkspaceLogic";
import { AccountAvatar } from "./AccountAvatar";

interface MuseChatBridgeViewProps {
  accounts: MuseAccount[];
  bridges: BridgeChannel[];
  selectedBridgeId: string;
  activeRelayStepLabel: string | null;
  bridgeError: string | null;
  onSelectBridge: (bridgeId: string) => void;
  onCreateBridge: (input: NewBridgeInput) => void;
  onDeleteBridge: (bridgeId: string) => void;
  onToggleBridgeSync: (bridgeId: string) => void;
  onSendBridgeOperatorPrompt: (
    bridgeId: string,
    prompt: string,
    mode: "relay_all" | "single_target",
    targetAccountId?: string
  ) => Promise<void>;
  onTriggerSingleAccountTurn: (
    bridgeId: string,
    accountId: string
  ) => Promise<void>;
  onTriggerFullRelay: (bridgeId: string) => Promise<void>;
  onDismissBridgeError: () => void;
}

export function MuseChatBridgeView({
  accounts,
  bridges,
  selectedBridgeId,
  activeRelayStepLabel,
  bridgeError,
  onSelectBridge,
  onCreateBridge,
  onDeleteBridge,
  onToggleBridgeSync,
  onSendBridgeOperatorPrompt,
  onTriggerSingleAccountTurn,
  onTriggerFullRelay,
  onDismissBridgeError,
}: MuseChatBridgeViewProps) {
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [composerText, setComposerText] = useState("");
  const [dispatchMode, setDispatchMode] = useState<"relay_all" | "single_target">(
    "relay_all"
  );
  const [selectedTargetAccountId, setSelectedTargetAccountId] =
    useState<string>("");

  const activeBridge =
    bridges.find((b) => b.id === selectedBridgeId) ?? bridges[0] ?? null;

  const participantAccounts = activeBridge
    ? activeBridge.participantIds
        .map((id) => accounts.find((a) => a.id === id))
        .filter((a): a is MuseAccount => Boolean(a))
    : [];

  const effectiveTargetId =
    selectedTargetAccountId &&
    participantAccounts.some((p) => p.id === selectedTargetAccountId)
      ? selectedTargetAccountId
      : participantAccounts[0]?.id ?? "";

  const isBusy = Boolean(activeRelayStepLabel);

  const handleComposerSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeBridge || !composerText.trim() || isBusy) return;
    const text = composerText.trim();
    setComposerText("");
    await onSendBridgeOperatorPrompt(
      activeBridge.id,
      text,
      dispatchMode,
      dispatchMode === "single_target" ? effectiveTargetId : undefined
    );
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Left Rail: Bridge Channels List */}
      <section
        aria-label="Daftar kanal Muse Chat Bridge"
        className="lg:col-span-4 bg-white border border-slate-200 rounded-xl overflow-hidden"
      >
        <div className="px-4 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold tracking-normal text-slate-900">
              Kanal Muse Chat
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Jembatan komunikasi langsung antar akun
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            disabled={accounts.length < 2}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-40"
          >
            <Plus className="w-3.5 h-3.5" />
            Kanal Baru
          </button>
        </div>

        {bridges.length === 0 ? (
          <div className="p-6 text-center space-y-3">
            <p className="text-xs text-slate-600 leading-relaxed">
              Belum ada jembatan Muse Chat. Hubungkan minimal 2 akun Muse AI agar keduanya dapat saling bertukar konteks dan berdiskusi otomatis.
            </p>
            <button
              type="button"
              onClick={() => setShowCreateModal(true)}
              disabled={accounts.length < 2}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-40"
            >
              <Link2 className="w-3.5 h-3.5" />
              Hubungkan 2 Akun Sekarang
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {bridges.map((channel) => {
              const isSelected = activeBridge?.id === channel.id;
              const linkedHandles = channel.participantIds
                .map((id) => accounts.find((a) => a.id === id)?.handle)
                .filter(Boolean)
                .join(" ↔ ");

              return (
                <button
                  key={channel.id}
                  type="button"
                  onClick={() => onSelectBridge(channel.id)}
                  className={`w-full text-left px-4 py-3.5 transition-colors ${
                    isSelected
                      ? "bg-blue-50/70"
                      : "hover:bg-slate-50 bg-white"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-sm font-semibold truncate ${
                        isSelected ? "text-blue-950" : "text-slate-900"
                      }`}
                    >
                      {channel.name}
                    </span>
                    <span className="text-xs font-mono tabular-nums text-slate-400 shrink-0">
                      {channel.updatedAt}
                    </span>
                  </div>

                  <div className="mt-1 text-xs font-mono text-slate-600 truncate">
                    {linkedHandles || "Akun belum lengkap"}
                  </div>

                  <div className="mt-1.5 flex items-center gap-1.5 text-xs text-slate-500">
                    <span className="font-mono tabular-nums">
                      {channel.messages.length} pesan
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {channel.autoSyncMemory
                        ? "Sinkron memori aktif"
                        : "Tanpa sinkron memori"}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Main Column: Active Muse Chat Bridge Room */}
      <section
        aria-label="Ruang diskusi Muse Chat Bridge"
        className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col min-h-[600px]"
      >
        {!activeBridge ? (
          <div className="flex-1 flex flex-col items-center justify-center p-10 text-center">
            <h3 className="text-base font-semibold text-slate-900">
              Pilih atau Buat Kanal Muse Chat Bridge
            </h3>
            <p className="mt-1.5 text-sm text-slate-500 max-w-md">
              Dengan Muse Chat Bridge, keluaran dari satu akun Muse AI dapat langsung mengalir dan ditanggapi oleh akun Muse lainnya dalam satu layar.
            </p>
          </div>
        ) : (
          <>
            {/* Bridge Room Header & Connected Topology */}
            <div className="p-4 border-b border-slate-200 bg-slate-50/70 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-base font-semibold text-slate-900">
                    {activeBridge.name}
                  </h2>
                  <p className="text-xs text-slate-600 mt-0.5 leading-relaxed max-w-2xl">
                    {activeBridge.topic}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={isBusy || participantAccounts.length < 2}
                    onClick={() => onTriggerFullRelay(activeBridge.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-40"
                  >
                    <Play className="w-3.5 h-3.5" />
                    Relay Diskusi Otomatis
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteBridge(activeBridge.id)}
                    aria-label={`Hapus kanal ${activeBridge.name}`}
                    className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Connected Accounts Visual Topology Bar */}
              <div className="pt-2 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  {participantAccounts.map((acc, idx) => (
                    <div key={acc.id} className="flex items-center gap-2">
                      <div className="flex items-center gap-2 px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg">
                        <AccountAvatar
                          name={acc.name}
                          avatarUrl={acc.avatarUrl}
                          size="sm"
                        />
                        <div className="text-xs">
                          <div className="font-medium text-slate-900 leading-tight">
                            {acc.name}
                          </div>
                          <div className="font-mono text-slate-500 text-[11px]">
                            {acc.handle} · {acc.containerId}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={isBusy || acc.status === "paused"}
                          onClick={() =>
                            onTriggerSingleAccountTurn(activeBridge.id, acc.id)
                          }
                          title={`Minta ${acc.name} menanggapi di jembatan ini`}
                          className="ml-1 px-2 py-1 text-[11px] font-medium text-blue-700 hover:bg-blue-50 rounded transition-colors whitespace-nowrap shrink-0 disabled:opacity-40"
                        >
                          Tanggapi
                        </button>
                      </div>

                      {idx < participantAccounts.length - 1 && (
                        <ArrowRightLeft
                          aria-hidden="true"
                          className="w-4 h-4 text-slate-400 shrink-0"
                        />
                      )}
                    </div>
                  ))}
                </div>

                <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none shrink-0">
                  <input
                    type="checkbox"
                    checked={activeBridge.autoSyncMemory}
                    onChange={() => onToggleBridgeSync(activeBridge.id)}
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                  />
                  <span>Sinkronkan hasil ke memori tiap akun</span>
                </label>
              </div>
            </div>

            {/* Bridge Messages Stream */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
              {activeBridge.messages.length === 0 ? (
                <div className="py-12 text-center max-w-md mx-auto">
                  <p className="text-sm font-medium text-slate-800">
                    Jembatan antar akun siap digunakan
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Ketik topik atau instruksi kolaborasi di bawah, lalu jalankan Relay agar setiap akun Muse AI saling menanggapi secara berurutan.
                  </p>
                </div>
              ) : (
                activeBridge.messages.map((msg) => {
                  const isOperator = msg.senderType === "operator";
                  const senderAcc = accounts.find(
                    (a) => a.id === msg.accountId
                  );

                  return (
                    <div
                      key={msg.id}
                      className={`flex gap-3 ${
                        isOperator ? "justify-end" : "justify-start"
                      }`}
                    >
                      {!isOperator && (
                        <AccountAvatar
                          name={msg.senderName}
                          avatarUrl={senderAcc?.avatarUrl}
                          size="sm"
                        />
                      )}

                      <div
                        className={`max-w-[85%] flex flex-col ${
                          isOperator ? "items-end" : "items-start"
                        }`}
                      >
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 mb-1">
                          <span className="font-semibold text-slate-800">
                            {msg.senderName}
                          </span>
                          <span className="font-mono text-slate-500">
                            {msg.senderHandle}
                          </span>
                          {msg.targetAccountHandle && (
                            <>
                              <ArrowRight className="w-3 h-3 text-blue-600" />
                              <span className="font-mono text-blue-700">
                                {msg.targetAccountHandle}
                              </span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {msg.timestamp}
                          </span>
                        </div>

                        <div
                          className={`rounded-xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap ${
                            isOperator
                              ? "bg-slate-900 text-white"
                              : "bg-slate-100 text-slate-900 border border-slate-200/80"
                          }`}
                        >
                          {msg.content}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}

              {activeRelayStepLabel && (
                <div
                  role="status"
                  aria-live="polite"
                  className="p-3.5 bg-blue-50 border border-blue-200 rounded-xl flex items-center justify-between gap-3 text-xs text-blue-950"
                >
                  <span className="font-medium">{activeRelayStepLabel}</span>
                  <span className="font-mono text-blue-700">Memproses...</span>
                </div>
              )}

              {bridgeError && (
                <div
                  role="alert"
                  className="p-3.5 bg-red-50 border border-red-200 rounded-xl flex items-start justify-between gap-3 text-xs text-red-900"
                >
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    <span>{bridgeError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={onDismissBridgeError}
                    className="text-red-700 hover:text-red-950 font-medium whitespace-nowrap shrink-0"
                  >
                    Tutup
                  </button>
                </div>
              )}
            </div>

            {/* Bridge Composer */}
            <form
              onSubmit={handleComposerSubmit}
              className="p-4 border-t border-slate-200 bg-white space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div
                  role="group"
                  aria-label="Mode pengiriman Muse Chat Bridge"
                  className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg"
                >
                  <button
                    type="button"
                    onClick={() => setDispatchMode("relay_all")}
                    className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      dispatchMode === "relay_all"
                        ? "bg-white text-slate-900 shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    Kirim & Relay Semua Akun ({participantAccounts.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setDispatchMode("single_target")}
                    className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      dispatchMode === "single_target"
                        ? "bg-white text-slate-900 shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    Arahkan ke 1 Akun
                  </button>
                </div>

                {dispatchMode === "single_target" &&
                  participantAccounts.length > 0 && (
                    <div className="flex items-center gap-2">
                      <label
                        htmlFor="bridge-target-select"
                        className="text-xs text-slate-500 whitespace-nowrap"
                      >
                        Tujuan:
                      </label>
                      <select
                        id="bridge-target-select"
                        value={effectiveTargetId}
                        onChange={(e) =>
                          setSelectedTargetAccountId(e.target.value)
                        }
                        className="text-xs font-medium bg-slate-50 border border-slate-200 rounded-md px-2.5 py-1 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      >
                        {participantAccounts.map((acc) => (
                          <option key={acc.id} value={acc.id}>
                            {acc.name} ({acc.handle})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
              </div>

              <div className="flex items-center gap-2">
                <label htmlFor="bridge-composer-input" className="sr-only">
                  Tulis instruksi kolaborasi lintas akun Muse AI
                </label>
                <input
                  id="bridge-composer-input"
                  type="text"
                  disabled={isBusy}
                  value={composerText}
                  onChange={(e) => setComposerText(e.target.value)}
                  placeholder="Tulis topik atau instruksi kolaborasi untuk akun-akun yang terhubung..."
                  className="flex-1 min-w-0 px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:opacity-50"
                />
                <button
                  type="submit"
                  disabled={isBusy || !composerText.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-40"
                >
                  <Send className="w-3.5 h-3.5" />
                  {dispatchMode === "relay_all"
                    ? "Kirim & Relay"
                    : "Kirim ke Akun"}
                </button>
              </div>
            </form>
          </>
        )}
      </section>

      {showCreateModal && (
        <CreateBridgeModal
          accounts={accounts}
          onClose={() => setShowCreateModal(false)}
          onCreate={(payload) => {
            onCreateBridge(payload);
            setShowCreateModal(false);
          }}
        />
      )}
    </div>
  );
}

function CreateBridgeModal({
  accounts,
  onClose,
  onCreate,
}: {
  accounts: MuseAccount[];
  onClose: () => void;
  onCreate: (input: NewBridgeInput) => void;
}) {
  const [name, setName] = useState("");
  const [topic, setTopic] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>(
    accounts.slice(0, 2).map((a) => a.id)
  );
  const [autoSyncMemory, setAutoSyncMemory] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const toggleParticipant = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const payload: NewBridgeInput = {
      name,
      topic,
      participantIds: selectedIds,
      autoSyncMemory,
    };
    const result = validateBridgeInput(payload);
    if (!result.valid) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    onCreate(payload);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-bridge-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 overflow-y-auto"
    >
      <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-5 my-8">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2
              id="create-bridge-title"
              className="text-base font-semibold text-slate-900"
            >
              Buat Kanal Muse Chat Bridge Baru
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Hubungkan 2 atau lebih akun Muse AI agar dapat saling berdiskusi dan mengoper pekerjaan.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog jembatan baru"
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div>
            <label
              htmlFor="bridge-name-input"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Nama Kanal Jembatan *
            </label>
            <input
              id="bridge-name-input"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: Kolaborasi Riset ↔ Arsitektur API"
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            {errors.name && (
              <p role="alert" className="mt-1 text-xs text-red-600">
                {errors.name}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="bridge-topic-input"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Tujuan & Konteks Kolaborasi *
            </label>
            <textarea
              id="bridge-topic-input"
              rows={2}
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="Jelaskan alur serah-terima pekerjaan antar akun di jembatan ini..."
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            {errors.topic && (
              <p role="alert" className="mt-1 text-xs text-red-600">
                {errors.topic}
              </p>
            )}
          </div>

          <div>
            <span className="block text-xs font-medium text-slate-700 mb-2">
              Pilih Akun Muse AI yang Dihubungkan (Minimal 2) *
            </span>
            <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg max-h-52 overflow-y-auto">
              {accounts.map((acc) => {
                const checked = selectedIds.includes(acc.id);
                return (
                  <label
                    key={acc.id}
                    className="flex items-center justify-between gap-3 px-3 py-2.5 hover:bg-slate-50 cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleParticipant(acc.id)}
                        className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                      />
                      <AccountAvatar
                        name={acc.name}
                        avatarUrl={acc.avatarUrl}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 truncate">
                          {acc.name}{" "}
                          <span className="font-mono font-normal text-slate-500">
                            ({acc.handle})
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {acc.role}
                        </div>
                      </div>
                    </div>

                    {acc.status === "active" ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <span className="text-[11px] text-amber-700 shrink-0">
                        Dijeda
                      </span>
                    )}
                  </label>
                );
              })}
            </div>
            {errors.participantIds && (
              <p role="alert" className="mt-1 text-xs text-red-600">
                {errors.participantIds}
              </p>
            )}
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={autoSyncMemory}
              onChange={(e) => setAutoSyncMemory(e.target.checked)}
              className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
            />
            <span>
              Otomatis catat ringkasan diskusi jembatan ke memori tiap akun
            </span>
          </label>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Aktifkan Kanal Bridge
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
