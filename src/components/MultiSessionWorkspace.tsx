import { useState } from "react";
import type { FormEvent } from "react";
import {
  ArrowRightLeft,
  CheckCircle2,
  Columns2,
  Grid2x2,
  Maximize2,
  PauseCircle,
  RotateCcw,
  Send,
  SlidersHorizontal,
  AlertCircle,
  MessageSquare,
} from "lucide-react";
import type {
  BridgeChannel,
  MuseAccount,
  WorkspaceLayoutMode,
} from "../utils/museWorkspaceLogic";
import { isAccountInAnyBridge } from "../utils/museWorkspaceLogic";
import { AccountAvatar } from "./AccountAvatar";

interface MultiSessionWorkspaceProps {
  accounts: MuseAccount[];
  bridges: BridgeChannel[];
  layoutMode: WorkspaceLayoutMode;
  paneAccountIds: string[];
  loadingByAccount: Record<string, boolean>;
  errorByAccount: Record<string, string | null>;
  onChangeLayoutMode: (mode: WorkspaceLayoutMode) => void;
  onChangePaneAccount: (paneIndex: number, accountId: string) => void;
  onSendPrompt: (accountId: string, promptText: string) => Promise<void>;
  onForwardMessage: (
    fromAccountId: string,
    toAccountId: string,
    messageId: string,
    note: string,
    autoReplyOnTarget: boolean
  ) => Promise<void>;
  onUpdateAccountMemory: (accountId: string, memoryContext: string, systemPrompt: string) => void;
  onClearSessionMessages: (accountId: string) => void;
  onToggleAccountStatus: (accountId: string) => void;
  onOpenAddAccount: () => void;
  onDismissAccountError: (accountId: string) => void;
}

