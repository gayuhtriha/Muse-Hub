import { useState } from "react";
import type { FormEvent } from "react";
import {
  AlertCircle,
  ArrowRightLeft,
  CheckCircle2,
  Columns2,
  Cpu,
  Grid2x2,
  Maximize2,
  MessageSquare,
  PauseCircle,
  RotateCcw,
  Send,
  SlidersHorizontal,
  Square,
} from "lucide-react";
import type {
  BridgeChannel,
  MuseAccount,
  WorkspaceLayoutMode,
} from "../utils/museWorkspaceLogic";
import { isAccountInAnyBridge } from "../utils/museWorkspaceLogic";
import type { SharedCortexState } from "../utils/sharedCortexLogic";
import { getAccentThemeClasses } from "../utils/sharedCortexLogic";
import { AccountAvatar } from "./AccountAvatar";
import { MemoryBudgetBar } from "./MemoryBudgetBar";

interface MultiSessionWorkspaceProps {
  accounts: MuseAccount[];
  bridges: BridgeChannel[];
  sharedCortex: SharedCortexState;
  layoutMode: WorkspaceLayoutMode;
  paneAccountIds: string[];
  loadingByAccount: Record<string, boolean>;
  errorByAccount: Record<string, string | null>;
  telemetry: { apiCallCount: number; estimatedTokens: number };
  onChangeLayoutMode: (mode: WorkspaceLayoutMode) => void;
  onChangePaneAccount: (paneIndex: number, accountId: string) => void;
  onSendPrompt: (accountId: string, promptText: string) => Promise<void>;
  onAbortAccountRequest: (accountId: string) => void;
  onForwardMessage: (
    fromAccountId: string,
    toAccountId: string,
    messageId: string,
    note: string,
    autoReplyOnTarget: boolean
  ) => Promise<void>;
  onUpdateAccountMemory: (
    accountId: string,
    memoryContext: string,
    systemPrompt: string
  ) => void;
  onToggleAccountGlobalDna: (accountId: string) => void;
  onToggleAccountCapsuleSubscription: (
    accountId: string,
    capsuleId: string
  ) => void;
  onDistillSessionToCortex: (
    accountId: string,
    targetCapsuleId: string | "new" | "episodic_only"
  ) => Promise<{ ok: boolean; message: string }>;
  onClearSessionMessages: (accountId: string) => void;
  onToggleAccountStatus: (accountId: string) => void;
  onOpenAddAccount: () => void;
  onDismissAccountError: (accountId: string) => void;
}

