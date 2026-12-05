import { useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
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
import { AccountAvatar } from "./AccountAvatar";

interface AccountManagerViewProps {
  accounts: MuseAccount[];
  bridges: BridgeChannel[];
  onOpenInWorkspace: (accountId: string) => void;
  onOpenAddModal: () => void;
  onOpenEditModal: (account: MuseAccount) => void;
  onToggleStatus: (accountId: string) => void;
  onDeleteAccount: (accountId: string) => void;
  onJumpToBridges: () => void;
}

export function AccountManagerView({
  accounts,
  bridges,
  onOpenInWorkspace,
  onOpenAddModal,
  onOpenEditModal,
  onToggleStatus,
  onDeleteAccount,
  onJumpToBridges,
}: AccountManagerViewProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<AccountFilter>("all");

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

  return (
    <div className="space-y-6">
      {/* Structured KPI Summary Strip (Single Elevation, Hairline Dividers, Tabular Numerals) */}
      <section
        aria-label="Ringkasan kontainer akun Muse AI"
        className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-xl divide-y lg:divide-y-0 sm:divide-x divide-slate-200"
      >
        <div className="p-4 sm:p-5">
          <span className="text-xs text-slate-500 block">
            Total Kontainer Akun
          </span>
          <span className="mt-1 text-2xl font-semibold text-slate-900 font-mono tabular-nums block">
            {summary.totalAccounts}
          </span>
          <span className="mt-1 text-xs text-slate-500 block">
            Sesi browser terisolasi penuh
          </span>
        </div>

        <div className="p-4 sm:p-5">
          <span className="text-xs text-slate-500 block">Sesi Aktif</span>
          <span className="mt-1 text-2xl font-semibold text-emerald-700 font-mono tabular-nums block">
            {summary.activeAccounts}
          </span>
          <span className="mt-1 text-xs text-slate-500 block">
            Siap menerima instruksi paralel
          </span>
        </div>

        <div className="p-4 sm:p-5">
          <span className="text-xs text-slate-500 block">
            Jembatan Muse Chat
          </span>
          <span className="mt-1 text-2xl font-semibold text-blue-700 font-mono tabular-nums block">
            {summary.totalBridges}
          </span>
          <span className="mt-1 text-xs text-slate-500 block">
            {summary.bridgedAccounts} akun saling terhubung
          </span>
        </div>

        <div className="p-4 sm:p-5">
          <span className="text-xs text-slate-500 block">
            Total Pertukaran Pesan
          </span>
          <span className="mt-1 text-2xl font-semibold text-slate-900 font-mono tabular-nums block">
            {summary.totalMessages}
          </span>
          <span className="mt-1 text-xs text-slate-500 block">
            Lintas sesi individu & bridge
          </span>
        </div>
      </section>

      {/* Search & Filter Controls + Directory Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <label htmlFor="account-search-input" className="sr-only">
              Cari akun Muse AI
            </label>
            <input
              id="account-search-input"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama akun, @handle, email, atau ID kontainer..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Filter daftar akun Muse AI"
              className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg"
            >
              {filterOptions.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setStatusFilter(opt.key)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                    statusFilter === opt.key
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="p-10 text-center">
            <h3 className="text-sm font-semibold text-slate-900">
              Tidak Ada Akun yang Cocok
            </h3>
            <p className="mt-1 text-xs text-slate-500 max-w-sm mx-auto">
              {accounts.length === 0
                ? "Daftar kontainer akun masih kosong. Tambahkan akun Muse AI untuk mulai bekerja dalam satu aplikasi."
                : "Ubah kata kunci pencarian atau atur ulang filter status untuk melihat seluruh kontainer akun."}
            </p>
            <div className="mt-4 flex items-center justify-center gap-2">
              {accounts.length > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
                    setStatusFilter("all");
                  }}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  Reset Pencarian & Filter
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onOpenAddModal}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Tambah Akun Baru
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4 whitespace-nowrap">Akun & Peran</th>
                  <th className="py-3 px-3 whitespace-nowrap">Kontainer & Profil</th>
                  <th className="py-3 px-3 whitespace-nowrap">Status & Jembatan</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">Pesan</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">Aktif</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Tindakan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filtered.map((acc) => {
                  const connectedBridges = bridges.filter((b) =>
                    b.participantIds.includes(acc.id)
                  );
                  const bridged = isAccountInAnyBridge(acc.id, bridges);

                  return (
                    <tr
                      key={acc.id}
                      className="hover:bg-slate-50/80 transition-colors"
                    >
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2.5">
                          <AccountAvatar
                            name={acc.name}
                            avatarUrl={acc.avatarUrl}
                            size="md"
                          />
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 truncate max-w-[180px]">
                              {acc.name}
                            </div>
                            <div className="text-xs text-slate-500 flex items-center gap-1.5 mt-0.5">
                              <span className="font-mono text-slate-700 shrink-0">
                                {acc.handle}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="truncate max-w-[165px]">
                                {acc.role}
                              </span>
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-3">
                        <div className="font-mono text-xs tabular-nums text-slate-800">
                          {acc.containerId}
                        </div>
                        <div className="text-xs text-slate-500 truncate max-w-[175px] mt-0.5">
                          {acc.email}
                        </div>
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="flex items-center gap-1.5 text-xs">
                          {acc.status === "active" ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Aktif
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                              <PauseCircle className="w-3.5 h-3.5" />
                              Dijeda
                            </span>
                          )}
                          <span aria-hidden="true" className="text-slate-300">
                            ·
                          </span>
                          {bridged ? (
                            <button
                              type="button"
                              onClick={onJumpToBridges}
                              className="inline-flex items-center gap-1 text-blue-700 hover:underline whitespace-nowrap"
                            >
                              <Link2 className="w-3.5 h-3.5" />
                              <span className="tabular-nums">
                                {connectedBridges.length} bridge
                              </span>
                            </button>
                          ) : (
                            <span className="text-slate-400">Mandiri</span>
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-3 text-right font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                        {acc.messages.length}
                      </td>

                      <td className="py-3 px-3 text-right font-mono text-xs tabular-nums text-slate-500 whitespace-nowrap">
                        {acc.lastActiveAt}
                      </td>

                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => onOpenInWorkspace(acc.id)}
                            aria-label={`Buka sesi ${acc.name} di Ruang Kerja`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50 rounded-md transition-colors whitespace-nowrap shrink-0"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            Buka Sesi
                          </button>
                          <button
                            type="button"
                            onClick={() => onToggleStatus(acc.id)}
                            aria-label={`${
                              acc.status === "active" ? "Jeda" : "Aktifkan"
                            } akun ${acc.name}`}
                            className="px-2 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors whitespace-nowrap shrink-0"
                          >
                            {acc.status === "active" ? "Jeda" : "Aktifkan"}
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenEditModal(acc)}
                            aria-label={`Edit akun ${acc.name}`}
                            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteAccount(acc.id)}
                            aria-label={`Hapus akun ${acc.name}`}
                            className="p-1.5 text-slate-500 hover:text-red-600 hover:bg-red-50 rounded-md transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
