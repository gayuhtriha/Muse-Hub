import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowRightLeft,
  CheckCircle2,
  Home,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  X,
} from "lucide-react";
import type { BridgeChannel, MuseAccount } from "../utils/museWorkspaceLogic";
import type { BrowserTabState } from "../utils/museBrowserLogic";
import { buildIframeSrcForTab } from "../utils/museBrowserLogic";
import { AccountAvatar } from "./AccountAvatar";

interface MuseBrowserViewProps {
  accounts: MuseAccount[];
  bridges: BridgeChannel[];
  browserTabs: BrowserTabState[];
  activeTabAccountId: string;
  loadingByAccount: Record<string, boolean>;
  onSelectTabAccount: (accountId: string) => void;
  onOpenAccountTab: (accountId: string) => void;
  onCloseAccountTab: (accountId: string) => void;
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
  onOpenAddAccountModal: () => void;
  onJumpToFullBridge: () => void;
}

export function MuseBrowserView({
  accounts,
  bridges,
  browserTabs,
  activeTabAccountId,
  loadingByAccount,
  onSelectTabAccount,
  onOpenAccountTab,
  onCloseAccountTab,
  onNavigateTab,
  onReloadTab,
  onBackTab,
  onForwardTab,
  onSyncInternalTabUrl,
  onSendQuickNoteBetweenAccounts,
  onOpenAddAccountModal,
  onJumpToFullBridge,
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

  // Collapsible Quick Muse Chat Bridge Drawer alongside live web tabs
  const [quickBridgeOpen, setQuickBridgeOpen] = useState(false);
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
      <section className="bg-white border border-slate-200 rounded-xl p-10 text-center max-w-xl mx-auto my-8">
        <h2 className="text-lg font-semibold text-slate-900">
          Belum Ada Tab Akun Muse AI
        </h2>
        <p className="mt-2 text-sm text-slate-600">
          Tambahkan akun Muse AI untuk membuka tab web terisolasi langsung ke halaman https://muse.ai/.
        </p>
        <button
          type="button"
          onClick={onOpenAddAccountModal}
          className="mt-5 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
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

  const handleQuickBridgeSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (
      !activeAccount ||
      !selectedTargetAccount ||
      !quickNote.trim()
    ) {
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

  return (
    <section
      aria-label="Multi-Tab Web Browser Muse AI"
      className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col min-h-[740px]"
    >
      {/* 1. Multi-Account Web Tab Strip */}
      <div
        role="tablist"
        aria-label="Tab akun web muse.ai"
        className="bg-slate-100 border-b border-slate-200 px-2 pt-2 flex items-center gap-1 overflow-x-auto"
      >
        {browserTabs.map((tab) => {
          const acc = accounts.find((a) => a.id === tab.accountId);
          if (!acc) return null;
          const isSelected = activeTab?.accountId === acc.id;

          let shortHost = "muse.ai";
          try {
            shortHost = new URL(tab.currentUrl).hostname.replace(/^www\./, "");
          } catch {
            shortHost = "muse.ai";
          }

          return (
            <div
              key={tab.tabId}
              className={`group flex items-center gap-2 pl-3 pr-2 py-2 rounded-t-lg border-t border-x text-xs transition-colors shrink-0 max-w-[248px] ${
                isSelected
                  ? "bg-white border-slate-200 text-slate-900 font-semibold"
                  : "bg-slate-200/60 border-transparent text-slate-600 hover:bg-slate-200 hover:text-slate-900"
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
                  size="sm"
                />
                <div className="min-w-0">
                  <div className="truncate">{acc.name}</div>
                  <div className="text-[10px] font-mono tabular-nums text-slate-500 truncate">
                    {acc.containerId} · {shortHost}
                  </div>
                </div>
              </button>

              {browserTabs.length > 1 && (
                <button
                  type="button"
                  onClick={() => onCloseAccountTab(acc.id)}
                  aria-label={`Tutup tab browser ${acc.name}`}
                  className="p-1 text-slate-400 hover:text-slate-800 rounded"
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
              className="text-xs bg-white border border-slate-300 rounded-md px-2.5 py-1.5 text-slate-700 hover:border-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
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
            className="mb-1 ml-1 inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-200/70 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Tab Akun Baru
          </button>
        )}
      </div>

      {/* 2. Web Address Bar & Container Controls */}
      {activeTab && activeAccount && (
        <div className="px-3 py-2 bg-white border-b border-slate-200 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            {/* Back / Forward / Reload / Home */}
            <div className="inline-flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                disabled={activeTab.historyIndex <= 0}
                onClick={() => onBackTab(activeAccount.id)}
                aria-label="Halaman sebelumnya"
                className="p-2 text-slate-600 hover:bg-slate-100 rounded-lg disabled:opacity-35 transition-colors"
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
                className="p-2 text-slate-600 hover:bg-slate-100 rounded-lg disabled:opacity-35 transition-colors"
              >
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onReloadTab(activeAccount.id)}
                aria-label="Muat ulang halaman tab"
                className="p-2 text-slate-600 hover:bg-slate-100 rounded-lg transition-colors"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() =>
                  onNavigateTab(activeAccount.id, "https://muse.ai/")
                }
                aria-label="Ke beranda https://muse.ai/"
                className="p-2 text-slate-600 hover:bg-slate-100 rounded-lg transition-colors"
              >
                <Home className="w-4 h-4" />
              </button>
            </div>

            {/* Address Omnibox */}
            <form
              onSubmit={handleAddressSubmit}
              className="flex-1 min-w-[220px] flex items-center gap-2"
            >
              <div className="flex-1 flex items-center gap-2 px-3 py-1.5 bg-slate-100 border border-slate-200 focus-within:bg-white focus-within:border-blue-600 focus-within:ring-2 focus-within:ring-blue-600/20 rounded-lg">
                <Lock
                  aria-hidden="true"
                  className="w-3.5 h-3.5 text-emerald-600 shrink-0"
                />
                <span className="text-[11px] font-mono tabular-nums text-slate-600 hidden sm:inline shrink-0">
                  {activeAccount.containerId}
                </span>
                <span
                  aria-hidden="true"
                  className="text-slate-300 hidden sm:inline"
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
                  className="flex-1 min-w-0 bg-transparent text-xs sm:text-sm font-mono text-slate-900 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Buka
              </button>
            </form>

            {/* Per-Tab Cookie Reset & Optional Quick Muse Chat Drawer Toggle */}
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={resettingCookies}
                onClick={handleResetTabCookies}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset Cookie Tab
              </button>

              <button
                type="button"
                aria-expanded={quickBridgeOpen}
                onClick={() => setQuickBridgeOpen((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  quickBridgeOpen
                    ? "bg-slate-900 text-white"
                    : "text-slate-700 bg-slate-100 hover:bg-slate-200"
                }`}
              >
                <ArrowRightLeft className="w-3.5 h-3.5" />
                Panel Muse Chat
              </button>
            </div>
          </div>

          {urlError && (
            <div
              role="alert"
              className="px-3 py-2 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800"
            >
              {urlError}
            </div>
          )}

          {cookieResetNotice && (
            <div
              role="status"
              className="px-3 py-2 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-900 flex items-center gap-2"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span>{cookieResetNotice}</span>
            </div>
          )}
        </div>
      )}

      {/* 3. Direct Multi-Tab Web Viewport + Optional Side Muse Chat Drawer */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-[650px] bg-white">
        {/* Persistent Web Tabs Area (keeps all open tabs mounted so switching tabs never loses state) */}
        <div className="flex-1 flex flex-col min-w-0 min-h-[650px] relative bg-white">
          {browserTabs.map((tab) => {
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
        </div>

        {/* Collapsible Side Panel: Quick Inter-Account Muse Chat Bridge */}
        {quickBridgeOpen && activeAccount && (
          <aside
            aria-label="Panel Cepat Muse Chat Antar Tab"
            className="w-full lg:w-88 shrink-0 border-t lg:border-t-0 lg:border-l border-slate-200 bg-slate-50 flex flex-col"
          >
            <div className="p-3.5 bg-white border-b border-slate-200 flex items-center justify-between gap-2">
              <div>
                <h2 className="text-xs font-semibold text-slate-900">
                  Jembatan Cepat Antar Akun
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Dari tab {activeAccount.containerId} ({activeAccount.handle})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setQuickBridgeOpen(false)}
                aria-label="Tutup panel cepat Muse Chat"
                className="p-1 text-slate-400 hover:text-slate-700 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {otherAccounts.length === 0 ? (
              <div className="p-5 text-xs text-slate-600 space-y-3">
                <p>
                  Tambahkan minimal 2 akun Muse AI untuk mengirim konteks antar tab secara langsung.
                </p>
                <button
                  type="button"
                  onClick={onOpenAddAccountModal}
                  className="px-3 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
                >
                  Tambah Akun Kedua
                </button>
              </div>
            ) : (
              <div className="p-3.5 space-y-4 flex-1 flex flex-col overflow-y-auto">
                <form
                  onSubmit={handleQuickBridgeSubmit}
                  className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-3"
                >
                  <div>
                    <label
                      htmlFor="quick-bridge-target"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Teruskan ke Akun Muse Tujuan
                    </label>
                    <select
                      id="quick-bridge-target"
                      value={selectedTargetAccount?.id ?? ""}
                      onChange={(e) => setTargetAccountId(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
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
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Pesan / Hasil dari Tab Ini
                    </label>
                    <textarea
                      id="quick-bridge-note"
                      rows={3}
                      value={quickNote}
                      onChange={(e) => setQuickNote(e.target.value)}
                      placeholder={`Tempel hasil atau instruksi dari ${activeAccount.handle} untuk dikirim ke ${selectedTargetAccount?.handle ?? "akun lain"}...`}
                      className="w-full px-2.5 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>

                  <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoTriggerReply}
                      onChange={(e) => setAutoTriggerReply(e.target.checked)}
                      className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                    />
                    <span>Minta akun tujuan langsung mengolah pesan</span>
                  </label>

                  <button
                    type="submit"
                    disabled={targetLoading || !quickNote.trim()}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors disabled:opacity-45"
                  >
                    <Send className="w-3.5 h-3.5" />
                    {targetLoading
                      ? "Memproses di Akun Tujuan..."
                      : "Kirim Antar Akun"}
                  </button>

                  {quickBridgeSentMsg && (
                    <div
                      role="status"
                      className="text-[11px] text-emerald-700 font-medium"
                    >
                      {quickBridgeSentMsg}
                    </div>
                  )}
                </form>

                {/* Recent Messages of Target Account */}
                {selectedTargetAccount && (
                  <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-2.5 flex-1">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-800">
                        Respons {selectedTargetAccount.name}
                      </span>
                      <span className="text-[11px] font-mono text-slate-500">
                        {selectedTargetAccount.containerId}
                      </span>
                    </div>
                    <div className="space-y-2 max-h-56 overflow-y-auto">
                      {selectedTargetAccount.messages.slice(-3).map((m) => (
                        <div
                          key={m.id}
                          className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80 text-xs text-slate-700 space-y-1"
                        >
                          <div className="flex items-center justify-between text-[11px] text-slate-500">
                            <span className="font-semibold text-slate-800">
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
                    className="w-full px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg transition-colors"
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