export function MultiSessionWorkspace({
  accounts,
  bridges,
  sharedCortex,
  layoutMode,
  paneAccountIds,
  loadingByAccount,
  errorByAccount,
  telemetry,
  onChangeLayoutMode,
  onChangePaneAccount,
  onSendPrompt,
  onAbortAccountRequest,
  onForwardMessage,
  onUpdateAccountMemory,
  onToggleAccountGlobalDna,
  onToggleAccountCapsuleSubscription,
  onDistillSessionToCortex,
  onClearSessionMessages,
  onToggleAccountStatus,
  onOpenAddAccount,
  onDismissAccountError,
}: MultiSessionWorkspaceProps) {
  const [draftByAccount, setDraftByAccount] = useState<Record<string, string>>(
    {}
  );
  const [paneTabByIndex, setPaneTabByIndex] = useState<
    Record<number, "console" | "config">
  >({});
  const [forwardingState, setForwardingState] = useState<{
    fromAccountId: string;
    messageId: string;
    toAccountId: string;
    note: string;
    autoReply: boolean;
  } | null>(null);
  const [distillDialogState, setDistillDialogState] = useState<{
    accountId: string;
    targetCapsuleId: string;
  } | null>(null);
  const [distillBusy, setDistillBusy] = useState(false);
  const [handoffSuccessBanner, setHandoffSuccessBanner] = useState<
    string | null
  >(null);
  const [distillBanner, setDistillBanner] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  if (accounts.length === 0) {
    return (
      <section className="border border-white/10 bg-zinc-900/75 rounded-xl p-10 text-center max-w-xl mx-auto my-8">
        <h2 className="text-lg font-semibold text-zinc-100">
          Belum Ada Kontainer Akun Muse AI
        </h2>
        <p className="mt-2 text-sm text-zinc-400 leading-relaxed">
          Tambahkan akun Muse AI pertama Anda untuk membuka beberapa sesi
          terisolasi sekaligus tanpa berpindah browser.
        </p>
        <button
          type="button"
          onClick={onOpenAddAccount}
          className="mt-5 px-4 py-2 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          Tambah Akun Pertama
        </button>
      </section>
    );
  }

  const visiblePaneCount = Math.min(layoutMode, Math.max(1, accounts.length));
  const activePanes = Array.from({ length: visiblePaneCount }, (_, idx) => {
    const requestedId = paneAccountIds[idx];
    return (
      accounts.find((a) => a.id === requestedId) ??
      accounts[idx % accounts.length]
    );
  });

  const handleSubmitPrompt = async (e: FormEvent, accountId: string) => {
    e.preventDefault();
    const text = (draftByAccount[accountId] ?? "").trim();
    if (!text || loadingByAccount[accountId]) return;
    setDraftByAccount((prev) => ({ ...prev, [accountId]: "" }));
    await onSendPrompt(accountId, text);
  };

  const handleConfirmForward = async (e: FormEvent) => {
    e.preventDefault();
    if (!forwardingState || !forwardingState.toAccountId) return;
    const targetAcc = accounts.find((a) => a.id === forwardingState.toAccountId);
    const sourceAcc = accounts.find(
      (a) => a.id === forwardingState.fromAccountId
    );
    const { fromAccountId, toAccountId, messageId, note, autoReply } =
      forwardingState;
    setForwardingState(null);
    await onForwardMessage(
      fromAccountId,
      toAccountId,
      messageId,
      note,
      autoReply
    );
    if (sourceAcc && targetAcc) {
      setHandoffSuccessBanner(
        `Konteks dari ${sourceAcc.name} (${sourceAcc.handle}) berhasil dikirim ke sesi ${targetAcc.name} (${targetAcc.handle}).`
      );
      setTimeout(() => setHandoffSuccessBanner(null), 4500);
    }
  };

  const handleConfirmDistill = async (e: FormEvent) => {
    e.preventDefault();
    if (!distillDialogState || distillBusy) return;
    setDistillBusy(true);
    try {
      const res = await onDistillSessionToCortex(
        distillDialogState.accountId,
        distillDialogState.targetCapsuleId
      );
      setDistillDialogState(null);
      setDistillBanner({ ok: res.ok, text: res.message });
      setTimeout(() => setDistillBanner(null), 4500);
    } finally {
      setDistillBusy(false);
    }
  };

  const gridClass =
    visiblePaneCount === 1
      ? "grid-cols-1"
      : visiblePaneCount === 2
        ? "grid-cols-1 xl:grid-cols-2"
        : "grid-cols-1 lg:grid-cols-2";

  return (
    <div className="space-y-4">
      {/* Workspace Mode & Multi-Browser Elimination Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-zinc-900/75 border border-white/10 rounded-xl px-4 py-3">
        <div className="min-w-0 space-y-1">
          <h2 className="text-sm font-semibold text-zinc-100">
            Ruang Kerja Kontainer Terisolasi & Memori Cortex
          </h2>
          <p className="text-xs text-zinc-400">
            Setiap panel menjaga sesi terpisah sambil mewarisi Global Engineering
            DNA, Kapsul Proyek terpilih, dan Episodic Bus secara deterministik.
          </p>
          <div className="flex flex-wrap items-center gap-1.5 text-xs font-mono tabular-nums text-zinc-400">
            <span>Panggilan API Sesi: {telemetry.apiCallCount}</span>
            <span aria-hidden="true">·</span>
            <span>
              Estimasi Pemakaian Token Sesi:{" "}
              {telemetry.estimatedTokens.toLocaleString("id-ID")}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="text-xs text-zinc-400 hidden md:inline whitespace-nowrap">
            Tata Letak:
          </span>
          <div
            role="group"
            aria-label="Pilih tata letak panel sesi"
            className="inline-flex items-center gap-1 p-1 bg-zinc-950/80 border border-white/10 rounded-lg"
          >
            <button
              type="button"
              onClick={() => onChangeLayoutMode(1)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                layoutMode === 1
                  ? "bg-zinc-800 text-zinc-100"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <Maximize2 className="w-3.5 h-3.5" />
              1 Panel
            </button>
            <button
              type="button"
              onClick={() => onChangeLayoutMode(2)}
              disabled={accounts.length < 2}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 ${
                layoutMode === 2
                  ? "bg-zinc-800 text-zinc-100"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <Columns2 className="w-3.5 h-3.5" />
              2 Panel
            </button>
            <button
              type="button"
              onClick={() => onChangeLayoutMode(4)}
              disabled={accounts.length < 3}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 ${
                layoutMode === 4
                  ? "bg-zinc-800 text-zinc-100"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <Grid2x2 className="w-3.5 h-3.5" />
              4 Panel
            </button>
          </div>
        </div>
      </div>

      {handoffSuccessBanner && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 px-4 py-2.5 bg-emerald-500/10 border border-emerald-400/30 rounded-lg text-xs text-emerald-200"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            {handoffSuccessBanner}
          </span>
          <button
            type="button"
            onClick={() => setHandoffSuccessBanner(null)}
            className="text-emerald-300 hover:text-white font-medium whitespace-nowrap shrink-0"
          >
            Tutup
          </button>
        </div>
      )}

      {distillBanner && (
        <div
          role={distillBanner.ok ? "status" : "alert"}
          className={`flex items-center justify-between gap-3 px-4 py-2.5 rounded-lg text-xs border ${
            distillBanner.ok
              ? "bg-emerald-500/10 border-emerald-400/30 text-emerald-200"
              : "bg-rose-500/10 border-rose-400/30 text-rose-200"
          }`}
        >
          <span className="flex items-center gap-2">
            {distillBanner.ok ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            )}
            {distillBanner.text}
          </span>
          <button
            type="button"
            onClick={() => setDistillBanner(null)}
            className="font-medium underline-offset-2 hover:underline whitespace-nowrap shrink-0"
          >
            Tutup
          </button>
        </div>
      )}

      {/* Multi-Account Panes */}
      <div className={`grid ${gridClass} gap-4 items-stretch`}>
        {activePanes.map((account, paneIdx) => {
          const currentTab = paneTabByIndex[paneIdx] ?? "console";
          const isLoading = Boolean(loadingByAccount[account.id]);
          const paneError = errorByAccount[account.id];
          const bridged = isAccountInAnyBridge(account.id, bridges);
          const otherAccounts = accounts.filter((a) => a.id !== account.id);
          const minHeightClass =
            visiblePaneCount === 4 ? "min-h-[450px]" : "min-h-[580px]";
          const accent = getAccentThemeClasses(account.accentColor);
          const inheritedCount = (account.subscribedCapsuleIds ?? []).filter(
            (cid) => sharedCortex.projectCapsules.some((c) => c.id === cid)
          ).length;

          return (
            <article
              key={`pane-${paneIdx}-${account.id}`}
              aria-label={`Panel sesi ${paneIdx + 1}: ${account.name}`}
              className={`flex flex-col bg-zinc-900/75 border border-white/10 rounded-xl overflow-hidden ${minHeightClass}`}
            >
              {/* Top 2px Container Accent Identity Bar */}
              <div className={`h-0.5 w-full ${accent.topAccentBar}`} />

              {/* Pane Header */}
              <div className="px-4 py-3 border-b border-white/10 bg-zinc-950/60 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <AccountAvatar
                      name={account.name}
                      avatarUrl={account.avatarUrl}
                      accentColor={account.accentColor}
                      size="sm"
                    />
                    <label
                      htmlFor={`pane-select-${paneIdx}`}
                      className="sr-only"
                    >
                      Pilih akun untuk Panel {paneIdx + 1}
                    </label>
                    <select
                      id={`pane-select-${paneIdx}`}
                      aria-label={`Pilih akun Muse untuk Panel ${paneIdx + 1}`}
                      value={account.id}
                      onChange={(e) =>
                        onChangePaneAccount(paneIdx, e.target.value)
                      }
                      className="text-sm font-semibold text-zinc-100 bg-zinc-900 border border-white/10 hover:border-white/20 rounded-lg px-2.5 py-1 focus:outline-none focus:ring-2 focus:ring-indigo-500 min-w-0 max-w-[240px] truncate"
                    >
                      {accounts.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.name} ({opt.handle})
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Pane View Switcher + Distill Action */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={account.messages.length === 0 || distillBusy}
                      onClick={() =>
                        setDistillDialogState({
                          accountId: account.id,
                          targetCapsuleId:
                            (account.subscribedCapsuleIds ?? [])[0] ||
                            sharedCortex.projectCapsules[0]?.id ||
                            "new",
                        })
                      }
                      title="Ekstrak pola arsitektur dan pelajaran dari sesi ini ke Shared Engineering Cortex"
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-zinc-200 bg-zinc-900 hover:bg-zinc-800 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-40"
                    >
                      <Cpu className="w-3.5 h-3.5 text-cyan-400" />
                      Ekstrak Pola ke Cortex
                    </button>

                    <div className="inline-flex items-center gap-1 p-0.5 bg-zinc-900 border border-white/10 rounded-lg shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          setPaneTabByIndex((prev) => ({
                            ...prev,
                            [paneIdx]: "console",
                          }))
                        }
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                          currentTab === "console"
                            ? "bg-zinc-800 text-zinc-100"
                            : "text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        Konsol Sesi
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setPaneTabByIndex((prev) => ({
                            ...prev,
                            [paneIdx]: "config",
                          }))
                        }
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                          currentTab === "config"
                            ? "bg-zinc-800 text-zinc-100"
                            : "text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5" />
                        Memori & Profil
                      </button>
                    </div>
                  </div>
                </div>

                {/* Zero-pill clean metadata line */}
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-zinc-400">
                  <span className={`font-mono tabular-nums ${accent.text}`}>
                    {account.containerId}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="truncate max-w-[210px] text-zinc-300">
                    {account.role}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 text-zinc-300">
                    {account.status === "active" ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Aktif</span>
                      </>
                    ) : (
                      <>
                        <PauseCircle className="w-3.5 h-3.5 text-amber-400" />
                        <span>Dijeda</span>
                      </>
                    )}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-cyan-300">
                    {account.inheritGlobalDna !== false ? "DNA+" : "Tanpa DNA"}{" "}
                    ({inheritedCount} kapsul)
                  </span>
                  {bridged && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-indigo-300">Terhubung Bridge</span>
                    </>
                  )}
                </div>
              </div>

              {currentTab === "config" ? (
                <AccountInlineConfigPane
                  account={account}
                  sharedCortex={sharedCortex}
                  onSave={(mem, sys) =>
                    onUpdateAccountMemory(account.id, mem, sys)
                  }
                  onToggleGlobalDna={() => onToggleAccountGlobalDna(account.id)}
                  onToggleCapsule={(capsuleId) =>
                    onToggleAccountCapsuleSubscription(account.id, capsuleId)
                  }
                  onClearMessages={() => onClearSessionMessages(account.id)}
                  onToggleStatus={() => onToggleAccountStatus(account.id)}
                />
              ) : (
                <>
                  {/* Paused notice if paused */}
                  {account.status === "paused" && (
                    <div className="px-4 py-2.5 bg-amber-500/10 border-b border-amber-400/25 flex items-center justify-between gap-3 text-xs text-amber-200">
                      <span>
                        Kontainer sesi ini sedang dijeda. Aktifkan kembali untuk
                        mengirim instruksi baru.
                      </span>
                      <button
                        type="button"
                        onClick={() => onToggleAccountStatus(account.id)}
                        className="px-2.5 py-1 bg-amber-600 hover:bg-amber-500 text-white font-medium rounded-md transition-colors whitespace-nowrap shrink-0"
                      >
                        Aktifkan Sesi
                      </button>
                    </div>
                  )}

                  {/* Message Feed */}
                  <div className="flex-1 overflow-y-auto p-4 space-y-4">
                    {account.messages.length === 0 ? (
                      <div className="py-10 text-center max-w-sm mx-auto">
                        <p className="text-sm font-medium text-zinc-200">
                          Sesi {account.name} siap digunakan
                        </p>
                        <p className="text-xs text-zinc-400 mt-1">
                          Mulai percakapan di bawah atau pilih salah satu
                          instruksi cepat untuk akun {account.handle}.
                        </p>
                      </div>
                    ) : (
                      account.messages.map((msg) => {
                        const isUser = msg.senderRole === "user";
                        const isBridge = msg.senderRole === "bridge";

                        return (
                          <div
                            key={msg.id}
                            className={`flex flex-col ${
                              isUser ? "items-end" : "items-start"
                            }`}
                          >
                            <div className="flex items-center gap-1.5 text-xs text-zinc-500 mb-1">
                              <span className="font-medium text-zinc-300">
                                {msg.senderLabel}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">
                                {msg.timestamp}
                              </span>
                            </div>

                            <div
                              className={`max-w-[90%] rounded-xl px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap ${
                                isUser
                                  ? "bg-indigo-600 text-white"
                                  : isBridge
                                    ? "bg-cyan-500/10 text-zinc-100 border border-cyan-400/30"
                                    : "bg-zinc-950/80 text-zinc-100 border border-white/10"
                              }`}
                            >
                              {msg.content}
                            </div>

                            {/* Inter-Account Quick Bridge Action */}
                            {otherAccounts.length > 0 && (
                              <div className="mt-1.5 flex items-center gap-3">
                                <button
                                  type="button"
                                  aria-label={`Teruskan pesan dari ${account.name} ke akun lain`}
                                  onClick={() =>
                                    setForwardingState({
                                      fromAccountId: account.id,
                                      messageId: msg.id,
                                      toAccountId: otherAccounts[0].id,
                                      note: "",
                                      autoReply: true,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-indigo-300 transition-colors whitespace-nowrap"
                                >
                                  <ArrowRightLeft className="w-3 h-3" />
                                  Kirim ke Akun Muse Lain
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}

                    {isLoading && (
                      <div
                        role="status"
                        aria-live="polite"
                        className="flex flex-col items-start space-y-2"
                      >
                        <div className="flex items-center gap-3">
                          <span className="text-xs text-zinc-400">
                            {account.name} sedang memproses di{" "}
                            {account.containerId}...
                          </span>
                          <button
                            type="button"
                            onClick={() => onAbortAccountRequest(account.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-rose-200 bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/30 rounded-md transition-colors whitespace-nowrap shrink-0"
                          >
                            <Square className="w-3 h-3" />
                            Hentikan
                          </button>
                        </div>
                        <div className="w-3/4 h-14 bg-zinc-800/70 rounded-xl animate-pulse" />
                      </div>
                    )}

                    {paneError && (
                      <div
                        role="alert"
                        className="p-3 rounded-lg bg-rose-500/10 border border-rose-400/30 text-xs text-rose-200 flex items-start justify-between gap-3"
                      >
                        <div className="flex items-start gap-2">
                          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                          <span>{paneError}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => onDismissAccountError(account.id)}
                          className="text-rose-300 hover:text-white font-medium whitespace-nowrap shrink-0"
                        >
                          Tutup
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Quick Prompts + Input Composer */}
                  <div className="p-3 border-t border-white/10 bg-zinc-950/60 space-y-2.5">
                    {account.quickPrompts.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {account.quickPrompts.map((qp, idx) => (
                          <button
                            key={idx}
                            type="button"
                            disabled={account.status === "paused" || isLoading}
                            onClick={() =>
                              setDraftByAccount((prev) => ({
                                ...prev,
                                [account.id]: qp,
                              }))
                            }
                            className="px-2.5 py-1 text-xs text-zinc-300 hover:text-white bg-zinc-900 hover:bg-zinc-800 border border-white/10 rounded-md transition-colors truncate max-w-full disabled:opacity-40"
                          >
                            {qp}
                          </button>
                        ))}
                      </div>
                    )}

                    <form
                      onSubmit={(e) => handleSubmitPrompt(e, account.id)}
                      className="flex items-center gap-2"
                    >
                      <label
                        htmlFor={`prompt-input-${paneIdx}-${account.id}`}
                        className="sr-only"
                      >
                        Kirim pesan ke {account.name}
                      </label>
                      <input
                        id={`prompt-input-${paneIdx}-${account.id}`}
                        type="text"
                        disabled={account.status === "paused" || isLoading}
                        value={draftByAccount[account.id] ?? ""}
                        onChange={(e) =>
                          setDraftByAccount((prev) => ({
                            ...prev,
                            [account.id]: e.target.value,
                          }))
                        }
                        placeholder={
                          account.status === "paused"
                            ? "Aktifkan sesi terlebih dahulu..."
                            : `Kirim instruksi ke ${account.name} (${account.handle})...`
                        }
                        className="flex-1 min-w-0 px-3 py-2 text-sm bg-zinc-900 border border-white/10 rounded-lg text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 disabled:opacity-50"
                      />
                      <button
                        type="submit"
                        disabled={
                          account.status === "paused" ||
                          isLoading ||
                          !(draftByAccount[account.id] ?? "").trim()
                        }
                        aria-label={`Kirim pesan ke ${account.name}`}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-40"
                      >
                        <Send className="w-3.5 h-3.5" />
                        Kirim
                      </button>
                    </form>
                  </div>
                </>
              )}
            </article>
          );
        })}
      </div>

      {/* Distill Session Pattern to Cortex Modal */}
      {distillDialogState && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="distill-session-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        >
          <div className="bg-zinc-900 border border-white/10 rounded-xl max-w-md w-full p-6 space-y-4">
            <div>
              <h3
                id="distill-session-dialog-title"
                className="text-base font-semibold text-zinc-100"
              >
                Ekstrak Pola Sesi ke Shared Engineering Cortex
              </h3>
              <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
                Transkrip percakapan dari akun ini akan disuling menjadi pola
                arsitektur, aturan kerja, dan pelajaran teknis agar akun lain
                dapat langsung mewarisinya.
              </p>
            </div>

            <form onSubmit={handleConfirmDistill} className="space-y-4">
              <div>
                <label
                  htmlFor="distill-session-target"
                  className="block text-xs font-medium text-zinc-300 mb-1"
                >
                  Tujuan Penyimpanan Cortex
                </label>
                <select
                  id="distill-session-target"
                  value={distillDialogState.targetCapsuleId}
                  onChange={(e) =>
                    setDistillDialogState((prev) =>
                      prev ? { ...prev, targetCapsuleId: e.target.value } : null
                    )
                  }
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
                  onClick={() => setDistillDialogState(null)}
                  className="px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={distillBusy}
                  className="px-4 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  {distillBusy ? "Mengekstrak Pola..." : "Ekstrak Sekarang"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Inter-Account Context Forward Modal */}
      {forwardingState && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="forward-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        >
          <div className="bg-zinc-900 border border-white/10 rounded-xl max-w-md w-full p-6 space-y-4">
            <div>
              <h3
                id="forward-dialog-title"
                className="text-base font-semibold text-zinc-100"
              >
                Teruskan Konteks Antar Akun Muse AI
              </h3>
              <p className="text-xs text-zinc-400 mt-1">
                Kirim pesan ini langsung ke kontainer akun Muse lain tanpa perlu
                menyalin manual antar browser.
              </p>
            </div>

            <form onSubmit={handleConfirmForward} className="space-y-4">
              <div>
                <label
                  htmlFor="forward-target-select"
                  className="block text-xs font-medium text-zinc-300 mb-1"
                >
                  Akun Muse Tujuan
                </label>
                <select
                  id="forward-target-select"
                  value={forwardingState.toAccountId}
                  onChange={(e) =>
                    setForwardingState((prev) =>
                      prev ? { ...prev, toAccountId: e.target.value } : null
                    )
                  }
                  className="w-full px-3 py-2 text-sm bg-zinc-950 border border-white/10 text-zinc-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {accounts
                    .filter((a) => a.id !== forwardingState.fromAccountId)
                    .map((target) => (
                      <option key={target.id} value={target.id}>
                        {target.name} ({target.handle}) — {target.role}
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="forward-note-input"
                  className="block text-xs font-medium text-zinc-300 mb-1"
                >
                  Instruksi Pengantar (Opsional)
                </label>
                <input
                  id="forward-note-input"
                  type="text"
                  value={forwardingState.note}
                  onChange={(e) =>
                    setForwardingState((prev) =>
                      prev ? { ...prev, note: e.target.value } : null
                    )
                  }
                  placeholder="Contoh: Olah temuan ini sesuai kontrak skema API kita"
                  className="w-full px-3 py-2 text-sm bg-zinc-950 border border-white/10 text-zinc-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={forwardingState.autoReply}
                  onChange={(e) =>
                    setForwardingState((prev) =>
                      prev ? { ...prev, autoReply: e.target.checked } : null
                    )
                  }
                  className="rounded border-white/20 bg-zinc-950 text-indigo-500 focus:ring-indigo-500"
                />
                <span>
                  Minta akun tujuan langsung memproses dan membalas otomatis
                </span>
              </label>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setForwardingState(null)}
                  className="px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  Kirim ke Akun Tujuan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

function AccountInlineConfigPane({
  account,
  sharedCortex,
  onSave,
  onToggleGlobalDna,
  onToggleCapsule,
  onClearMessages,
  onToggleStatus,
}: {
  account: MuseAccount;
  sharedCortex: SharedCortexState;
  onSave: (memoryContext: string, systemPrompt: string) => void;
  onToggleGlobalDna: () => void;
  onToggleCapsule: (capsuleId: string) => void;
  onClearMessages: () => void;
  onToggleStatus: () => void;
}) {
  const [memoryDraft, setMemoryDraft] = useState(account.memoryContext);
  const [promptDraft, setPromptDraft] = useState(account.systemPrompt);
  const [savedNotice, setSavedNotice] = useState(false);

  const previewAccount: MuseAccount = {
    ...account,
    memoryContext: memoryDraft,
    systemPrompt: promptDraft,
  };

  const handleSave = (e: FormEvent) => {
    e.preventDefault();
    onSave(memoryDraft, promptDraft);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2500);
  };

  return (
    <form
      onSubmit={handleSave}
      className="flex-1 p-4 space-y-4 overflow-y-auto"
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pb-3 border-b border-white/10 text-xs">
        <div>
          <span className="text-zinc-500 block">Email Profil Terisolasi</span>
          <span className="font-medium text-zinc-200 mt-0.5 block">
            {account.email}
          </span>
        </div>
        <div>
          <span className="text-zinc-500 block">
            Namespace Storage Kontainer
          </span>
          <span className="font-mono tabular-nums text-zinc-200 mt-0.5 block">
            __musehub_{account.containerId}__:
          </span>
        </div>
      </div>

      {/* Live Segmented Memory Budget Bar */}
      <div className="p-3 bg-zinc-950/70 border border-white/10 rounded-lg space-y-3">
        <MemoryBudgetBar account={previewAccount} cortexState={sharedCortex} />

        <div className="pt-2 border-t border-white/10 space-y-2">
          <label className="flex items-center justify-between gap-2 text-xs text-zinc-300 cursor-pointer">
            <span>Warisi Global Engineering DNA</span>
            <input
              type="checkbox"
              checked={account.inheritGlobalDna !== false}
              onChange={onToggleGlobalDna}
              className="rounded border-white/20 bg-zinc-900 text-indigo-500 focus:ring-indigo-500"
            />
          </label>

          {sharedCortex.projectCapsules.length > 0 && (
            <div className="space-y-1">
              <span className="text-[11px] font-medium text-zinc-400 block">
                Langganan Kapsul Pola Proyek:
              </span>
              <div className="flex flex-wrap gap-1.5">
                {sharedCortex.projectCapsules.map((cap) => {
                  const subscribed = (
                    account.subscribedCapsuleIds ?? []
                  ).includes(cap.id);
                  return (
                    <button
                      key={cap.id}
                      type="button"
                      onClick={() => onToggleCapsule(cap.id)}
                      className={`px-2.5 py-1 text-xs rounded-md border transition-colors whitespace-nowrap ${
                        subscribed
                          ? "bg-emerald-500/15 border-emerald-400/40 text-emerald-200"
                          : "bg-zinc-900 border-white/10 text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      {subscribed ? "✓ " : "+ "}
                      {cap.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      <div>
        <label
          htmlFor={`sys-prompt-${account.id}`}
          className="block text-xs font-medium text-zinc-300 mb-1"
        >
          Instruksi Persona Akun ({account.handle})
        </label>
        <textarea
          id={`sys-prompt-${account.id}`}
          rows={3}
          value={promptDraft}
          onChange={(e) => setPromptDraft(e.target.value)}
          className="w-full px-3 py-2 text-sm bg-zinc-950 border border-white/10 text-zinc-100 rounded-lg focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
        />
      </div>

      <div>
        <label
          htmlFor={`mem-context-${account.id}`}
          className="block text-xs font-medium text-zinc-300 mb-1"
        >
          Catatan Memori Lokal ({account.containerId})
        </label>
        <textarea
          id={`mem-context-${account.id}`}
          rows={3}
          value={memoryDraft}
          onChange={(e) => setMemoryDraft(e.target.value)}
          placeholder="Simpan fakta spesifik akun ini..."
          className="w-full px-3 py-2 text-sm bg-zinc-950 border border-white/10 text-zinc-100 rounded-lg focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleStatus}
            className="px-3 py-1.5 text-xs font-medium text-zinc-200 bg-zinc-800 hover:bg-zinc-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            {account.status === "active"
              ? "Jeda Kontainer"
              : "Aktifkan Kontainer"}
          </button>
          <button
            type="button"
            onClick={onClearMessages}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-zinc-400 hover:text-rose-300 hover:bg-rose-500/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Bersihkan Riwayat Sesi
          </button>
        </div>

        <div className="flex items-center gap-2">
          {savedNotice && (
            <span className="text-xs text-emerald-400">Tersimpan</span>
          )}
          <button
            type="submit"
            className="px-4 py-1.5 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            Simpan Perubahan
          </button>
        </div>
      </div>
    </form>
  );
}
