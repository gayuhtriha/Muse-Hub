import { useState } from "react";
import {
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Globe,
  Link2,
  PauseCircle,
  Pencil,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import type {
  AccountFilter,
  BridgeChannel,
  MuseAccount,
} from "../utils/museWorkspaceLogic";
import {
  computeWorkspaceSummary,
  filterAccounts,
  isAccountInAnyBridge,
} from "../utils/museWorkspaceLogic";
import type { SharedCortexState } from "../utils/sharedCortexLogic";
import {
  buildMuseWebBootstrapMarkdown,
  copyTextSafely,
  getAccentThemeClasses,
} from "../utils/sharedCortexLogic";
import {
  formatCooldownRemaining,
  isAccountInCooldown,
} from "../utils/v52FeaturesLogic";
import { AccountAvatar } from "./AccountAvatar";
import { MemoryBudgetBar } from "./MemoryBudgetBar";

interface AccountManagerViewProps {
  accounts: MuseAccount[];
  bridges: BridgeChannel[];
  sharedCortex: SharedCortexState;
  onOpenInBrowserTab: (accountId: string) => void;
  onOpenInWorkspace: (accountId: string) => void;
  onOpenAddModal: () => void;
  onOpenEditModal: (account: MuseAccount) => void;
  onToggleStatus: (accountId: string) => void;
  onClearAccountCooldown?: (accountId: string) => void;
  onDeleteAccount: (accountId: string) => void;
  onJumpToBridges: () => void;
  onJumpToCortex: () => void;
}

export function AccountManagerView({
  accounts,
  bridges,
  sharedCortex,
  onOpenInBrowserTab,
  onOpenInWorkspace,
  onOpenAddModal,
  onOpenEditModal,
  onToggleStatus,
  onClearAccountCooldown,
  onDeleteAccount,
  onJumpToBridges,
  onJumpToCortex,
}: AccountManagerViewProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<AccountFilter>("all");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const summary = computeWorkspaceSummary(accounts, bridges);
  const filtered = filterAccounts(accounts, bridges, searchQuery, statusFilter);

  const filterOptions: Array<{ key: AccountFilter; label: string }> = [
    { key: "all", label: `Semua (${summary.totalAccounts})` },
    { key: "active", label: `Aktif (${summary.activeAccounts})` },
    { key: "bridged", label: `Terhubung Bridge (${summary.bridgedAccounts})` },
    {
      key: "paused",
      label: `Dijeda (${summary.totalAccounts - summary.activeAccounts})`,
    },
  ];

  const handleCopyBootstrap = async (acc: MuseAccount) => {
    const packet = buildMuseWebBootstrapMarkdown(acc, sharedCortex);
    const copied = await copyTextSafely(packet);
    if (copied) {
      setCopiedId(acc.id);
      setTimeout(() => setCopiedId(null), 2500);
    }
  };

  return (
    <div className="space-y-6">
      {/* Structured 4-Metric KPI Strip (Single Elevation, Hairline Dividers, Tabular Numerals) */}
      <section
        aria-label="Ringkasan telemetri kontainer akun"
        className="grid grid-cols-2 lg:grid-cols-4 bg-zinc-900/75 border border-white/10 rounded-xl divide-y lg:divide-y-0 sm:divide-x divide-white/10"
      >
        <div className="p-4 sm:p-5">
          <span className="text-xs text-zinc-400 block">
            Total Kontainer Akun
          </span>
          <span className="mt-1 text-2xl font-semibold text-zinc-100 font-mono tabular-nums block">
            {summary.totalAccounts}
          </span>
          <span className="mt-1 text-xs text-zinc-500 block">
            Isolasi cookie & sesi per CTR-XX
          </span>
        </div>

        <div className="p-4 sm:p-5">
          <span className="text-xs text-zinc-400 block">Sesi Siap Aktif</span>
          <span className="mt-1 text-2xl font-semibold text-emerald-400 font-mono tabular-nums block">
            {summary.activeAccounts}
          </span>
          <span className="mt-1 text-xs text-zinc-500 block">
            Siap menerima instruksi paralel
          </span>
        </div>

        <div className="p-4 sm:p-5">
          <span className="text-xs text-zinc-400 block">
            Kapsul Pola Proyek
          </span>
          <span className="mt-1 text-2xl font-semibold text-indigo-400 font-mono tabular-nums block">
            {sharedCortex.projectCapsules.length}
          </span>
          <span className="mt-1 text-xs text-zinc-500 block">
            {sharedCortex.episodicBus.length} keputusan di Episodic Bus
          </span>
        </div>

        <div className="p-4 sm:p-5">
          <span className="text-xs text-zinc-400 block">
            Pertukaran & Jembatan
          </span>
          <span className="mt-1 text-2xl font-semibold text-cyan-400 font-mono tabular-nums block">
            {summary.totalMessages}
          </span>
          <span className="mt-1 text-xs text-zinc-500 block">
            {summary.totalBridges} kanal Muse Chat aktif
          </span>
        </div>
      </section>

      {/* Search & Segmented Filter Toolbar */}
      <section className="bg-zinc-900/75 border border-white/10 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <label htmlFor="account-search-input" className="sr-only">
            Cari akun Muse AI
          </label>
          <input
            id="account-search-input"
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari nama akun, @handle, email, atau CTR-XX..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-zinc-950 border border-white/10 rounded-lg text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Filter daftar akun Muse AI"
            className="inline-flex flex-wrap items-center gap-1 p-1 bg-zinc-950 border border-white/10 rounded-lg"
          >
            {filterOptions.map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setStatusFilter(opt.key)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                  statusFilter === opt.key
                    ? "bg-indigo-600 text-white"
                    : "text-zinc-400 hover:text-zinc-100"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Bento Telemetry Account Cards */}
      {filtered.length === 0 ? (
        <section className="bg-zinc-900/75 border border-white/10 rounded-xl p-10 text-center">
          <h3 className="text-sm font-semibold text-zinc-100">
            Tidak Ada Kontainer Akun yang Cocok
          </h3>
          <p className="mt-1 text-xs text-zinc-400 max-w-sm mx-auto">
            {accounts.length === 0
              ? "Daftar kontainer akun masih kosong. Tambahkan akun Muse AI baru dengan pewarisan otomatis pola proyek."
              : "Ubah kata kunci pencarian atau reset filter status untuk melihat seluruh kontainer akun."}
          </p>
          <div className="mt-4 flex items-center justify-center gap-2">
            {accounts.length > 0 ? (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setStatusFilter("all");
                }}
                className="px-4 py-2 text-xs font-medium text-zinc-200 bg-zinc-800 hover:bg-zinc-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Reset Pencarian & Filter
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenAddModal}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Tambah Akun Baru
              </button>
            )}
          </div>
        </section>
      ) : (
        <section
          aria-label="Kartu Bento Kontainer Akun"
          className="grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch"
        >
          {filtered.map((acc) => {
            const accent = getAccentThemeClasses(acc.accentColor);
            const connectedBridges = bridges.filter((b) =>
              b.participantIds.includes(acc.id)
            );
            const bridged = isAccountInAnyBridge(acc.id, bridges);
            const subscribedCapsules = sharedCortex.projectCapsules.filter(
              (cap) => (acc.subscribedCapsuleIds ?? []).includes(cap.id)
            );
            const inCooldown = isAccountInCooldown(acc);
            const cooldownRem = formatCooldownRemaining(acc.cooldownUntilMs);

            return (
              <article
                key={acc.id}
                className="bg-zinc-900/75 border border-white/10 rounded-xl overflow-hidden flex flex-col justify-between"
              >
                <div>
                  {/* 2px Top Container Accent Signature */}
                  <div className={`h-0.5 w-full ${accent.topAccentBar}`} />

                  <div className="p-5 space-y-4">
                    {/* Card Header: Identity + Status */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <AccountAvatar
                          name={acc.name}
                          avatarUrl={acc.avatarUrl}
                          accentColor={acc.accentColor}
                          size="lg"
                        />
                        <div className="min-w-0">
                          <h3 className="text-base font-semibold text-zinc-100 truncate">
                            {acc.name}
                          </h3>
                          {/* Zero-Pill Unboxed Metadata Line */}
                          <div className="flex flex-wrap items-center gap-1.5 text-xs text-zinc-400 mt-0.5">
                            <span className={`font-mono tabular-nums ${accent.text}`}>
                              {acc.containerId}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono text-zinc-300">
                              {acc.handle}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="truncate max-w-[180px]">
                              {acc.role}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 text-xs shrink-0">
                        {inCooldown ? (
                          <span className="inline-flex items-center gap-1 text-amber-300 font-mono tabular-nums font-medium">
                            <Clock className="w-3.5 h-3.5" />
                            Cooldown ({cooldownRem})
                          </span>
                        ) : acc.status === "active" ? (
                          <span className="inline-flex items-center gap-1 text-emerald-400 font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Aktif
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-amber-400 font-medium">
                            <PauseCircle className="w-3.5 h-3.5" />
                            Dijeda
                          </span>
                        )}
                      </div>
                    </div>

                    {inCooldown && (
                      <div className="px-3 py-2 bg-amber-500/10 border border-amber-400/25 rounded-lg flex flex-wrap items-center justify-between gap-2 text-xs text-amber-200">
                        <span className="truncate">
                          {acc.cooldownReason || "Menunggu reset limit kuota"} (sisa{" "}
                          {cooldownRem})
                        </span>
                        {onClearAccountCooldown && (
                          <button
                            type="button"
                            onClick={() => onClearAccountCooldown(acc.id)}
                            className="font-medium text-amber-100 underline hover:text-white shrink-0"
                          >
                            Akhiri Cooldown
                          </button>
                        )}
                      </div>
                    )}

                    {/* Email, Last Active & Bridge Telemetry Line */}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400 pt-2 border-t border-white/10">
                      <span className="truncate">{acc.email}</span>
                      <div className="flex items-center gap-2 font-mono tabular-nums shrink-0">
                        <span>{acc.messages.length} pesan</span>
                        <span aria-hidden="true">·</span>
                        {bridged ? (
                          <button
                            type="button"
                            onClick={onJumpToBridges}
                            className="inline-flex items-center gap-1 text-indigo-300 hover:underline"
                          >
                            <Link2 className="w-3 h-3" />
                            {connectedBridges.length} bridge
                          </button>
                        ) : (
                          <span className="text-zinc-500">Mandiri</span>
                        )}
                        <span aria-hidden="true">·</span>
                        <span className="text-zinc-500">{acc.lastActiveAt}</span>
                      </div>
                    </div>

                    {/* Cortex Inheritance Summary & Segmented Memory Budget Bar */}
                    <div className="p-3.5 bg-zinc-950/70 border border-white/10 rounded-lg space-y-2.5">
                      <MemoryBudgetBar
                        account={acc}
                        cortexState={sharedCortex}
                        compact
                      />

                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-400 pt-1">
                        <span>
                          {acc.inheritGlobalDna !== false
                            ? "Global DNA Aktif"
                            : "Global DNA Nonaktif"}
                        </span>
                        <span aria-hidden="true">·</span>
                        {subscribedCapsules.length > 0 ? (
                          <button
                            type="button"
                            onClick={onJumpToCortex}
                            className="text-emerald-300 hover:underline text-left truncate max-w-[290px]"
                          >
                            {subscribedCapsules.length} Kapsul:{" "}
                            {subscribedCapsules.map((c) => c.slug).join(", ")}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={onJumpToCortex}
                            className="text-zinc-500 hover:text-zinc-300 underline"
                          >
                            Hubungkan Kapsul Proyek
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Card Footer Actions */}
                <div className="px-5 py-3 bg-zinc-950/50 border-t border-white/10 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onOpenInBrowserTab(acc.id)}
                      aria-label={`Buka tab web muse.ai untuk ${acc.name}`}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      <Globe className="w-3.5 h-3.5" />
                      Tab Web
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenInWorkspace(acc.id)}
                      aria-label={`Buka sesi ${acc.name} di Ruang Kerja`}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-zinc-200 bg-zinc-800 hover:bg-zinc-700 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Konsol Sesi
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleCopyBootstrap(acc)}
                      aria-label={`Salin paket bootstrap Markdown untuk ${acc.name}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-zinc-300 hover:text-white bg-zinc-800/70 hover:bg-zinc-700 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      {copiedId === acc.id ? "Tersalin" : "Bootstrap .md"}
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onToggleStatus(acc.id)}
                      aria-label={`${
                        acc.status === "active" ? "Jeda" : "Aktifkan"
                      } akun ${acc.name}`}
                      className="px-2.5 py-1.5 text-xs font-medium text-zinc-300 hover:text-white hover:bg-zinc-800 rounded-md transition-colors whitespace-nowrap shrink-0"
                    >
                      {acc.status === "active" ? "Jeda" : "Aktifkan"}
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenEditModal(acc)}
                      aria-label={`Edit akun ${acc.name}`}
                      className="p-1.5 text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 rounded-md transition-colors"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteAccount(acc.id)}
                      aria-label={`Hapus akun ${acc.name}`}
                      className="p-1.5 text-zinc-400 hover:text-rose-400 hover:bg-rose-500/10 rounded-md transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </section>
      )}
    </div>
  );
}
