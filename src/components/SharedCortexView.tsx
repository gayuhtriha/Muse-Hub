import { useState } from "react";
import type { FormEvent } from "react";
import {
  CheckCircle2,
  Copy,
  Cpu,
  Download,
  Layers,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import type { MuseAccount } from "../utils/museWorkspaceLogic";
import type {
  AccentColorKey,
  NewProjectCapsuleInput,
  ProjectCapsule,
  SharedCortexState,
} from "../utils/sharedCortexLogic";
import {
  ACCENT_COLOR_OPTIONS,
  MAX_EPISODIC_ENTRIES,
  MAX_GLOBAL_DNA_CHARS,
  MAX_PROJECT_CAPSULE_CHARS,
  buildDeterministicHandoffBundle,
  buildMuseWebBootstrapMarkdown,
  clampCapsuleFields,
  copyTextSafely,
  getAccentThemeClasses,
  getCapsuleContentLength,
  normalizeCapsuleSlug,
  validateProjectCapsuleInput,
} from "../utils/sharedCortexLogic";
import { AccountAvatar } from "./AccountAvatar";
import { MemoryBudgetBar } from "./MemoryBudgetBar";

interface SharedCortexViewProps {
  accounts: MuseAccount[];
  sharedCortex: SharedCortexState;
  onSaveGlobalDna: (nextDna: string) => void;
  onCreateCapsule: (
    input: NewProjectCapsuleInput,
    subscribeAccountIds: string[]
  ) => void;
  onUpdateCapsule: (capsuleId: string, updated: Partial<ProjectCapsule>) => void;
  onDeleteCapsule: (capsuleId: string) => void;
  onToggleAccountCapsuleSubscription: (
    accountId: string,
    capsuleId: string
  ) => void;
  onToggleAccountGlobalDna: (accountId: string) => void;
  onAppendManualEpisodicEntry: (
    accountId: string,
    projectId: string | undefined,
    decisionSummary: string
  ) => void;
  onClearEpisodicBus: () => void;
}

export function SharedCortexView({
  accounts,
  sharedCortex,
  onSaveGlobalDna,
  onCreateCapsule,
  onUpdateCapsule,
  onDeleteCapsule,
  onToggleAccountCapsuleSubscription,
  onToggleAccountGlobalDna,
  onAppendManualEpisodicEntry,
  onClearEpisodicBus,
}: SharedCortexViewProps) {
  const [dnaDraft, setDnaDraft] = useState(sharedCortex.globalEngineeringDna);
  const [selectedCapsuleId, setSelectedCapsuleId] = useState<string>(
    sharedCortex.projectCapsules[0]?.id ?? ""
  );
  const [previewAccountId, setPreviewAccountId] = useState<string>(
    accounts[0]?.id ?? ""
  );
  const [createCapsuleOpen, setCreateCapsuleOpen] = useState(false);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  // Manual Episodic Entry Form
  const [epAccountId, setEpAccountId] = useState<string>(accounts[0]?.id ?? "");
  const [epSummary, setEpSummary] = useState("");

  const activeCapsule =
    sharedCortex.projectCapsules.find((c) => c.id === selectedCapsuleId) ??
    sharedCortex.projectCapsules[0] ??
    null;

  const previewAccount =
    accounts.find((a) => a.id === previewAccountId) ?? accounts[0] ?? null;

  const notify = (msg: string) => {
    setStatusBanner(msg);
    setTimeout(() => setStatusBanner(null), 3500);
  };

  const handleDnaSubmit = (e: FormEvent) => {
    e.preventDefault();
    onSaveGlobalDna(dnaDraft);
    notify("Global Engineering DNA berhasil diperbarui untuk seluruh akun pewaris.");
  };

  const handleManualEpisodicSubmit = (e: FormEvent) => {
    e.preventDefault();
    const targetAccId = accounts.some((a) => a.id === epAccountId)
      ? epAccountId
      : accounts[0]?.id ?? "";
    if (!targetAccId || !epSummary.trim()) return;
    onAppendManualEpisodicEntry(
      targetAccId,
      activeCapsule?.id,
      epSummary.trim()
    );
    setEpSummary("");
    notify("Keputusan teknis baru dicatat ke Episodic Bus lintas akun.");
  };

  const handleCopyPreviewBootstrap = async () => {
    if (!previewAccount) return;
    const md = buildMuseWebBootstrapMarkdown(previewAccount, sharedCortex);
    const copied = await copyTextSafely(md);
    notify(
      copied
        ? `Context Handshake Packet untuk ${previewAccount.name} (${previewAccount.containerId}) disalin.`
        : `Papan klip dibatasi browser — silakan unduh bundel berkas untuk ${previewAccount.containerId}.`
    );
  };

  const handleCopyAgentsStateBundle = async () => {
    if (!previewAccount) return;
    const bundle = buildDeterministicHandoffBundle(previewAccount, sharedCortex);
    const copied = await copyTextSafely(bundle.combinedClipboardText);
    notify(
      copied
        ? `Paket AGENTS.md + PROJECT_STATE.json (${previewAccount.containerId}) berhasil disalin.`
        : `Papan klip dibatasi browser — gunakan tombol Unduh AGENTS.md + STATE.json.`
    );
  };

  const handleDownloadAgentsStateBundle = () => {
    if (!previewAccount) return;
    const bundle = buildDeterministicHandoffBundle(previewAccount, sharedCortex);
    const cid = previewAccount.containerId.toLowerCase();
    const trigger = (filename: string, content: string, mime: string) => {
      const blob = new Blob([content], { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    };
    trigger(`AGENTS-${cid}.md`, bundle.agentsMd, "text/markdown;charset=utf-8");
    trigger(
      `PROJECT_STATE-${cid}.json`,
      bundle.projectStateJson,
      "application/json;charset=utf-8"
    );
    notify(
      `Paket AGENTS-${cid}.md & PROJECT_STATE-${cid}.json berhasil diunduh.`
    );
  };

  return (
    <div className="space-y-6">
      {/* Header Overview & Live Memory Budget Preview */}
      <section className="bg-zinc-900/75 border border-white/10 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="space-y-1 max-w-2xl">
          <h2 className="text-base font-semibold text-zinc-100">
            Shared Engineering Cortex — Memori & Pola Proyek Lintas Akun
          </h2>
          <p className="text-xs text-zinc-400 leading-relaxed">
            Pusatkan standar arsitektur global, kapsul pola proyek, dan intisari keputusan lintas kontainer agar setiap akun Muse baru langsung memahami konteks pengembangan sejak giliran pertama.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setCreateCapsuleOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Buat Kapsul Proyek Baru
          </button>
        </div>
      </section>

      {statusBanner && (
        <div
          role="status"
          className="px-4 py-2.5 bg-emerald-500/15 border border-emerald-500/30 rounded-lg text-xs text-emerald-200 flex items-center justify-between gap-2"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            {statusBanner}
          </span>
          <button
            type="button"
            onClick={() => setStatusBanner(null)}
            className="text-emerald-300 hover:text-white font-medium whitespace-nowrap shrink-0"
          >
            Tutup
          </button>
        </div>
      )}

      {/* Top Split: Global Engineering DNA (Left) + Account Memory Budget Simulator (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Global Engineering DNA Editor */}
        <section
          aria-label="Standar Global Engineering DNA"
          className="lg:col-span-7 bg-zinc-900/75 border border-white/10 rounded-xl p-5 flex flex-col justify-between space-y-4"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
                <Cpu className="w-4 h-4 text-cyan-400 shrink-0" />
                Global Engineering DNA (Standar Universal)
              </h3>
              <p className="text-xs text-zinc-400 mt-1">
                Otomatis diinjeksikan ke seluruh akun yang mengaktifkan opsi Warisi Global DNA.
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums text-zinc-400 shrink-0">
              {dnaDraft.length} / {MAX_GLOBAL_DNA_CHARS} chr
            </span>
          </div>

          <form onSubmit={handleDnaSubmit} className="space-y-3 flex-1 flex flex-col">
            <label htmlFor="global-dna-textarea" className="sr-only">
              Isi Global Engineering DNA
            </label>
            <textarea
              id="global-dna-textarea"
              rows={5}
              maxLength={MAX_GLOBAL_DNA_CHARS}
              value={dnaDraft}
              onChange={(e) => setDnaDraft(e.target.value)}
              placeholder="Tuliskan prinsip modularitas, keamanan, disiplin pengujian, dan standar arsitektur universal..."
              className="w-full flex-1 px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed bg-zinc-950/80 border border-white/10 rounded-lg text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-zinc-400">
                <span>Pewaris aktif:</span>
                {accounts.map((acc) => {
                  const inherits = acc.inheritGlobalDna !== false;
                  return (
                    <button
                      key={acc.id}
                      type="button"
                      onClick={() => onToggleAccountGlobalDna(acc.id)}
                      title={`Klik untuk ${inherits ? "menonaktifkan" : "mengaktifkan"} Global DNA pada ${acc.name}`}
                      className={`px-2 py-0.5 rounded text-[11px] font-mono transition-colors ${
                        inherits
                          ? "bg-cyan-500/15 border border-cyan-400/30 text-cyan-200"
                          : "bg-zinc-800 border border-white/5 text-zinc-500"
                      }`}
                    >
                      {acc.containerId} {inherits ? "✓" : "—"}
                    </button>
                  );
                })}
              </div>

              <button
                type="submit"
                className="px-3.5 py-1.5 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Simpan Global DNA
              </button>
            </div>
          </form>
        </section>

        {/* Effective Agent Memory Inspector & Handshake Generator */}
        <section
          aria-label="Inspektur komposisi memori akun"
          className="lg:col-span-5 bg-zinc-900/75 border border-white/10 rounded-xl p-5 flex flex-col justify-between space-y-4"
        >
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-zinc-100">
                Simulasi Anggaran Memori Akun
              </h3>
              {accounts.length > 0 && (
                <select
                  aria-label="Pilih akun untuk inspeksi anggaran memori"
                  value={previewAccount?.id ?? ""}
                  onChange={(e) => setPreviewAccountId(e.target.value)}
                  className="px-2.5 py-1 text-xs font-medium bg-zinc-950 border border-white/10 rounded-lg text-zinc-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.containerId} · {acc.name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {previewAccount ? (
              <>
                <MemoryBudgetBar
                  account={previewAccount}
                  cortexState={sharedCortex}
                />
                <div className="p-3 bg-zinc-950/80 border border-white/10 rounded-lg max-h-36 overflow-y-auto">
                  <pre className="text-[11px] font-mono text-zinc-300 whitespace-pre-wrap leading-relaxed">
                    {
                      buildMuseWebBootstrapMarkdown(previewAccount, sharedCortex).slice(
                        0,
                        560
                      )
                    }
                    ...
                  </pre>
                </div>
              </>
            ) : (
              <p className="text-xs text-zinc-500">
                Tambahkan akun terlebih dahulu untuk melihat simulasi komposisi memori.
              </p>
            )}
          </div>

          {previewAccount && (
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => void handleCopyPreviewBootstrap()}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-zinc-100 bg-zinc-800 hover:bg-zinc-700 border border-white/10 rounded-lg transition-colors whitespace-nowrap"
              >
                <Copy className="w-3.5 h-3.5" />
                Salin Paket Bootstrap Konteks ({previewAccount.containerId})
              </button>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyAgentsStateBundle()}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-cyan-200 bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/30 rounded-lg transition-colors whitespace-nowrap"
                >
                  <Copy className="w-3.5 h-3.5" />
                  Salin AGENTS.md + STATE.json
                </button>
                <button
                  type="button"
                  onClick={handleDownloadAgentsStateBundle}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-zinc-200 bg-zinc-800 hover:bg-zinc-700 border border-white/10 rounded-lg transition-colors whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Unduh AGENTS.md + STATE.json
                </button>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Middle Studio: Project Capsules Directory & Editor + Account Inheritance Map */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Left List of Project Capsules */}
        <section
          aria-label="Daftar Kapsul Pola Proyek"
          className="lg:col-span-4 bg-zinc-900/75 border border-white/10 rounded-xl overflow-hidden flex flex-col"
        >
          <div className="px-4 py-3.5 border-b border-white/10 flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
                <Layers className="w-4 h-4 text-emerald-400 shrink-0" />
                Kapsul Pola Proyek ({sharedCortex.projectCapsules.length})
              </h3>
              <p className="text-xs text-zinc-400 mt-0.5">
                Maks {MAX_PROJECT_CAPSULE_CHARS.toLocaleString("id-ID")} chr per kapsul
              </p>
            </div>
            <button
              type="button"
              onClick={() => setCreateCapsuleOpen(true)}
              className="px-2.5 py-1.5 text-xs font-medium text-zinc-200 bg-zinc-800 hover:bg-zinc-700 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              + Kapsul
            </button>
          </div>

          {sharedCortex.projectCapsules.length === 0 ? (
            <div className="p-6 text-center space-y-3 my-auto">
              <p className="text-xs text-zinc-400 leading-relaxed">
                Belum ada kapsul pola proyek. Buat kapsul baru atau ekstrak dari sesi percakapan akun.
              </p>
              <button
                type="button"
                onClick={() => setCreateCapsuleOpen(true)}
                className="px-3.5 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg"
              >
                Buat Kapsul Pertama
              </button>
            </div>
          ) : (
            <div className="divide-y divide-white/10 overflow-y-auto flex-1">
              {sharedCortex.projectCapsules.map((cap) => {
                const isSelected = activeCapsule?.id === cap.id;
                const accent = getAccentThemeClasses(cap.accentColor);
                const subscriberCount = accounts.filter((a) =>
                  (a.subscribedCapsuleIds ?? []).includes(cap.id)
                ).length;
                const charLen = getCapsuleContentLength(cap);

                return (
                  <button
                    key={cap.id}
                    type="button"
                    onClick={() => setSelectedCapsuleId(cap.id)}
                    className={`w-full text-left p-4 transition-colors ${
                      isSelected
                        ? "bg-indigo-500/10"
                        : "hover:bg-zinc-800/50"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-zinc-100 truncate">
                        {cap.name}
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-zinc-500 shrink-0">
                        {cap.updatedAt}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-400 line-clamp-2 mt-1 leading-relaxed">
                      {cap.summary || "Tanpa ringkasan"}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] font-mono tabular-nums text-zinc-500">
                      <span className={accent.text}>{cap.slug}</span>
                      <span aria-hidden="true">·</span>
                      <span>{subscriberCount} akun terhubung</span>
                      <span aria-hidden="true">·</span>
                      <span>{charLen} chr</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Right Detail Editor & Account Connection Map */}
        <section
          aria-label="Detail Kapsul Proyek dan Peta Akun"
          className="lg:col-span-8 bg-zinc-900/75 border border-white/10 rounded-xl overflow-hidden flex flex-col"
        >
          {!activeCapsule ? (
            <div className="p-10 text-center my-auto space-y-2">
              <h3 className="text-sm font-semibold text-zinc-200">
                Pilih atau Buat Kapsul Proyek
              </h3>
              <p className="text-xs text-zinc-400 max-w-md mx-auto">
                Kapsul menyimpan pola arsitektur, aturan alur kerja, dan pelajaran teknis agar akun baru tidak mengulang riset dari nol.
              </p>
            </div>
          ) : (
            <CapsuleDetailEditor
              key={activeCapsule.id}
              capsule={activeCapsule}
              accounts={accounts}
              onSave={(patch) => {
                onUpdateCapsule(activeCapsule.id, patch);
                notify(`Kapsul "${activeCapsule.name}" berhasil disimpan.`);
              }}
              onDelete={() => {
                onDeleteCapsule(activeCapsule.id);
                notify(`Kapsul "${activeCapsule.name}" telah dihapus.`);
              }}
              onToggleAccountSubscription={(accId) =>
                onToggleAccountCapsuleSubscription(accId, activeCapsule.id)
              }
            />
          )}
        </section>
      </div>

      {/* Bottom Section: Cross-Account Episodic Bus */}
      <section
        aria-label="Episodic Bus Keputusan Lintas Akun"
        className="bg-zinc-900/75 border border-white/10 rounded-xl p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-zinc-100">
              Episodic Bus — Log Keputusan Penting Lintas Akun (
              {sharedCortex.episodicBus.length}/{MAX_EPISODIC_ENTRIES})
            </h3>
            <p className="text-xs text-zinc-400 mt-0.5">
              Otomatis mencatat intisari kolaborasi dari Muse Chat Bridge dan ekstraksi sesi agar setiap kontainer selaras.
            </p>
          </div>
          {sharedCortex.episodicBus.length > 0 && (
            <button
              type="button"
              onClick={onClearEpisodicBus}
              className="px-3 py-1.5 text-xs font-medium text-zinc-400 hover:text-rose-300 bg-zinc-800/80 hover:bg-rose-500/10 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Bersihkan Episodic Bus
            </button>
          )}
        </div>

        {/* Quick Manual Decision Recorder */}
        {accounts.length > 0 && (
          <form
            onSubmit={handleManualEpisodicSubmit}
            className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
          >
            <label htmlFor="episodic-account-select" className="sr-only">
              Akun sumber keputusan
            </label>
            <select
              id="episodic-account-select"
              value={
                accounts.some((a) => a.id === epAccountId)
                  ? epAccountId
                  : accounts[0]?.id ?? ""
              }
              onChange={(e) => setEpAccountId(e.target.value)}
              className="px-3 py-2 text-xs bg-zinc-950 border border-white/10 rounded-lg text-zinc-200 focus:outline-none focus:ring-2 focus:ring-indigo-500 sm:w-52"
            >
              {accounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.containerId} · {acc.name}
                </option>
              ))}
            </select>

            <label htmlFor="episodic-summary-input" className="sr-only">
              Ringkasan keputusan teknis lintas akun
            </label>
            <input
              id="episodic-summary-input"
              type="text"
              value={epSummary}
              onChange={(e) => setEpSummary(e.target.value)}
              placeholder="Catat keputusan arsitektur atau kesepakatan baru ke Episodic Bus..."
              className="flex-1 min-w-0 px-3.5 py-2 text-xs sm:text-sm bg-zinc-950 border border-white/10 rounded-lg text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <button
              type="submit"
              disabled={!epSummary.trim()}
              className="px-4 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-40"
            >
              Catat Keputusan
            </button>
          </form>
        )}

        {sharedCortex.episodicBus.length === 0 ? (
          <p className="text-xs text-zinc-500 py-4 text-center">
            Belum ada entri keputusan di Episodic Bus.
          </p>
        ) : (
          <div className="divide-y divide-white/10 border border-white/10 rounded-lg overflow-hidden bg-zinc-950/50">
            {sharedCortex.episodicBus.map((ep) => {
              const linkedCap = sharedCortex.projectCapsules.find(
                (c) => c.id === ep.projectId
              );
              return (
                <div
                  key={ep.id}
                  className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <p className="text-zinc-200 leading-relaxed">
                    {ep.decisionSummary}
                  </p>
                  <div className="flex items-center gap-1.5 text-[11px] font-mono tabular-nums text-zinc-400 shrink-0">
                    <span className="text-indigo-300">{ep.containerId}</span>
                    <span aria-hidden="true">·</span>
                    <span>{ep.accountName}</span>
                    {linkedCap && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-emerald-300">{linkedCap.slug}</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className="text-zinc-500">{ep.timestamp}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {createCapsuleOpen && (
        <CreateCapsuleModal
          accounts={accounts}
          onClose={() => setCreateCapsuleOpen(false)}
          onCreate={(input, subIds) => {
            onCreateCapsule(input, subIds);
            setCreateCapsuleOpen(false);
            notify(`Kapsul proyek "${input.name}" berhasil ditambahkan.`);
          }}
        />
      )}
    </div>
  );
}

function CapsuleDetailEditor({
  capsule,
  accounts,
  onSave,
  onDelete,
  onToggleAccountSubscription,
}: {
  capsule: ProjectCapsule;
  accounts: MuseAccount[];
  onSave: (patch: Partial<ProjectCapsule>) => void;
  onDelete: () => void;
  onToggleAccountSubscription: (accountId: string) => void;
}) {
  const [name, setName] = useState(capsule.name);
  const [slug, setSlug] = useState(capsule.slug);
  const [accentColor, setAccentColor] = useState<AccentColorKey>(
    capsule.accentColor
  );
  const [summary, setSummary] = useState(capsule.summary);
  const [architecturePatterns, setArchitecturePatterns] = useState(
    capsule.architecturePatterns
  );
  const [workflowRules, setWorkflowRules] = useState(capsule.workflowRules);
  const [lessonsLearned, setLessonsLearned] = useState(capsule.lessonsLearned);

  const accent = getAccentThemeClasses(accentColor);
  const totalLen =
    summary.length +
    architecturePatterns.length +
    workflowRules.length +
    lessonsLearned.length;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const clamped = clampCapsuleFields({
      summary,
      architecturePatterns,
      workflowRules,
      lessonsLearned,
    });
    onSave({
      name: name.trim(),
      slug: normalizeCapsuleSlug(slug || name),
      accentColor,
      ...clamped,
    });
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col flex-1">
      <div className={`h-0.5 w-full ${accent.topAccentBar}`} />

      <div className="p-5 border-b border-white/10 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1 flex-1 min-w-[220px]">
            <label htmlFor="cap-edit-name" className="sr-only">
              Nama Kapsul Proyek
            </label>
            <input
              id="cap-edit-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full text-base font-semibold text-zinc-100 bg-transparent border-b border-transparent focus:border-indigo-400 focus:outline-none pb-0.5"
            />
            <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400 font-mono tabular-nums">
              <span>Slug:</span>
              <input
                aria-label="Slug kapsul proyek"
                type="text"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                className="px-2 py-0.5 bg-zinc-950 border border-white/10 rounded text-zinc-200 text-xs w-44"
              />
              <span aria-hidden="true">·</span>
              <span>
                {totalLen} / {MAX_PROJECT_CAPSULE_CHARS} chr
              </span>
              {capsule.sourceContainerIds.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    Sumber: {capsule.sourceContainerIds.join(", ")}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div
              role="group"
              aria-label="Warna aksen kapsul"
              className="flex items-center gap-1.5 px-2 py-1 bg-zinc-950 border border-white/10 rounded-lg"
            >
              {ACCENT_COLOR_OPTIONS.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setAccentColor(opt.key)}
                  aria-label={`Pilih aksen ${opt.label}`}
                  className={`w-4 h-4 rounded-full ${opt.swatchBg} ${
                    accentColor === opt.key
                      ? "ring-2 ring-white ring-offset-2 ring-offset-zinc-950"
                      : "opacity-60 hover:opacity-100"
                  }`}
                />
              ))}
            </div>

            <button
              type="button"
              onClick={onDelete}
              aria-label={`Hapus kapsul ${capsule.name}`}
              className="p-2 text-zinc-400 hover:text-rose-400 hover:bg-rose-500/10 rounded-lg transition-colors"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Account Subscription Connection Map */}
        <div className="pt-3 border-t border-white/10 space-y-2">
          <div className="text-xs font-medium text-zinc-300">
            Peta Akun yang Mewarisi Kapsul Ini (Klik untuk Hubungkan / Lepas):
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {accounts.map((acc) => {
              const subscribed = (acc.subscribedCapsuleIds ?? []).includes(
                capsule.id
              );
              return (
                <button
                  key={acc.id}
                  type="button"
                  onClick={() => onToggleAccountSubscription(acc.id)}
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                    subscribed
                      ? accent.softBg
                      : "bg-zinc-950/70 border-white/10 text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <AccountAvatar
                    name={acc.name}
                    avatarUrl={acc.avatarUrl}
                    accentColor={acc.accentColor}
                    size="sm"
                  />
                  <span className="font-mono">{acc.containerId}</span>
                  <span>{acc.name}</span>
                  <span className="font-mono text-[11px]">
                    {subscribed ? "Terhubung" : "Nonaktif"}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Structured Capsule Fields */}
      <div className="p-5 space-y-4 flex-1">
        <div>
          <label
            htmlFor="cap-edit-summary"
            className="block text-xs font-medium text-zinc-300 mb-1"
          >
            Ringkasan Proyek & Tujuan
          </label>
          <textarea
            id="cap-edit-summary"
            rows={2}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            className="w-full px-3 py-2 text-xs sm:text-sm bg-zinc-950/80 border border-white/10 rounded-lg text-zinc-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label
              htmlFor="cap-edit-arch"
              className="block text-xs font-medium text-zinc-300 mb-1"
            >
              Pola Arsitektur & Modularitas
            </label>
            <textarea
              id="cap-edit-arch"
              rows={4}
              value={architecturePatterns}
              onChange={(e) => setArchitecturePatterns(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-zinc-950/80 border border-white/10 rounded-lg text-zinc-100 font-mono leading-relaxed focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label
              htmlFor="cap-edit-workflow"
              className="block text-xs font-medium text-zinc-300 mb-1"
            >
              Aturan Alur Kerja & Standar Validasi
            </label>
            <textarea
              id="cap-edit-workflow"
              rows={4}
              value={workflowRules}
              onChange={(e) => setWorkflowRules(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-zinc-950/80 border border-white/10 rounded-lg text-zinc-100 font-mono leading-relaxed focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="cap-edit-lessons"
            className="block text-xs font-medium text-zinc-300 mb-1"
          >
            Pelajaran Penting & Pencegahan Regresi
          </label>
          <textarea
            id="cap-edit-lessons"
            rows={3}
            value={lessonsLearned}
            onChange={(e) => setLessonsLearned(e.target.value)}
            className="w-full px-3 py-2 text-xs bg-zinc-950/80 border border-white/10 rounded-lg text-zinc-100 font-mono leading-relaxed focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>

        <div className="flex justify-end pt-2 border-t border-white/10">
          <button
            type="submit"
            className="px-4 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            Simpan Perubahan Kapsul
          </button>
        </div>
      </div>
    </form>
  );
}

function CreateCapsuleModal({
  accounts,
  onClose,
  onCreate,
}: {
  accounts: MuseAccount[];
  onClose: () => void;
  onCreate: (
    input: NewProjectCapsuleInput,
    subscribeAccountIds: string[]
  ) => void;
}) {
  const [name, setName] = useState("");
  const [accentColor, setAccentColor] = useState<AccentColorKey>("indigo");
  const [summary, setSummary] = useState("");
  const [architecturePatterns, setArchitecturePatterns] = useState("");
  const [workflowRules, setWorkflowRules] = useState("");
  const [lessonsLearned, setLessonsLearned] = useState("");
  const [selectedAccIds, setSelectedAccIds] = useState<string[]>(
    accounts.map((a) => a.id)
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const toggleAcc = (id: string) => {
    setSelectedAccIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const payload: NewProjectCapsuleInput = {
      name,
      accentColor,
      summary,
      architecturePatterns,
      workflowRules,
      lessonsLearned,
    };
    const check = validateProjectCapsuleInput(payload);
    if (!check.valid) {
      setErrorMsg(check.error || "Lengkapi data kapsul proyek.");
      return;
    }
    setErrorMsg(null);
    onCreate(payload, selectedAccIds);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-capsule-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 overflow-y-auto"
    >
      <div className="bg-zinc-900 border border-white/15 rounded-xl max-w-lg w-full p-6 space-y-4 my-8">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2
              id="new-capsule-modal-title"
              className="text-base font-semibold text-zinc-100"
            >
              Buat Kapsul Pola Proyek Baru
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Simpan standar arsitektur dan alur kerja agar dapat langsung diwarisi oleh akun baru.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog kapsul proyek"
            className="p-1.5 text-zinc-400 hover:text-zinc-100 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="space-y-3.5">
          <div>
            <label
              htmlFor="new-cap-name"
              className="block text-xs font-medium text-zinc-300 mb-1"
            >
              Nama Kapsul Proyek *
            </label>
            <input
              id="new-cap-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: Pipeline Konten & Analitik Multi-Klien"
              className="w-full px-3 py-2 text-sm bg-zinc-950 border border-white/15 rounded-lg text-zinc-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <span className="block text-xs font-medium text-zinc-300 mb-1.5">
              Warna Identitas Kapsul
            </span>
            <div className="flex items-center gap-2">
              {ACCENT_COLOR_OPTIONS.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setAccentColor(opt.key)}
                  aria-label={`Warna ${opt.label}`}
                  className={`px-2.5 py-1 text-xs rounded-md border transition-colors ${
                    accentColor === opt.key
                      ? opt.softBg
                      : "bg-zinc-950 border-white/10 text-zinc-400"
                  }`}
                >
                  {opt.label.split(" ")[0]}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label
              htmlFor="new-cap-summary"
              className="block text-xs font-medium text-zinc-300 mb-1"
            >
              Ringkasan Pola Proyek *
            </label>
            <textarea
              id="new-cap-summary"
              rows={2}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="Tujuan utama dan cakupan teknis kapsul ini..."
              className="w-full px-3 py-2 text-xs bg-zinc-950 border border-white/15 rounded-lg text-zinc-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label
              htmlFor="new-cap-arch"
              className="block text-xs font-medium text-zinc-300 mb-1"
            >
              Pola Arsitektur (Opsional)
            </label>
            <textarea
              id="new-cap-arch"
              rows={2}
              value={architecturePatterns}
              onChange={(e) => setArchitecturePatterns(e.target.value)}
              placeholder="- Pisahkan modul murni dari komponen UI..."
              className="w-full px-3 py-2 text-xs font-mono bg-zinc-950 border border-white/15 rounded-lg text-zinc-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="new-cap-rules"
                className="block text-xs font-medium text-zinc-300 mb-1"
              >
                Aturan Kerja (Opsional)
              </label>
              <textarea
                id="new-cap-rules"
                rows={2}
                value={workflowRules}
                onChange={(e) => setWorkflowRules(e.target.value)}
                placeholder="- Validasi skema sebelum simpan..."
                className="w-full px-3 py-2 text-xs font-mono bg-zinc-950 border border-white/15 rounded-lg text-zinc-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div>
              <label
                htmlFor="new-cap-lessons"
                className="block text-xs font-medium text-zinc-300 mb-1"
              >
                Pelajaran Penting (Opsional)
              </label>
              <textarea
                id="new-cap-lessons"
                rows={2}
                value={lessonsLearned}
                onChange={(e) => setLessonsLearned(e.target.value)}
                placeholder="- Hindari mutasi langsung..."
                className="w-full px-3 py-2 text-xs font-mono bg-zinc-950 border border-white/15 rounded-lg text-zinc-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          {accounts.length > 0 && (
            <div>
              <span className="block text-xs font-medium text-zinc-300 mb-1.5">
                Wariskan Langsung ke Akun:
              </span>
              <div className="flex flex-wrap gap-1.5">
                {accounts.map((acc) => {
                  const checked = selectedAccIds.includes(acc.id);
                  return (
                    <button
                      key={acc.id}
                      type="button"
                      onClick={() => toggleAcc(acc.id)}
                      className={`px-2.5 py-1 text-xs rounded-md border font-mono transition-colors ${
                        checked
                          ? "bg-indigo-500/20 border-indigo-400/40 text-indigo-200"
                          : "bg-zinc-950 border-white/10 text-zinc-400"
                      }`}
                    >
                      {acc.containerId} · {acc.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {errorMsg && (
            <p role="alert" className="text-xs text-rose-400">
              {errorMsg}
            </p>
          )}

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
              Simpan Kapsul Proyek
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