export function MultiSessionWorkspace({
  accounts,
  bridges,
  layoutMode,
  paneAccountIds,
  loadingByAccount,
  errorByAccount,
  onChangeLayoutMode,
  onChangePaneAccount,
  onSendPrompt,
  onForwardMessage,
  onUpdateAccountMemory,
  onClearSessionMessages,
  onToggleAccountStatus,
  onOpenAddAccount,
  onDismissAccountError,
}: MultiSessionWorkspaceProps) {
  const [draftByAccount, setDraftByAccount] = useState<Record<string, string>>({});
  const [paneTabByIndex, setPaneTabByIndex] = useState<Record<number, "console" | "config">>({});
  const [forwardingState, setForwardingState] = useState<{
    fromAccountId: string;
    messageId: string;
    toAccountId: string;
    note: string;
    autoReply: boolean;
  } | null>(null);
  const [handoffSuccessBanner, setHandoffSuccessBanner] = useState<string | null>(null);

  if (accounts.length === 0) {
    return (
      <section className="border border-slate-200 bg-white rounded-xl p-10 text-center max-w-xl mx-auto my-8">
        <h2 className="text-lg font-semibold text-slate-900">
          Belum Ada Kontainer Akun Muse AI
        </h2>
        <p className="mt-2 text-sm text-slate-600 leading-relaxed">
          Tambahkan akun Muse AI pertama Anda untuk membuka beberapa sesi terisolasi sekaligus tanpa berpindah browser.
        </p>
        <button
          type="button"
          onClick={onOpenAddAccount}
          className="mt-5 px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          Tambah Akun Pertama
        </button>
      </section>
    );
  }

  const visiblePaneCount = Math.min(layoutMode, Math.max(1, accounts.length));
  const activePanes = Array.from({ length: visiblePaneCount }, (_, idx) => {
    const requestedId = paneAccountIds[idx];
    return accounts.find((a) => a.id === requestedId) ?? accounts[idx % accounts.length];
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
    const sourceAcc = accounts.find((a) => a.id === forwardingState.fromAccountId);
    const { fromAccountId, toAccountId, messageId, note, autoReply } = forwardingState;
    setForwardingState(null);
    await onForwardMessage(fromAccountId, toAccountId, messageId, note, autoReply);
    if (sourceAcc && targetAcc) {
      setHandoffSuccessBanner(
        `Konteks dari ${sourceAcc.name} (${sourceAcc.handle}) berhasil dikirim ke sesi ${targetAcc.name} (${targetAcc.handle}).`
      );
      setTimeout(() => setHandoffSuccessBanner(null), 4500);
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
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-slate-900">
            Ruang Kerja Kontainer Terisolasi
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Setiap panel menjaga sesi, memori, dan riwayat percakapan akun secara terpisah tanpa perlu membuka profil browser baru.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="text-xs text-slate-500 hidden md:inline whitespace-nowrap">
            Tata Letak:
          </span>
          <div
            role="group"
            aria-label="Pilih tata letak panel sesi"
            className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg"
          >
            <button
              type="button"
              onClick={() => onChangeLayoutMode(1)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                layoutMode === 1
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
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
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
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
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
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
          className="flex items-center justify-between gap-3 px-4 py-2.5 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-900"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            {handoffSuccessBanner}
          </span>
          <button
            type="button"
            onClick={() => setHandoffSuccessBanner(null)}
            className="text-emerald-700 hover:text-emerald-950 font-medium whitespace-nowrap shrink-0"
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
          const minHeightClass = visiblePaneCount === 4 ? "min-h-[430px]" : "min-h-[560px]";

          return (
            <article
              key={`pane-${paneIdx}-${account.id}`}
              aria-label={`Panel sesi ${paneIdx + 1}: ${account.name}`}
              className={`flex flex-col bg-white border border-slate-200 rounded-xl overflow-hidden ${minHeightClass}`}
            >
              {/* Pane Header */}
              <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <AccountAvatar
                      name={account.name}
                      avatarUrl={account.avatarUrl}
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
                      className="text-sm font-semibold text-slate-900 bg-white border border-slate-200 hover:border-slate-300 rounded-lg px-2.5 py-1 focus:outline-none focus:ring-2 focus:ring-blue-600 min-w-0 max-w-[260px] truncate"
                    >
                      {accounts.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.name} ({opt.handle})
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Pane View Switcher */}
                  <div className="inline-flex items-center gap-1 p-0.5 bg-slate-200/70 rounded-lg shrink-0">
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
                          ? "bg-white text-slate-900 shadow-xs"
                          : "text-slate-600 hover:text-slate-900"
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
                          ? "bg-white text-slate-900 shadow-xs"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      Memori & Profil
                    </button>
                  </div>
                </div>

                {/* Zero-pill clean metadata line */}
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                  <span className="font-mono tabular-nums text-slate-700">
                    {account.containerId}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="truncate max-w-[230px]">{account.role}</span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 text-slate-700">
                    {account.status === "active" ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Aktif</span>
                      </>
                    ) : (
                      <>
                        <PauseCircle className="w-3.5 h-3.5 text-amber-600" />
                        <span>Dijeda</span>
                      </>
                    )}
                  </span>
                  {bridged && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-blue-700">Terhubung Bridge</span>
                    </>
                  )}
                </div>
              </div>

              {currentTab === "config" ? (
                <AccountInlineConfigPane
                  account={account}
                  onSave={(mem, sys) =>
                    onUpdateAccountMemory(account.id, mem, sys)
                  }
                  onClearMessages={() => onClearSessionMessages(account.id)}
                  onToggleStatus={() => onToggleAccountStatus(account.id)}
                />
              ) : (
                <>
                  {/* Paused notice if paused */}
                  {account.status === "paused" && (
                    <div className="px-4 py-2.5 bg-amber-50 border-b border-amber-200 flex items-center justify-between gap-3 text-xs text-amber-900">
                      <span>
                        Kontainer sesi ini sedang dijeda. Aktifkan kembali untuk mengirim instruksi baru.
                      </span>
                      <button
                        type="button"
                        onClick={() => onToggleAccountStatus(account.id)}
                        className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white font-medium rounded-md transition-colors whitespace-nowrap shrink-0"
                      >
                        Aktifkan Sesi
                      </button>
                    </div>
                  )}

                  {/* Message Feed */}
                  <div className="flex-1 overflow-y-auto p-4 space-y-4">
                    {account.messages.length === 0 ? (
                      <div className="py-10 text-center max-w-sm mx-auto">
                        <p className="text-sm font-medium text-slate-800">
                          Sesi {account.name} siap digunakan
                        </p>
                        <p className="text-xs text-slate-500 mt-1">
                          Mulai percakapan di bawah atau pilih salah satu instruksi cepat untuk akun {account.handle}.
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
                            <div className="flex items-center gap-1.5 text-xs text-slate-500 mb-1">
                              <span className="font-medium text-slate-700">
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
                                  ? "bg-slate-900 text-white"
                                  : isBridge
                                    ? "bg-blue-50/80 text-slate-900 border border-blue-200"
                                    : "bg-slate-100 text-slate-900"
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
                                  className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-blue-600 transition-colors whitespace-nowrap"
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
                        className="flex flex-col items-start space-y-1.5"
                      >
                        <span className="text-xs text-slate-500">
                          {account.name} sedang memproses di {account.containerId}...
                        </span>
                        <div className="w-3/4 h-14 bg-slate-100 rounded-xl animate-pulse" />
                      </div>
                    )}

                    {paneError && (
                      <div
                        role="alert"
                        className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-900 flex items-start justify-between gap-3"
                      >
                        <div className="flex items-start gap-2">
                          <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                          <span>{paneError}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => onDismissAccountError(account.id)}
                          className="text-red-700 hover:text-red-950 font-medium whitespace-nowrap shrink-0"
                        >
                          Tutup
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Quick Prompts + Input Composer */}
                  <div className="p-3 border-t border-slate-200 bg-white space-y-2.5">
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
                            className="px-2.5 py-1 text-xs text-slate-600 hover:text-slate-900 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md transition-colors truncate max-w-full disabled:opacity-40"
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
                        className="flex-1 min-w-0 px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:opacity-50"
                      />
                      <button
                        type="submit"
                        disabled={
                          account.status === "paused" ||
                          isLoading ||
                          !(draftByAccount[account.id] ?? "").trim()
                        }
                        aria-label={`Kirim pesan ke ${account.name}`}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-40"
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

      {/* Inter-Account Context Forward Modal */}
      {forwardingState && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="forward-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4">
            <div>
              <h3
                id="forward-dialog-title"
                className="text-base font-semibold text-slate-900"
              >
                Teruskan Konteks Antar Akun Muse AI
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                Kirim pesan ini langsung ke kontainer akun Muse lain tanpa perlu menyalin manual antar browser.
              </p>
            </div>

            <form onSubmit={handleConfirmForward} className="space-y-4">
              <div>
                <label
                  htmlFor="forward-target-select"
                  className="block text-xs font-medium text-slate-700 mb-1"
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
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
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
                  className="block text-xs font-medium text-slate-700 mb-1"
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
                  placeholder="Contoh: Olah temuan ini menjadi 3 opsi headline kampanye"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={forwardingState.autoReply}
                  onChange={(e) =>
                    setForwardingState((prev) =>
                      prev ? { ...prev, autoReply: e.target.checked } : null
                    )
                  }
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                />
                <span>
                  Minta akun tujuan langsung memproses dan membalas otomatis
                </span>
              </label>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setForwardingState(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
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
  onSave,
  onClearMessages,
  onToggleStatus,
}: {
  account: MuseAccount;
  onSave: (memoryContext: string, systemPrompt: string) => void;
  onClearMessages: () => void;
  onToggleStatus: () => void;
}) {
  const [memoryDraft, setMemoryDraft] = useState(account.memoryContext);
  const [promptDraft, setPromptDraft] = useState(account.systemPrompt);
  const [savedNotice, setSavedNotice] = useState(false);

  const handleSave = (e: FormEvent) => {
    e.preventDefault();
    onSave(memoryDraft, promptDraft);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2500);
  };

  return (
    <form onSubmit={handleSave} className="flex-1 p-4 space-y-4 overflow-y-auto">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pb-3 border-b border-slate-200 text-xs">
        <div>
          <span className="text-slate-500 block">Email Profil Terisolasi</span>
          <span className="font-medium text-slate-900 mt-0.5 block">
            {account.email}
          </span>
        </div>
        <div>
          <span className="text-slate-500 block">Namespace Storage Kontainer</span>
          <span className="font-mono tabular-nums text-slate-900 mt-0.5 block">
            musehub::isolated::{account.containerId.toLowerCase()}
          </span>
        </div>
      </div>

      <div>
        <label
          htmlFor={`sys-prompt-${account.id}`}
          className="block text-xs font-medium text-slate-700 mb-1"
        >
          Instruksi Persona Akun ({account.handle})
        </label>
        <textarea
          id={`sys-prompt-${account.id}`}
          rows={3}
          value={promptDraft}
          onChange={(e) => setPromptDraft(e.target.value)}
          className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
        />
      </div>

      <div>
        <label
          htmlFor={`mem-context-${account.id}`}
          className="block text-xs font-medium text-slate-700 mb-1"
        >
          Catatan Memori & Konteks Aktif
        </label>
        <textarea
          id={`mem-context-${account.id}`}
          rows={4}
          value={memoryDraft}
          onChange={(e) => setMemoryDraft(e.target.value)}
          placeholder="Simpan fakta proyek, preferensi klien, atau ringkasan sinkronisasi lintas akun..."
          className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleStatus}
            className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            {account.status === "active" ? "Jeda Kontainer" : "Aktifkan Kontainer"}
          </button>
          <button
            type="button"
            onClick={onClearMessages}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Bersihkan Riwayat Sesi
          </button>
        </div>

        <div className="flex items-center gap-2">
          {savedNotice && (
            <span className="text-xs text-emerald-700">Tersimpan</span>
          )}
          <button
            type="submit"
            className="px-4 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            Simpan Perubahan
          </button>
        </div>
      </div>
    </form>
  );
}
