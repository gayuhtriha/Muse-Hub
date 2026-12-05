import { useState } from "react";
import type { FormEvent } from "react";
import {
  AlertCircle,
  ArrowRight,
  ArrowRightLeft,
  CheckCircle2,
  Cpu,
  Link2,
  Play,
  Plus,
  Send,
  Square,
  Trash2,
  X,
} from "lucide-react";
import type {
  BridgeChannel,
  MuseAccount,
  NewBridgeInput,
} from "../utils/museWorkspaceLogic";
import { validateBridgeInput } from "../utils/museWorkspaceLogic";
import type { SharedCortexState } from "../utils/sharedCortexLogic";
import { AccountAvatar } from "./AccountAvatar";

export interface PendingRelayTurnState {
  bridgeId: string;
  nextSpeakerName: string;
  nextSpeakerHandle: string;
  nextSpeakerContainerId: string;
  stepNumber: number;
  totalSteps: number;
  instructionDraft: string;
}

interface MuseChatBridgeViewProps {
  accounts: MuseAccount[];
  bridges: BridgeChannel[];
  sharedCortex: SharedCortexState;
  selectedBridgeId: string;
  activeRelayStepLabel: string | null;
  bridgeError: string | null;
  telemetry: {
    apiCallCount: number;
    estimatedTokens: number;
  };
  pausePerTurn: boolean;
  onTogglePausePerTurn: () => void;
  pendingRelayTurn: PendingRelayTurnState | null;
  onChangePendingInstruction: (nextText: string) => void;
  onConfirmNextTurn: () => void;
  onStopRelay: () => void;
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
  onDistillBridgeToCortex: (
    bridgeId: string,
    targetCapsuleId: string | "new" | "episodic_only"
  ) => Promise<{ ok: boolean; message: string }>;
  onDismissBridgeError: () => void;
}

