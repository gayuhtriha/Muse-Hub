import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  ArrowRightLeft,
  CheckCircle2,
  Copy,
  Cpu,
  Download,
  FileJson,
  Home,
  Lock,
  Moon,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  X,
} from "lucide-react";
import type { BridgeChannel, MuseAccount } from "../utils/museWorkspaceLogic";
import type { BrowserTabState } from "../utils/museBrowserLogic";
import {
  MAX_ACTIVE_IFRAMES_CAP,
  MIN_ACTIVE_IFRAMES,
  buildIframeSrcForTab,
  isTabHibernated,
} from "../utils/museBrowserLogic";
import type { SharedCortexState } from "../utils/sharedCortexLogic";
import {
  buildDeterministicHandoffBundle,
  buildMuseWebBootstrapMarkdown,
  copyTextSafely,
  getAccentThemeClasses,
} from "../utils/sharedCortexLogic";
import { AccountAvatar } from "./AccountAvatar";
import { MemoryBudgetBar } from "./MemoryBudgetBar";

interface MuseBrowserViewProps {
  accounts: MuseAccount[];
  bridges: BridgeChannel[];
  browserTabs: BrowserTabState[];
  activeTabAccountId: string;
  maxActiveIframes: number;
  sharedCortex: SharedCortexState;
  loadingByAccount: Record<string, boolean>;
  onSelectTabAccount: (accountId: string) => void;
  onOpenAccountTab: (accountId: string) => void;
  onCloseAccountTab: (accountId: string) => void;
  onChangeMaxActiveIframes: (nextMax: number) => void;
  onHibernateTab: (accountId: string) => void;
  onWakeTab: (accountId: string) => void;
  onNavigateTab: (accountId: string, rawUrl: string) => string | undefined;
  onReloadTab: (accountId: string) => void;
  onBackTab: (accountId: string) => void;
  onForwardTab: (accountId: string) => void;
  onSyncInternalTabUrl: (containerId: string, newUrl: string) => void;
  onSendQuickNoteBetweenAccounts: (
    fromAccountId: string,
    toAccountId: string,
    noteText: string,
    autoReply: boolean
  ) => Promise<void>;
  onCaptureWebOutputToCortex: (
    sourceAccountId: string,
    rawWebText: string,
    targetCapsuleId: string | "new" | "episodic_only"
  ) => Promise<{ ok: boolean; message: string }>;
  onOpenAddAccountModal: () => void;
  onJumpToFullBridge: () => void;
  onJumpToCortexStudio: () => void;
}

function downloadTextFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function MuseBrowserView({
  accounts,
  bridges,
  browserTabs,
  activeTabAccountId,
  maxActiveIframes,
  sharedCortex,
  loadingByAccount,
  onSelectTabAccount,
  onOpenAccountTab,
  onCloseAccountTab,
  onChangeMaxActiveIframes,
  onHibernateTab,
  onWakeTab,
  onNavigateTab,
  onReloadTab,
  onBackTab,
  onForwardTab,
  onSyncInternalTabUrl,
  onSendQuickNoteBetweenAccounts,
  onCaptureWebOutputToCortex,
  onOpenAddAccountModal,
  onJumpToFullBridge,
  onJumpToCortexStudio,
}: MuseBrowserViewProps) {
  const activeTab =
    browserTabs.find((t) => t.accountId === activeTabAccountId) ??
    browserTabs[0] ??
    null;

  const activeAccount = activeTab
    ? accounts.find((a) => a.id === activeTab.accountId) ?? null
    : null;

  const [addressInput, setAddressInput] = useState(
    activeTab?.currentUrl ?? "https://muse.ai/"
  );
  const [urlError, setUrlError] = useState<string | null>(null);
  const [cookieResetNotice, setCookieResetNotice] = useState<string | null>(
    null
  );
  const [resettingCookies, setResettingCookies] = useState(false);

  // Collapsible Companion Dock alongside live web tabs ("cortex" | "bridge")
  const [companionDockOpen, setCompanionDockOpen] = useState(false);
  const [dockTab, setDockTab] = useState<"cortex" | "bridge">("cortex");

  // Cortex Bootstrap & Web Capture state
  const [bootstrapObjective, setBootstrapObjective] = useState("");
  const [bootstrapNotice, setBootstrapNotice] = useState<string | null>(null);
  const [capturedWebText, setCapturedWebText] = useState("");
  const [captureTarget, setCaptureTarget] = useState<string>(
    sharedCortex.projectCapsules[0]?.id ?? "new"
  );
  const [capturingBusy, setCapturingBusy] = useState(false);
  const [captureFeedback, setCaptureFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  // Inter-Account Quick Bridge state
  const [targetAccountId, setTargetAccountId] = useState<string>("");
  const [quickNote, setQuickNote] = useState("");
  const [autoTriggerReply, setAutoTriggerReply] = useState(true);
  const [quickBridgeSentMsg, setQuickBridgeSentMsg] = useState<string | null>(
    null
  );

  useEffect(() => {
    if (activeTab) {
      setAddressInput(activeTab.currentUrl);
      setUrlError(null);
    }
  }, [activeTab?.accountId, activeTab?.currentUrl]);

  useEffect(() => {
    if (!activeAccount) return;
    const candidates = accounts.filter((a) => a.id !== activeAccount.id);
    if (
      candidates.length > 0 &&
      (!targetAccountId || targetAccountId === activeAccount.id)
    ) {
      setTargetAccountId(candidates[0].id);
    }
  }, [activeAccount?.id, accounts, targetAccountId]);

  // Listen to same-origin postMessage from container gateway iframes to keep URL bar synced
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const payload = event.data as {
        type?: string;
        containerId?: string;
        url?: string;
      } | null;
      if (
        !payload ||
        payload.type !== "MUSE_TAB_URL_CHANGE" ||
        typeof payload.containerId !== "string" ||
        typeof payload.url !== "string"
      ) {
        return;
      }
      onSyncInternalTabUrl(payload.containerId, payload.url);
    };

    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [onSyncInternalTabUrl]);

  if (accounts.length === 0) {
    return (
      <section className="bg-zinc-900/75 border border-white/10 rounded-xl p-10 text-center max-w-xl mx-auto my-8">
        <h2 className="text-lg font-semibold text-zinc-100">
          Belum Ada Tab Akun Muse AI
        </h2>
        <p className="mt-2 text-sm text-zinc-400">
          Tambahkan akun Muse AI untuk membuka tab web terisolasi langsung ke halaman https://muse.ai/.
        </p>
        <button
          type="button"
          onClick={onOpenAddAccountModal}
          className="mt-5 px-4 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          Tambah Akun Pertama
        </button>
      </section>
    );
  }

  const unopenedAccounts = accounts.filter(
    (a) => !browserTabs.some((t) => t.accountId === a.id)
  );

  const otherAccounts = activeAccount
    ? accounts.filter((a) => a.id !== activeAccount.id)
    : [];

  const selectedTargetAccount =
    otherAccounts.find((a) => a.id === targetAccountId) ??
    otherAccounts[0] ??
    null;

  const handleAddressSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!activeTab) return;
    const err = onNavigateTab(activeTab.accountId, addressInput);
    if (err) {
      setUrlError(err);
      return;
    }
    setUrlError(null);
  };

  const handleResetTabCookies = async () => {
    if (!activeAccount) return;
    setResettingCookies(true);
    try {
      const res = await fetch("/api/muse/clear-container-cookies", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "MuseHub",
        },
        body: JSON.stringify({ containerId: activeAccount.containerId }),
      });
      if (res.ok) {
        onReloadTab(activeAccount.id);
        setCookieResetNotice(
          `Cookie sesi kontainer ${activeAccount.containerId} telah dibersihkan dan tab dimuat ulang.`
        );
        setTimeout(() => setCookieResetNotice(null), 3500);
      }
    } finally {
      setResettingCookies(false);
    }
  };

  const handleCopyBootstrapPacket = async () => {
    if (!activeAccount) return;
    const packet = buildMuseWebBootstrapMarkdown(
      activeAccount,
      sharedCortex,
      bootstrapObjective
    );
    const copied = await copyTextSafely(packet);
    setBootstrapNotice(
      copied
        ? `Context Handshake Packet (${activeAccount.containerId}) disalin — siap ditempel ke chat muse.ai.`
        : `Papan klip dibatasi browser — gunakan tombol Unduh .md untuk ${activeAccount.containerId}.`
    );
    setTimeout(() => setBootstrapNotice(null), 3500);
  };

  const handleDownloadBootstrapPacket = () => {
    if (!activeAccount) return;
    const packet = buildMuseWebBootstrapMarkdown(
      activeAccount,
      sharedCortex,
      bootstrapObjective
    );
    downloadTextFile(
      `bootstrap-${activeAccount.containerId.toLowerCase()}.md`,
      packet,
      "text/markdown;charset=utf-8"
    );
    setBootstrapNotice(
      `File bootstrap-${activeAccount.containerId.toLowerCase()}.md berhasil diunduh.`
    );
    setTimeout(() => setBootstrapNotice(null), 3500);
  };

  const handleCopyDeterministicBundle = async () => {
    if (!activeAccount) return;
    const bundle = buildDeterministicHandoffBundle(
      activeAccount,
      sharedCortex,
      bootstrapObjective
    );
    const copied = await copyTextSafely(bundle.combinedClipboardText);
    setBootstrapNotice(
      copied
        ? `Paket AGENTS.md + PROJECT_STATE.json (${activeAccount.containerId}) berhasil disalin.`
        : `Papan klip dibatasi browser — gunakan tombol Unduh AGENTS+STATE untuk ${activeAccount.containerId}.`
    );
    setTimeout(() => setBootstrapNotice(null), 3500);
  };

  const handleDownloadDeterministicBundle = () => {
    if (!activeAccount) return;
    const bundle = buildDeterministicHandoffBundle(
      activeAccount,
      sharedCortex,
      bootstrapObjective
    );
    const cidLower = activeAccount.containerId.toLowerCase();
    downloadTextFile(
      `AGENTS-${cidLower}.md`,
      bundle.agentsMd,
      "text/markdown;charset=utf-8"
    );
    downloadTextFile(
      `PROJECT_STATE-${cidLower}.json`,
      bundle.projectStateJson,
      "application/json;charset=utf-8"
    );
    setBootstrapNotice(
      `Berkas AGENTS-${cidLower}.md & PROJECT_STATE-${cidLower}.json berhasil diunduh.`
    );
    setTimeout(() => setBootstrapNotice(null), 3500);
  };

  const handleCaptureWebSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeAccount || !capturedWebText.trim() || capturingBusy) return;
    setCapturingBusy(true);
    setCaptureFeedback(null);
    try {
      const result = await onCaptureWebOutputToCortex(
        activeAccount.id,
        capturedWebText.trim(),
        captureTarget
      );
      setCaptureFeedback(result);
      if (result.ok) {
        setCapturedWebText("");
      }
    } finally {
      setCapturingBusy(false);
    }
  };

  const handleQuickBridgeSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeAccount || !selectedTargetAccount || !quickNote.trim()) {
      return;
    }
    const text = quickNote.trim();
    setQuickNote("");
    await onSendQuickNoteBetweenAccounts(
      activeAccount.id,
      selectedTargetAccount.id,
      text,
      autoTriggerReply
    );
    setQuickBridgeSentMsg(
      `Terkirim dari ${activeAccount.handle} ke ${selectedTargetAccount.handle}.`
    );
    setTimeout(() => setQuickBridgeSentMsg(null), 3500);
  };

  const targetLoading = selectedTargetAccount
    ? Boolean(loadingByAccount[selectedTargetAccount.id])
    : false;

  const mountedTabCount = browserTabs.filter(
    (t) => !isTabHibernated(t)
  ).length;
  const hibernatedTabCount = browserTabs.length - mountedTabCount;
  const activeTabIsHibernated = activeTab ? isTabHibernated(activeTab) : false;

  const iframeCapOptions = Array.from(
    { length: MAX_ACTIVE_IFRAMES_CAP - MIN_ACTIVE_IFRAMES + 1 },
    (_, i) => MIN_ACTIVE_IFRAMES + i
  );

  return (
    <section
      aria-label="Multi-Tab Web Browser Muse AI"
      className="bg-zinc-900/80 border border-white/10 rounded-xl overflow-hidden flex flex-col min-h-[740px]"
    >
      {/* 1. Multi-Account Web Tab Strip with Dynamic Container Accent Underline & LRU Cap Control */}
      <div className="bg-zinc-950/90 border-b border-white/10 px-2 pt-2 flex items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="Tab akun web muse.ai"
          className="flex items-center gap-1 overflow-x-auto min-w-0 flex-1"
        >
          {browserTabs.map((tab) => {
            const acc = accounts.find((a) => a.id === tab.accountId);
            if (!acc) return null;
            const isSelected = activeTab?.accountId === acc.id;
            const sleeping = isTabHibernated(tab);
            const accent = getAccentThemeClasses(acc.accentColor);

            let shortHost = "muse.ai";
            try {
              shortHost = new URL(tab.currentUrl).hostname.replace(/^www\./, "");
            } catch {
              shortHost = "muse.ai";
            }

            return (
              <div
                key={tab.tabId}
                className={`group flex items-center gap-2 pl-3 pr-2 py-2 rounded-t-lg border-t border-x text-xs transition-colors shrink-0 max-w-[258px] ${
                  isSelected
                    ? `bg-zinc-900 border-white/15 text-zinc-100 font-semibold ${accent.activeTabBorder}`
                    : sleeping
                      ? "bg-zinc-950/60 border-transparent text-zinc-500 hover:bg-zinc-900/70 hover:text-zinc-300"
                      : "bg-zinc-900/40 border-transparent text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-200"
                }`}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => onSelectTabAccount(acc.id)}
                  className="flex items-center gap-2 min-w-0 text-left"
                >
                  <AccountAvatar
                    name={acc.name}
                    avatarUrl={acc.avatarUrl}
                    accentColor={acc.accentColor}
                    size="sm"
                  />
                  <div className="min-w-0">
                    <div className="truncate flex items-center gap-1.5">
                      <span className="truncate">{acc.name}</span>
                      {sleeping && (
                        <Moon
                          aria-label="Tab dihibernasi"
                          className="w-3 h-3 text-amber-400 shrink-0"
                        />
                      )}
                    </div>
                    <div className="text-[10px] font-mono tabular-nums text-zinc-400 truncate">
                      {acc.containerId} · {sleeping ? "Tidur" : shortHost}
                    </div>
                  </div>
                </button>

                {browserTabs.length > 1 && (
                  <button
                    type="button"
                    onClick={() => onCloseAccountTab(acc.id)}
                    aria-label={`Tutup tab browser ${acc.name}`}
                    className="p-1 text-zinc-500 hover:text-zinc-200 rounded"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })}

          {unopenedAccounts.length > 0 ? (
            <div className="px-1 pb-1 shrink-0">
              <label htmlFor="open-account-tab-select" className="sr-only">
                Buka tab akun Muse lain
              </label>
              <select
                id="open-account-tab-select"
                aria-label="Buka tab akun Muse lain"
                value=""
                onChange={(e) => {
                  if (e.target.value) {
                    onOpenAccountTab(e.target.value);
                  }
                }}
                className="text-xs bg-zinc-900 border border-white/15 rounded-md px-2.5 py-1.5 text-zinc-200 hover:border-white/25 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="">
                  + Buka Tab Akun ({unopenedAccounts.length})
                </option>
                {unopenedAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name} ({acc.containerId})
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <button
              type="button"
              onClick={onOpenAddAccountModal}
              aria-label="Tambah akun Muse baru untuk tab browser"
              className="mb-1 ml-1 inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Tab Akun Baru
            </button>
          )}
        </div>

        {/* LRU Simultaneous Active Iframe Cap Control (2..8) */}
        <div className="hidden md:flex items-center gap-2 pb-1.5 pr-1 shrink-0 text-xs text-zinc-400">
          <span className="font-mono tabular-nums whitespace-nowrap">
            {mountedTabCount}/{maxActiveIframes} aktif
            {hibernatedTabCount > 0 ? ` · ${hibernatedTabCount} tidur` : ""}
          </span>
          <label htmlFor="lru-max-iframes-select" className="sr-only">
            Batas iframe aktif simultan (LRU)
          </label>
          <select
            id="lru-max-iframes-select"
            aria-label="Batas iframe aktif simultan (LRU)"
            value={maxActiveIframes}
            onChange={(e) => onChangeMaxActiveIframes(Number(e.target.value))}
            className="text-xs font-mono tabular-nums bg-zinc-900 border border-white/15 rounded-md px-2 py-1 text-zinc-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            {iframeCapOptions.map((n) => (
              <option key={n} value={n}>
                Maks {n} Tab RAM
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* 2. Web Address Bar & Companion Cortex Dock Controls */}
      {activeTab && activeAccount && (
        <div className="px-3 py-2 bg-zinc-900 border-b border-white/10 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            {/* Back / Forward / Reload / Home */}
            <div className="inline-flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                disabled={activeTab.historyIndex <= 0}
                onClick={() => onBackTab(activeAccount.id)}
                aria-label="Halaman sebelumnya"
                className="p-2 text-zinc-300 hover:bg-zinc-800 rounded-lg disabled:opacity-35 transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={
                  activeTab.historyIndex >= activeTab.history.length - 1
                }
                onClick={() => onForwardTab(activeAccount.id)}
                aria-label="Halaman berikutnya"
                className="p-2 text-zinc-300 hover:bg-zinc-800 rounded-lg disabled:opacity-35 transition-colors"
              >
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onReloadTab(activeAccount.id)}
                aria-label="Muat ulang halaman tab"
                className="p-2 text-zinc-300 hover:bg-zinc-800 rounded-lg transition-colors"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() =>
                  onNavigateTab(activeAccount.id, "https://muse.ai/")
                }
                aria-label="Ke beranda https://muse.ai/"
                className="p-2 text-zinc-300 hover:bg-zinc-800 rounded-lg transition-colors"
              >
                <Home className="w-4 h-4" />
              </button>
            </div>

            {/* Address Omnibox */}
            <form
              onSubmit={handleAddressSubmit}
              className="flex-1 min-w-[220px] flex items-center gap-2"
            >
              <div className="flex-1 flex items-center gap-2 px-3 py-1.5 bg-zinc-950 border border-white/10 focus-within:border-indigo-400 focus-within:ring-2 focus-within:ring-indigo-500/20 rounded-lg">
                <Lock
                  aria-hidden="true"
                  className="w-3.5 h-3.5 text-emerald-400 shrink-0"
                />
                <span className="text-[11px] font-mono tabular-nums text-indigo-300 hidden sm:inline shrink-0">
                  {activeAccount.containerId}
                </span>
                <span
                  aria-hidden="true"
                  className="text-zinc-600 hidden sm:inline"
                >
                  |
                </span>
                <label htmlFor="browser-url-input" className="sr-only">
                  Alamat URL Tab Web
                </label>
                <input
                  id="browser-url-input"
                  type="text"
                  value={addressInput}
                  onChange={(e) => setAddressInput(e.target.value)}
                  placeholder="https://muse.ai/"
                  className="flex-1 min-w-0 bg-transparent text-xs sm:text-sm font-mono text-zinc-100 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                className="px-3 py-1.5 text-xs font-medium text-zinc-200 bg-zinc-800 hover:bg-zinc-700 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Buka
              </button>
            </form>

            {/* Per-Tab Hibernate + Cookie Reset + Companion Cortex Dock + Quick Bridge Toggles */}
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {activeTabIsHibernated ? (
                <button
                  type="button"
                  onClick={() => onWakeTab(activeAccount.id)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-amber-200 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/30 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <Play className="w-3.5 h-3.5" />
                  Bangunkan Tab
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onHibernateTab(activeAccount.id)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-zinc-300 hover:text-amber-200 hover:bg-zinc-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <Moon className="w-3.5 h-3.5" />
                  Tidurkan Tab
                </button>
              )}

              <button
                type="button"
                disabled={resettingCookies}
                onClick={handleResetTabCookies}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-zinc-300 hover:text-white hover:bg-zinc-800 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset Cookie Tab
              </button>

              <button
                type="button"
                aria-expanded={companionDockOpen && dockTab === "cortex"}
                onClick={() => {
                  if (companionDockOpen && dockTab === "cortex") {
                    setCompanionDockOpen(false);
                  } else {
                    setDockTab("cortex");
                    setCompanionDockOpen(true);
                  }
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  companionDockOpen && dockTab === "cortex"
                    ? "bg-indigo-600 text-white"
                    : "text-zinc-200 bg-zinc-800 hover:bg-zinc-700 border border-white/10"
                }`}
              >
                <Cpu className="w-3.5 h-3.5" />
                Companion Cortex
              </button>

              <button
                type="button"
                aria-expanded={companionDockOpen && dockTab === "bridge"}
                onClick={() => {
                  if (companionDockOpen && dockTab === "bridge") {
                    setCompanionDockOpen(false);
                  } else {
                    setDockTab("bridge");
                    setCompanionDockOpen(true);
                  }
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  companionDockOpen && dockTab === "bridge"
                    ? "bg-indigo-600 text-white"
                    : "text-zinc-200 bg-zinc-800 hover:bg-zinc-700 border border-white/10"
                }`}
              >
                <ArrowRightLeft className="w-3.5 h-3.5" />
                Jembatan Tab
              </button>
            </div>
          </div>

          {urlError && (
            <div
              role="alert"
              className="px-3 py-2 bg-rose-500/15 border border-rose-500/30 rounded-lg text-xs text-rose-200"
            >
              {urlError}
            </div>
          )}

          {cookieResetNotice && (
            <div
              role="status"
              className="px-3 py-2 bg-emerald-500/15 border border-emerald-500/30 rounded-lg text-xs text-emerald-200 flex items-center gap-2"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>{cookieResetNotice}</span>
            </div>
          )}
        </div>
      )}

      {/* 3. Direct Multi-Tab Web Viewport + Collapsible Companion Cortex / Bridge Dock */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-[650px] bg-zinc-950">
        {/* Persistent Web Tabs Area (mounts ONLY active tabs <= maxActiveIframes; unmounts hibernated tabs to save RAM) */}
        <div
          className={`flex-1 flex flex-col min-w-0 min-h-[650px] relative ${
            activeTabIsHibernated ? "bg-zinc-950" : "bg-white"
          }`}
        >
          {browserTabs.map((tab) => {
            if (isTabHibernated(tab)) return null;
            const acc = accounts.find((a) => a.id === tab.accountId);
            if (!acc) return null;
            const isSelected = activeTab?.accountId === acc.id;
            const iframeSrc = buildIframeSrcForTab(
              acc.containerId,
              tab.frameUrl
            );

            return (
              <iframe
                key={`${tab.tabId}-${tab.reloadNonce}`}
                title={`Halaman web Muse AI — ${acc.name} (${acc.containerId})`}
                src={iframeSrc}
                referrerPolicy="no-referrer"
                className={
                  isSelected
                    ? "w-full flex-1 min-h-[650px] border-0 block bg-white"
                    : "hidden"
                }
              />
            );
          })}

          {activeTab && activeAccount && activeTabIsHibernated && (
            <div className="flex-1 flex items-center justify-center p-8 bg-zinc-950">
              <div className="max-w-md w-full bg-zinc-900/90 border border-white/10 rounded-xl p-6 text-center space-y-4">
                <div className="mx-auto w-10 h-10 rounded-lg bg-amber-500/15 border border-amber-400/30 flex items-center justify-center text-amber-300">
                  <Moon className="w-5 h-5" />
                </div>
                <div className="space-y-1.5">
                  <h3 className="text-base font-semibold text-zinc-100">
                    Tab Dihibernasi — Klik untuk Membangunkan
                  </h3>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    Elemen iframe untuk kontainer{" "}
                    <span className="font-mono text-zinc-200">
                      {activeAccount.containerId}
                    </span>{" "}
                    ({activeAccount.name}) dilepas sementara dari memori DOM
                    untuk menjaga pemakaian RAM tetap ringan. Riwayat navigasi
                    dan sesi cookie kontainer tetap utuh.
                  </p>
                </div>
                <div className="px-3 py-2 bg-zinc-950 border border-white/10 rounded-lg text-xs font-mono text-zinc-300 truncate">
                  {activeTab.currentUrl}
                </div>
                <button
                  type="button"
                  onClick={() => onWakeTab(activeAccount.id)}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg transition-colors whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5" />
                  Tab Dihibernasi — Klik untuk Membangunkan
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Collapsible Side Companion Dock */}
        {companionDockOpen && activeAccount && (
          <aside
            aria-label="Companion Cortex Dock dan Jembatan Tab"
            className="w-full lg:w-96 shrink-0 border-t lg:border-t-0 lg:border-l border-white/10 bg-zinc-900 flex flex-col"
          >
            {/* Dock Header & Mode Switcher */}
            <div className="p-3.5 bg-zinc-950/70 border-b border-white/10 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-xs font-semibold text-zinc-100">
                    {dockTab === "cortex"
                      ? "Companion Cortex Dock"
                      : "Jembatan Cepat Antar Tab"}
                  </h2>
                  <p className="text-[11px] font-mono text-zinc-400 mt-0.5">
                    {activeAccount.containerId} · {activeAccount.handle}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setCompanionDockOpen(false)}
                  aria-label="Tutup panel pendamping tab"
                  className="p-1 text-zinc-400 hover:text-zinc-100 rounded"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-1 p-1 bg-zinc-900 border border-white/10 rounded-lg">
                <button
                  type="button"
                  onClick={() => setDockTab("cortex")}
                  className={`py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    dockTab === "cortex"
                      ? "bg-indigo-600 text-white"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  Cortex & Bootstrap
                </button>
                <button
                  type="button"
                  onClick={() => setDockTab("bridge")}
                  className={`py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    dockTab === "bridge"
                      ? "bg-indigo-600 text-white"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  Kirim Antar Akun
                </button>
              </div>
            </div>

            {dockTab === "cortex" ? (
              <div className="p-3.5 space-y-4 flex-1 flex flex-col overflow-y-auto">
                {/* Memory Budget Summary for Active Tab Account */}
                <div className="bg-zinc-950/70 border border-white/10 rounded-xl p-3.5">
                  <MemoryBudgetBar
                    account={activeAccount}
                    cortexState={sharedCortex}
                  />
                </div>

                {/* Part A: 1-Click Bootstrap Context Handshake Packet */}
                <div className="bg-zinc-950/70 border border-white/10 rounded-xl p-3.5 space-y-2.5">
                  <div>
                    <h3 className="text-xs font-semibold text-zinc-100">
                      Paket Bootstrap Konteks (muse.ai Baru)
                    </h3>
                    <p className="text-[11px] text-zinc-400 mt-0.5 leading-relaxed">
                      Salin atau unduh ringkasan Global DNA, Kapsul Proyek aktif, dan Episodic Bus untuk ditempel ke chat muse.ai baru.
                    </p>
                  </div>

                  <div>
                    <label htmlFor="bootstrap-objective-input" className="sr-only">
                      Sasaran tugas saat ini
                    </label>
                    <input
                      id="bootstrap-objective-input"
                      type="text"
                      value={bootstrapObjective}
                      onChange={(e) => setBootstrapObjective(e.target.value)}
                      placeholder="Sasaran tugas saat ini (opsional)..."
                      className="w-full px-2.5 py-1.5 text-xs bg-zinc-900 border border-white/10 rounded-lg text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopyBootstrapPacket()}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg transition-colors whitespace-nowrap"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      Salin Paket
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadBootstrapPacket}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-zinc-200 bg-zinc-800 hover:bg-zinc-700 border border-white/10 rounded-lg transition-colors whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Unduh .md
                    </button>
                  </div>

                  <div className="pt-2 border-t border-white/10 space-y-1.5">
                    <div className="text-[11px] font-medium text-zinc-300">
                      Bundel Handoff Deterministik (AGENTS.md + STATE.json)
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => void handleCopyDeterministicBundle()}
                        className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-cyan-200 bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/30 rounded-lg transition-colors whitespace-nowrap"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        Salin AGENTS+STATE
                      </button>
                      <button
                        type="button"
                        onClick={handleDownloadDeterministicBundle}
                        className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-zinc-200 bg-zinc-800 hover:bg-zinc-700 border border-white/10 rounded-lg transition-colors whitespace-nowrap"
                      >
                        <FileJson className="w-3.5 h-3.5" />
                        Unduh AGENTS+STATE
                      </button>
                    </div>
                  </div>

                  {bootstrapNotice && (
                    <p
                      role="status"
                      className="text-[11px] text-emerald-300 font-medium"
                    >
                      {bootstrapNotice}
                    </p>
                  )}
                </div>

                {/* Part B: Capture Web Output back into Shared Cortex */}
                <form
                  onSubmit={handleCaptureWebSubmit}
                  className="bg-zinc-950/70 border border-white/10 rounded-xl p-3.5 space-y-2.5"
                >
                  <div>
                    <h3 className="text-xs font-semibold text-zinc-100">
                      Tangkap Output Web ke Cortex
                    </h3>
                    <p className="text-[11px] text-zinc-400 mt-0.5 leading-relaxed">
                      Tempel hasil arsitektur atau kesimpulan dari halaman muse.ai untuk diekstrak ke Kapsul Proyek atau Episodic Bus.
                    </p>
                  </div>

                  <div>
                    <label
                      htmlFor="capture-target-select"
                      className="block text-[11px] font-medium text-zinc-300 mb-1"
                    >
                      Tujuan Penyimpanan Cortex
                    </label>
                    <select
                      id="capture-target-select"
                      value={captureTarget}
                      onChange={(e) => setCaptureTarget(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs bg-zinc-900 border border-white/15 rounded-lg text-zinc-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      <option value="episodic_only">
                        Simpan Cepat ke Episodic Bus (Instan)
                      </option>
                      <option value="new">
                        Ekstrak AI jadi Kapsul Proyek Baru
                      </option>
                      {sharedCortex.projectCapsules.map((cap) => (
                        <option key={cap.id} value={cap.id}>
                          Ekstrak AI & Perbarui: {cap.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="capture-web-textarea" className="sr-only">
                      Output dari tab web muse.ai
                    </label>
                    <textarea
                      id="capture-web-textarea"
                      rows={3}
                      value={capturedWebText}
                      onChange={(e) => setCapturedWebText(e.target.value)}
                      placeholder={`Tempel hasil kerja dari tab ${activeAccount.containerId} di sini...`}
                      className="w-full px-2.5 py-2 text-xs bg-zinc-900 border border-white/15 rounded-lg text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={capturingBusy || !capturedWebText.trim()}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg transition-colors disabled:opacity-40 whitespace-nowrap"
                  >
                    <Cpu className="w-3.5 h-3.5" />
                    {capturingBusy
                      ? "Mengekstrak Pola ke Cortex..."
                      : "Simpan ke Shared Cortex"}
                  </button>

                  {captureFeedback && (
                    <div
                      role={captureFeedback.ok ? "status" : "alert"}
                      className={`p-2.5 rounded-lg text-[11px] flex items-start gap-1.5 ${
                        captureFeedback.ok
                          ? "bg-emerald-500/15 border border-emerald-500/30 text-emerald-200"
                          : "bg-rose-500/15 border border-rose-500/30 text-rose-200"
                      }`}
                    >
                      {captureFeedback.ok ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                      ) : (
                        <AlertCircle className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
                      )}
                      <span>{captureFeedback.message}</span>
                    </div>
                  )}
                </form>

                <div className="pt-1 mt-auto">
                  <button
                    type="button"
                    onClick={onJumpToCortexStudio}
                    className="w-full px-3 py-2 text-xs font-medium text-zinc-200 bg-zinc-800 hover:bg-zinc-700 border border-white/10 rounded-lg transition-colors"
                  >
                    Buka Studio Memori & Pola Proyek ({sharedCortex.projectCapsules.length} Kapsul)
                  </button>
                </div>
              </div>
            ) : otherAccounts.length === 0 ? (
              <div className="p-5 text-xs text-zinc-400 space-y-3">
                <p>
                  Tambahkan minimal 2 akun Muse AI untuk mengirim konteks antar tab secara langsung.
                </p>
                <button
                  type="button"
                  onClick={onOpenAddAccountModal}
                  className="px-3 py-1.5 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg"
                >
                  Tambah Akun Kedua
                </button>
              </div>
            ) : (
              <div className="p-3.5 space-y-4 flex-1 flex flex-col overflow-y-auto">
                <form
                  onSubmit={handleQuickBridgeSubmit}
                  className="bg-zinc-950/70 border border-white/10 rounded-xl p-3.5 space-y-3"
                >
                  <div>
                    <label
                      htmlFor="quick-bridge-target"
                      className="block text-xs font-medium text-zinc-300 mb-1"
                    >
                      Teruskan ke Akun Muse Tujuan
                    </label>
                    <select
                      id="quick-bridge-target"
                      value={selectedTargetAccount?.id ?? ""}
                      onChange={(e) => setTargetAccountId(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs bg-zinc-900 border border-white/15 rounded-lg text-zinc-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      {otherAccounts.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          {acc.name} ({acc.containerId} · {acc.handle})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="quick-bridge-note"
                      className="block text-xs font-medium text-zinc-300 mb-1"
                    >
                      Pesan / Hasil dari Tab Ini
                    </label>
                    <textarea
                      id="quick-bridge-note"
                      rows={3}
                      value={quickNote}
                      onChange={(e) => setQuickNote(e.target.value)}
                      placeholder={`Tempel hasil atau instruksi dari ${activeAccount.handle} untuk dikirim ke ${selectedTargetAccount?.handle ?? "akun lain"}...`}
                      className="w-full px-2.5 py-2 text-xs bg-zinc-900 border border-white/15 rounded-lg text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoTriggerReply}
                      onChange={(e) => setAutoTriggerReply(e.target.checked)}
                      className="rounded border-white/20 bg-zinc-900 text-indigo-500 focus:ring-indigo-500"
                    />
                    <span>Minta akun tujuan langsung mengolah pesan</span>
                  </label>

                  <button
                    type="submit"
                    disabled={targetLoading || !quickNote.trim()}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg transition-colors disabled:opacity-45"
                  >
                    <Send className="w-3.5 h-3.5" />
                    {targetLoading
                      ? "Memproses di Akun Tujuan..."
                      : "Kirim Antar Akun"}
                  </button>

                  {quickBridgeSentMsg && (
                    <div
                      role="status"
                      className="text-[11px] text-emerald-300 font-medium"
                    >
                      {quickBridgeSentMsg}
                    </div>
                  )}
                </form>

                {selectedTargetAccount && (
                  <div className="bg-zinc-950/70 border border-white/10 rounded-xl p-3.5 space-y-2.5 flex-1">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-zinc-200">
                        Respons {selectedTargetAccount.name}
                      </span>
                      <span className="text-[11px] font-mono text-zinc-400">
                        {selectedTargetAccount.containerId}
                      </span>
                    </div>
                    <div className="space-y-2 max-h-56 overflow-y-auto">
                      {selectedTargetAccount.messages.slice(-3).map((m) => (
                        <div
                          key={m.id}
                          className="p-2.5 rounded-lg bg-zinc-900 border border-white/10 text-xs text-zinc-300 space-y-1"
                        >
                          <div className="flex items-center justify-between text-[11px] text-zinc-400">
                            <span className="font-semibold text-zinc-200">
                              {m.senderLabel}
                            </span>
                            <span className="font-mono tabular-nums">
                              {m.timestamp}
                            </span>
                          </div>
                          <p className="leading-relaxed whitespace-pre-line">
                            {m.content}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="pt-1 mt-auto">
                  <button
                    type="button"
                    onClick={onJumpToFullBridge}
                    className="w-full px-3 py-2 text-xs font-medium text-zinc-200 bg-zinc-800 hover:bg-zinc-700 border border-white/10 rounded-lg transition-colors"
                  >
                    Buka Ruang Penuh Muse Chat ({bridges.length} Kanal)
                  </button>
                </div>
              </div>
            )}
          </aside>
        )}
      </div>
    </section>
  );
}