export function MuseChatBridgeView({
  accounts,
  bridges,
  sharedCortex,
  selectedBridgeId,
  activeRelayStepLabel,
  bridgeError,
  telemetry,
  pausePerTurn,
  onTogglePausePerTurn,
  pendingRelayTurn,
  onChangePendingInstruction,
  onConfirmNextTurn,
  onStopRelay,
  onSelectBridge,
  onCreateBridge,
  onDeleteBridge,
  onToggleBridgeSync,
  onSendBridgeOperatorPrompt,
  onTriggerSingleAccountTurn,
  onTriggerFullRelay,
  onDistillBridgeToCortex,
  onDismissBridgeError,
}: MuseChatBridgeViewProps) {
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [composerText, setComposerText] = useState("");
  const [dispatchMode, setDispatchMode] = useState<
    "relay_all" | "single_target"
  >("relay_all");
  const [selectedTargetAccountId, setSelectedTargetAccountId] =
    useState<string>("");
  const [distillModalOpen, setDistillModalOpen] = useState(false);
  const [distillTargetId, setDistillTargetId] = useState<string>(
    sharedCortex.projectCapsules[0]?.id || "new"
  );
  const [distillBusy, setDistillBusy] = useState(false);
  const [distillFeedback, setDistillFeedback] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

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

  const isPendingConfirmation = Boolean(
    pendingRelayTurn &&
      activeBridge &&
      pendingRelayTurn.bridgeId === activeBridge.id
  );
  const isBusy = Boolean(activeRelayStepLabel) || Boolean(pendingRelayTurn);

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

  const handleConfirmDistillBridge = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeBridge || distillBusy) return;
    setDistillBusy(true);
    try {
      const res = await onDistillBridgeToCortex(
        activeBridge.id,
        distillTargetId
      );
      setDistillModalOpen(false);
      setDistillFeedback({ ok: res.ok, text: res.message });
      setTimeout(() => setDistillFeedback(null), 4500);
    } finally {
      setDistillBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {distillFeedback && (
        <div
          role={distillFeedback.ok ? "status" : "alert"}
          className={`flex items-center justify-between gap-3 px-4 py-2.5 rounded-lg text-xs border ${
            distillFeedback.ok
              ? "bg-emerald-500/10 border-emerald-400/30 text-emerald-200"
              : "bg-rose-500/10 border-rose-400/30 text-rose-200"
          }`}
        >
          <span className="flex items-center gap-2">
            {distillFeedback.ok ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            )}
            {distillFeedback.text}
          </span>
          <button
            type="button"
            onClick={() => setDistillFeedback(null)}
            className="font-medium underline-offset-2 hover:underline whitespace-nowrap shrink-0"
          >
            Tutup
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Rail: Bridge Channels List */}
        <section
          aria-label="Daftar kanal Muse Chat Bridge"
          className="lg:col-span-4 bg-zinc-900/75 border border-white/10 rounded-xl overflow-hidden"
        >
          <div className="px-4 py-3.5 border-b border-white/10 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold tracking-normal text-zinc-100">
                Kanal Muse Chat Bridge
              </h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                Jembatan estafet & sinkronisasi antar kontainer
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowCreateModal(true)}
              disabled={accounts.length < 2}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-200 bg-zinc-900 hover:bg-zinc-800 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-40"
            >
              <Plus className="w-3.5 h-3.5" />
              Kanal Baru
            </button>
          </div>

          {bridges.length === 0 ? (
            <div className="p-6 text-center space-y-3">
              <p className="text-xs text-zinc-400 leading-relaxed">
                Belum ada jembatan Muse Chat. Hubungkan minimal 2 akun Muse AI
                agar keduanya dapat saling bertukar konteks dan berdiskusi
                otomatis.
              </p>
              <button
                type="button"
                onClick={() => setShowCreateModal(true)}
                disabled={accounts.length < 2}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-40"
              >
                <Link2 className="w-3.5 h-3.5" />
                Hubungkan 2 Akun Sekarang
              </button>
            </div>
          ) : (
            <div className="divide-y divide-white/10">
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
                        ? "bg-indigo-500/15"
                        : "hover:bg-zinc-800/60 bg-transparent"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-sm font-semibold truncate ${
                          isSelected ? "text-indigo-200" : "text-zinc-100"
                        }`}
                      >
                        {channel.name}
                      </span>
                      <span className="text-xs font-mono tabular-nums text-zinc-500 shrink-0">
                        {channel.updatedAt}
                      </span>
                    </div>

                    <div className="mt-1 text-xs font-mono text-zinc-400 truncate">
                      {linkedHandles || "Akun belum lengkap"}
                    </div>

                    <div className="mt-1.5 flex items-center gap-1.5 text-xs text-zinc-500">
                      <span className="font-mono tabular-nums text-zinc-400">
                        {channel.messages.length} pesan
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {channel.autoSyncMemory
                          ? "Sinkron memori + Episodic Bus"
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
          className="lg:col-span-8 bg-zinc-900/75 border border-white/10 rounded-xl overflow-hidden flex flex-col min-h-[600px]"
        >
          {!activeBridge ? (
            <div className="flex-1 flex flex-col items-center justify-center p-10 text-center">
              <h3 className="text-base font-semibold text-zinc-100">
                Pilih atau Buat Kanal Muse Chat Bridge
              </h3>
              <p className="mt-1.5 text-sm text-zinc-400 max-w-md">
                Dengan Muse Chat Bridge, keluaran dari satu akun Muse AI dapat
                langsung mengalir dan ditanggapi oleh akun Muse lainnya dengan
                konteks Cortex bersama.
              </p>
            </div>
          ) : (
            <>
              {/* Bridge Room Header & Connected Topology */}
              <div className="p-4 border-b border-white/10 bg-zinc-950/60 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-base font-semibold text-zinc-100">
                      {activeBridge.name}
                    </h2>
                    <p className="text-xs text-zinc-400 mt-0.5 leading-relaxed max-w-2xl">
                      {activeBridge.topic}
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                      <span>
                        Panggilan API Sesi:{" "}
                        <strong className="font-mono tabular-nums text-zinc-200">
                          {telemetry.apiCallCount}
                        </strong>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        Estimasi Pemakaian Token Sesi:{" "}
                        <strong className="font-mono tabular-nums text-zinc-200">
                          {telemetry.estimatedTokens.toLocaleString("id-ID")}
                        </strong>{" "}
                        tok
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {isBusy && (
                      <button
                        type="button"
                        onClick={onStopRelay}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-rose-600 hover:bg-rose-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
                      >
                        <Square className="w-3.5 h-3.5" />
                        Hentikan Estafet (Stop)
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={activeBridge.messages.length === 0 || distillBusy}
                      onClick={() => {
                        setDistillTargetId(
                          sharedCortex.projectCapsules[0]?.id || "new"
                        );
                        setDistillModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-200 bg-zinc-900 hover:bg-zinc-800 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-40"
                    >
                      <Cpu className="w-3.5 h-3.5 text-cyan-400" />
                      Ekstrak Pola ke Cortex
                    </button>

                    <button
                      type="button"
                      disabled={isBusy || participantAccounts.length < 2}
                      onClick={() => onTriggerFullRelay(activeBridge.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-40"
                    >
                      <Play className="w-3.5 h-3.5" />
                      Relay Diskusi Otomatis
                    </button>

                    <button
                      type="button"
                      onClick={() => onDeleteBridge(activeBridge.id)}
                      aria-label={`Hapus kanal ${activeBridge.name}`}
                      className="p-1.5 text-zinc-400 hover:text-rose-400 hover:bg-rose-500/10 rounded-lg transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Connected Accounts Visual Topology Bar */}
                <div className="pt-2 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    {participantAccounts.map((acc, idx) => (
                      <div key={acc.id} className="flex items-center gap-2">
                        <div className="flex items-center gap-2 px-2.5 py-1.5 bg-zinc-900 border border-white/10 rounded-lg">
                          <AccountAvatar
                            name={acc.name}
                            avatarUrl={acc.avatarUrl}
                            accentColor={acc.accentColor}
                            size="sm"
                          />
                          <div className="text-xs">
                            <div className="font-medium text-zinc-100 leading-tight">
                              {acc.name}
                            </div>
                            <div className="font-mono text-zinc-400 text-[11px] tabular-nums">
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
                            className="ml-1 px-2 py-1 text-[11px] font-medium text-indigo-300 hover:bg-indigo-500/15 rounded transition-colors whitespace-nowrap shrink-0 disabled:opacity-40"
                          >
                            Tanggapi
                          </button>
                        </div>

                        {idx < participantAccounts.length - 1 && (
                          <ArrowRightLeft
                            aria-hidden="true"
                            className="w-4 h-4 text-zinc-500 shrink-0"
                          />
                        )}
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-4 shrink-0">
                    <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer select-none shrink-0">
                      <input
                        type="checkbox"
                        checked={pausePerTurn}
                        onChange={onTogglePausePerTurn}
                        className="rounded border-white/20 bg-zinc-950 text-indigo-500 focus:ring-indigo-500"
                      />
                      <span>Jeda Konfirmasi per Giliran</span>
                    </label>

                    <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer select-none shrink-0">
                      <input
                        type="checkbox"
                        checked={activeBridge.autoSyncMemory}
                        onChange={() => onToggleBridgeSync(activeBridge.id)}
                        className="rounded border-white/20 bg-zinc-950 text-indigo-500 focus:ring-indigo-500"
                      />
                      <span>Sinkronkan ke memori & Episodic Bus</span>
                    </label>
                  </div>
                </div>
              </div>

              {/* Bridge Messages Stream */}
              <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
                {activeBridge.messages.length === 0 ? (
                  <div className="py-12 text-center max-w-md mx-auto">
                    <p className="text-sm font-medium text-zinc-200">
                      Jembatan antar akun siap digunakan
                    </p>
                    <p className="text-xs text-zinc-400 mt-1">
                      Ketik topik atau instruksi kolaborasi di bawah, lalu
                      jalankan Relay agar setiap akun Muse AI saling menanggapi
                      secara berurutan.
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
                            accentColor={senderAcc?.accentColor}
                            size="sm"
                          />
                        )}

                        <div
                          className={`max-w-[85%] flex flex-col ${
                            isOperator ? "items-end" : "items-start"
                          }`}
                        >
                          <div className="flex flex-wrap items-center gap-1.5 text-xs text-zinc-500 mb-1">
                            <span className="font-semibold text-zinc-200">
                              {msg.senderName}
                            </span>
                            <span className="font-mono text-zinc-400">
                              {msg.senderHandle}
                            </span>
                            {msg.targetAccountHandle && (
                              <>
                                <ArrowRight className="w-3 h-3 text-indigo-400" />
                                <span className="font-mono text-indigo-300">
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
                                ? "bg-indigo-600 text-white"
                                : "bg-zinc-950/80 text-zinc-100 border border-white/10"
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
                    className="p-3.5 bg-indigo-500/10 border border-indigo-400/30 rounded-xl flex items-center justify-between gap-3 text-xs text-indigo-200"
                  >
                    <span className="font-medium">{activeRelayStepLabel}</span>
                    <span className="font-mono text-indigo-300 shrink-0">
                      Memproses...
                    </span>
                  </div>
                )}

                {isPendingConfirmation && pendingRelayTurn && (
                  <div
                    role="region"
                    aria-label="Konfirmasi giliran estafet berikutnya"
                    className="p-4 bg-amber-500/10 border border-amber-400/30 rounded-xl space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-amber-200">
                        Jeda Konfirmasi Giliran {pendingRelayTurn.stepNumber}/
                        {pendingRelayTurn.totalSteps} · Pembicara berikutnya:{" "}
                        {pendingRelayTurn.nextSpeakerName} (
                        {pendingRelayTurn.nextSpeakerHandle} ·{" "}
                        {pendingRelayTurn.nextSpeakerContainerId})
                      </span>
                      <span className="font-mono tabular-nums text-amber-300/80">
                        Menunggu persetujuan operator
                      </span>
                    </div>

                    <div>
                      <label
                        htmlFor="pending-relay-instruction-input"
                        className="block text-xs font-medium text-zinc-300 mb-1"
                      >
                        Instruksi untuk Giliran Berikutnya (dapat disesuaikan)
                      </label>
                      <input
                        id="pending-relay-instruction-input"
                        type="text"
                        value={pendingRelayTurn.instructionDraft}
                        onChange={(e) =>
                          onChangePendingInstruction(e.target.value)
                        }
                        className="w-full px-3 py-2 text-xs sm:text-sm bg-zinc-950 border border-white/10 rounded-lg text-zinc-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={onStopRelay}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-rose-200 bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/30 rounded-lg transition-colors whitespace-nowrap shrink-0"
                      >
                        <Square className="w-3 h-3" />
                        Akhiri Estafet di Sini
                      </button>
                      <button
                        type="button"
                        onClick={onConfirmNextTurn}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
                      >
                        <Play className="w-3.5 h-3.5" />
                        Lanjutkan Giliran Berikutnya
                      </button>
                    </div>
                  </div>
                )}

                {bridgeError && (
                  <div
                    role="alert"
                    className="p-3.5 bg-rose-500/10 border border-rose-400/30 rounded-xl flex items-start justify-between gap-3 text-xs text-rose-200"
                  >
                    <div className="flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                      <span>{bridgeError}</span>
                    </div>
                    <button
                      type="button"
                      onClick={onDismissBridgeError}
                      className="text-rose-300 hover:text-white font-medium whitespace-nowrap shrink-0"
                    >
                      Tutup
                    </button>
                  </div>
                )}
              </div>

              {/* Bridge Composer */}
              <form
                onSubmit={handleComposerSubmit}
                className="p-4 border-t border-white/10 bg-zinc-950/60 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div
                    role="group"
                    aria-label="Mode pengiriman Muse Chat Bridge"
                    className="inline-flex items-center gap-1 p-1 bg-zinc-900 border border-white/10 rounded-lg"
                  >
                    <button
                      type="button"
                      onClick={() => setDispatchMode("relay_all")}
                      className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        dispatchMode === "relay_all"
                          ? "bg-zinc-800 text-zinc-100"
                          : "text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      Kirim & Relay Semua Akun ({participantAccounts.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setDispatchMode("single_target")}
                      className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        dispatchMode === "single_target"
                          ? "bg-zinc-800 text-zinc-100"
                          : "text-zinc-400 hover:text-zinc-200"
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
                          className="text-xs text-zinc-400 whitespace-nowrap"
                        >
                          Tujuan:
                        </label>
                        <select
                          id="bridge-target-select"
                          value={effectiveTargetId}
                          onChange={(e) =>
                            setSelectedTargetAccountId(e.target.value)
                          }
                          className="text-xs font-medium bg-zinc-900 border border-white/10 rounded-md px-2.5 py-1 text-zinc-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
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
                    className="flex-1 min-w-0 px-3.5 py-2.5 text-sm bg-zinc-900 border border-white/10 rounded-lg text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 disabled:opacity-50"
                  />
                  <button
                    type="submit"
                    disabled={isBusy || !composerText.trim()}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-40"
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
      </div>

      {distillModalOpen && activeBridge && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="distill-bridge-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        >
          <div className="bg-zinc-900 border border-white/10 rounded-xl max-w-md w-full p-6 space-y-4">
            <div>
              <h3
                id="distill-bridge-title"
                className="text-base font-semibold text-zinc-100"
              >
                Ekstrak Diskusi Bridge ke Cortex
              </h3>
              <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
                Suling keputusan lintas akun dari kanal{" "}
                <strong className="text-zinc-200">{activeBridge.name}</strong>{" "}
                menjadi pola proyek terstruktur di Shared Engineering Cortex.
              </p>
            </div>

            <form onSubmit={handleConfirmDistillBridge} className="space-y-4">
              <div>
                <label
                  htmlFor="distill-bridge-select"
                  className="block text-xs font-medium text-zinc-300 mb-1"
                >
                  Pilih Kapsul Proyek Tujuan
                </label>
                <select
                  id="distill-bridge-select"
                  value={distillTargetId}
                  onChange={(e) => setDistillTargetId(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-zinc-950 border border-white/10 text-zinc-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="new">
                    + Buat Kapsul Proyek Baru Otomatis
                  </option>
                  {sharedCortex.projectCapsules.map((cap) => (
                    <option key={cap.id} value={cap.id}>
                      Perbarui Kapsul: {cap.name} ({cap.slug})
                    </option>
                  ))}
                  <option value="episodic_only">
                    Catat Ringkasan ke Episodic Bus Saja
                  </option>
                </select>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/10">
                <button
                  type="button"
                  disabled={distillBusy}
                  onClick={() => setDistillModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={distillBusy}
                  className="px-4 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  {distillBusy ? "Mengekstrak..." : "Ekstrak ke Cortex"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 overflow-y-auto"
    >
      <div className="bg-zinc-900 border border-white/10 rounded-xl max-w-lg w-full p-6 space-y-5 my-8">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2
              id="create-bridge-title"
              className="text-base font-semibold text-zinc-100"
            >
              Buat Kanal Muse Chat Bridge Baru
            </h2>
            <p className="text-xs text-zinc-400 mt-1">
              Hubungkan 2 atau lebih akun Muse AI agar dapat saling berdiskusi
              dan mengoper pekerjaan.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog jembatan baru"
            className="p-1.5 text-zinc-400 hover:text-zinc-100 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div>
            <label
              htmlFor="bridge-name-input"
              className="block text-xs font-medium text-zinc-300 mb-1"
            >
              Nama Kanal Jembatan *
            </label>
            <input
              id="bridge-name-input"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: Kolaborasi Riset ↔ Arsitektur API"
              className="w-full px-3 py-2 text-sm bg-zinc-950 border border-white/10 text-zinc-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            {errors.name && (
              <p role="alert" className="mt-1 text-xs text-rose-400">
                {errors.name}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="bridge-topic-input"
              className="block text-xs font-medium text-zinc-300 mb-1"
            >
              Tujuan & Konteks Kolaborasi *
            </label>
            <textarea
              id="bridge-topic-input"
              rows={2}
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="Jelaskan alur serah-terima pekerjaan antar akun di jembatan ini..."
              className="w-full px-3 py-2 text-sm bg-zinc-950 border border-white/10 text-zinc-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            {errors.topic && (
              <p role="alert" className="mt-1 text-xs text-rose-400">
                {errors.topic}
              </p>
            )}
          </div>

          <div>
            <span className="block text-xs font-medium text-zinc-300 mb-2">
              Pilih Akun Muse AI yang Dihubungkan (Minimal 2) *
            </span>
            <div className="divide-y divide-white/10 border border-white/10 rounded-lg max-h-52 overflow-y-auto bg-zinc-950/60">
              {accounts.map((acc) => {
                const checked = selectedIds.includes(acc.id);
                return (
                  <label
                    key={acc.id}
                    className="flex items-center justify-between gap-3 px-3 py-2.5 hover:bg-zinc-800/60 cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleParticipant(acc.id)}
                        className="rounded border-white/20 bg-zinc-900 text-indigo-500 focus:ring-indigo-500"
                      />
                      <AccountAvatar
                        name={acc.name}
                        avatarUrl={acc.avatarUrl}
                        accentColor={acc.accentColor}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-zinc-100 truncate">
                          {acc.name}{" "}
                          <span className="font-mono font-normal text-zinc-400">
                            ({acc.handle})
                          </span>
                        </div>
                        <div className="text-[11px] text-zinc-400 truncate">
                          {acc.role}
                        </div>
                      </div>
                    </div>

                    {acc.status === "active" ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    ) : (
                      <span className="text-[11px] text-amber-300 shrink-0">
                        Dijeda
                      </span>
                    )}
                  </label>
                );
              })}
            </div>
            {errors.participantIds && (
              <p role="alert" className="mt-1 text-xs text-rose-400">
                {errors.participantIds}
              </p>
            )}
          </div>

          <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={autoSyncMemory}
              onChange={(e) => setAutoSyncMemory(e.target.checked)}
              className="rounded border-white/20 bg-zinc-950 text-indigo-500 focus:ring-indigo-500"
            />
            <span>
              Otomatis catat ringkasan diskusi ke memori akun & Episodic Bus
            </span>
          </label>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-white/10">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Aktifkan Kanal Bridge
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
