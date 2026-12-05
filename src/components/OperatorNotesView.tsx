import { useRef, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import {
  ArrowUpRight,
  CheckCircle2,
  Copy,
  Download,
  FileDown,
  FileUp,
  Pin,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import type {
  NewNoteInput,
  NoteCategory,
  OperatorNote,
  WorkspaceMergeSummary,
} from "../utils/operatorNotesLogic";
import {
  NOTE_CATEGORY_LABELS,
  computeNoteMetrics,
  exportNotesToMarkdown,
  filterAndSortNotes,
  formatSingleNoteMarkdown,
  parseTagsInput,
  validateNoteInput,
} from "../utils/operatorNotesLogic";
import type { ProjectCapsule } from "../utils/sharedCortexLogic";
import { copyTextSafely } from "../utils/sharedCortexLogic";

export interface BackupImportPreviewResult {
  valid: boolean;
  error?: string;
  summary?: WorkspaceMergeSummary;
  totalIncomingAccounts?: number;
  totalIncomingCapsules?: number;
  totalIncomingNotes?: number;
  totalIncomingBridges?: number;
}

interface OperatorNotesViewProps {
  notes: OperatorNote[];
  projectCapsules: ProjectCapsule[];
  selectedNoteId: string;
  onSelectNote: (noteId: string) => void;
  onCreateNote: (input: NewNoteInput) => void;
  onUpdateNote: (
    noteId: string,
    patch: Partial<Pick<OperatorNote, "title" | "content" | "category" | "tags">>
  ) => void;
  onTogglePin: (noteId: string) => void;
  onDeleteNote: (noteId: string) => void;
  onAddChecklistItem: (noteId: string, text: string) => void;
  onToggleChecklistItem: (noteId: string, itemId: string) => void;
  onRemoveChecklistItem: (noteId: string, itemId: string) => void;
  onPromoteNoteToCapsule: (
    capsuleId: string,
    noteTitle: string,
    noteContent: string
  ) => void;
  onExportWorkspaceJson: () => void;
  onPreviewWorkspaceBackup: (rawJsonText: string) => BackupImportPreviewResult;
  onApplyWorkspaceBackup: (
    rawJsonText: string,
    mode: "merge" | "replace"
  ) => { ok: boolean; message: string };
}

function triggerTextDownload(
  filename: string,
  content: string,
  mimeType: string
) {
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

export function OperatorNotesView({
  notes,
  projectCapsules,
  selectedNoteId,
  onSelectNote,
  onCreateNote,
  onUpdateNote,
  onTogglePin,
  onDeleteNote,
  onAddChecklistItem,
  onToggleChecklistItem,
  onRemoveChecklistItem,
  onPromoteNoteToCapsule,
  onExportWorkspaceJson,
  onPreviewWorkspaceBackup,
  onApplyWorkspaceBackup,
}: OperatorNotesViewProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<"all" | NoteCategory>(
    "all"
  );
  const [onlyPinned, setOnlyPinned] = useState(false);

  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [newChecklistText, setNewChecklistText] = useState("");
  const [targetCapsuleId, setTargetCapsuleId] = useState<string>(
    projectCapsules[0]?.id ?? ""
  );
  const [statusFeedback, setStatusFeedback] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [importPreviewModal, setImportPreviewModal] = useState<{
    fileName: string;
    rawJsonText: string;
    summary: WorkspaceMergeSummary;
    totalIncomingAccounts: number;
    totalIncomingCapsules: number;
    totalIncomingNotes: number;
    totalIncomingBridges: number;
  } | null>(null);
  const [selectedImportMode, setSelectedImportMode] = useState<
    "merge" | "replace"
  >("merge");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const visibleNotes = filterAndSortNotes(
    notes,
    searchQuery,
    categoryFilter,
    onlyPinned
  );

  const activeNote =
    notes.find((n) => n.id === selectedNoteId) ??
    visibleNotes[0] ??
    notes[0] ??
    null;

  const effectiveCapsuleId = projectCapsules.some(
    (c) => c.id === targetCapsuleId
  )
    ? targetCapsuleId
    : projectCapsules[0]?.id ?? "";

  const showToast = (msg: string) => {
    setStatusFeedback(msg);
    setTimeout(() => setStatusFeedback(null), 3500);
  };

  const handleCopyMarkdown = async () => {
    if (!activeNote) return;
    const copied = await copyTextSafely(formatSingleNoteMarkdown(activeNote));
    showToast(
      copied
        ? `Catatan "${activeNote.title}" disalin dalam format Markdown.`
        : `Papan klip dibatasi browser — silakan gunakan tombol Unduh .md.`
    );
  };

  const handleDownloadSingleMd = () => {
    if (!activeNote) return;
    const slug =
      activeNote.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 40) || "catatan";
    triggerTextDownload(
      `${slug}.md`,
      formatSingleNoteMarkdown(activeNote),
      "text/markdown;charset=utf-8"
    );
    showToast(`File ${slug}.md berhasil diunduh.`);
  };

  const handleDownloadAllMd = () => {
    triggerTextDownload(
      "arsip-catatan-musehub.md",
      exportNotesToMarkdown(notes),
      "text/markdown;charset=utf-8"
    );
    showToast("Seluruh arsip catatan berhasil diunduh (.md).");
  };

  const handlePromoteToCapsule = () => {
    if (!activeNote || !effectiveCapsuleId) return;
    const capsule = projectCapsules.find((c) => c.id === effectiveCapsuleId);
    onPromoteNoteToCapsule(
      effectiveCapsuleId,
      activeNote.title,
      activeNote.content
    );
    showToast(
      `Ringkasan "${activeNote.title}" berhasil dipromosikan secara manual ke kapsul "${capsule?.name ?? "Proyek"}".`
    );
  };

  const handleImportFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    if (file.size > 2 * 1024 * 1024) {
      setImportError("Ukuran file cadangan maksimal 2 MB.");
      return;
    }

    try {
      const rawText = await file.text();
      const preview = onPreviewWorkspaceBackup(rawText);
      if (!preview.valid || !preview.summary) {
        setImportError(preview.error || "File cadangan JSON tidak valid.");
        return;
      }
      setImportError(null);
      setSelectedImportMode("merge");
      setImportPreviewModal({
        fileName: file.name,
        rawJsonText: rawText,
        summary: preview.summary,
        totalIncomingAccounts: preview.totalIncomingAccounts ?? 0,
        totalIncomingCapsules: preview.totalIncomingCapsules ?? 0,
        totalIncomingNotes: preview.totalIncomingNotes ?? 0,
        totalIncomingBridges: preview.totalIncomingBridges ?? 0,
      });
    } catch {
      setImportError("Gagal membaca file cadangan JSON.");
    }
  };

  const handleConfirmImportExecution = () => {
    if (!importPreviewModal) return;
    const outcome = onApplyWorkspaceBackup(
      importPreviewModal.rawJsonText,
      selectedImportMode
    );
    setImportPreviewModal(null);
    if (!outcome.ok) {
      setImportError(outcome.message);
      return;
    }
    setImportError(null);
    showToast(outcome.message);
  };

  const handleChecklistSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!activeNote || !newChecklistText.trim()) return;
    onAddChecklistItem(activeNote.id, newChecklistText.trim());
    setNewChecklistText("");
  };

  const activeMetrics = activeNote ? computeNoteMetrics(activeNote) : null;

  const categoryButtons: Array<{ key: "all" | NoteCategory; label: string }> = [
    { key: "all", label: `Semua (${notes.length})` },
    { key: "ide", label: "Ide Produk" },
    { key: "riset", label: "Riset" },
    { key: "agenda", label: "Agenda" },
    { key: "konten", label: "Konten" },
    { key: "pribadi", label: "Pribadi" },
  ];

  return (
    <div className="space-y-4">
      {/* Header Bar: Local Non-AI Context Guarantee + Backup & Export Utilities */}
      <section className="bg-zinc-900/75 border border-white/10 rounded-xl px-4 py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-zinc-100">
            Catatan & Ide Pribadi Operator (Terisolasi dari Konteks Otomatis AI)
          </h2>
          <p className="text-xs text-zinc-400 mt-0.5">
            Seluruh ide dan draf di halaman ini tersimpan lokal di perangkat
            Anda dan tidak pernah dikirim ke endpoint{" "}
            <code className="font-mono text-zinc-300">/api/muse/*</code> secara
            otomatis.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleDownloadAllMd}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-200 bg-zinc-900 hover:bg-zinc-800 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Unduh Semua (.md)
          </button>

          <button
            type="button"
            onClick={onExportWorkspaceJson}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-200 bg-zinc-900 hover:bg-zinc-800 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <FileDown className="w-3.5 h-3.5" />
            Cadangkan JSON
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleImportFileChange}
            className="hidden"
            aria-label="Pilih file cadangan JSON ruang kerja"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-200 bg-zinc-900 hover:bg-zinc-800 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <FileUp className="w-3.5 h-3.5" />
            Impor JSON
          </button>

          <button
            type="button"
            onClick={() => setCreateModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Catatan Baru
          </button>
        </div>
      </section>

      {statusFeedback && (
        <div
          role="status"
          className="px-4 py-2.5 bg-emerald-500/10 border border-emerald-400/30 rounded-lg text-xs text-emerald-200 flex items-center justify-between gap-2"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            {statusFeedback}
          </span>
          <button
            type="button"
            onClick={() => setStatusFeedback(null)}
            className="font-medium text-emerald-300 hover:text-white whitespace-nowrap shrink-0"
          >
            Tutup
          </button>
        </div>
      )}

      {importError && (
        <div
          role="alert"
          className="px-4 py-2.5 bg-rose-500/10 border border-rose-400/30 rounded-lg text-xs text-rose-200 flex items-center justify-between gap-2"
        >
          <span>{importError}</span>
          <button
            type="button"
            onClick={() => setImportError(null)}
            className="font-medium text-rose-300 hover:text-white whitespace-nowrap shrink-0"
          >
            Tutup
          </button>
        </div>
      )}

      {/* Main Two-Column Notes Studio */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Left Column: Search, Category Filters & Note Directory */}
        <section
          aria-label="Daftar catatan pribadi"
          className="lg:col-span-4 bg-zinc-900/75 border border-white/10 rounded-xl overflow-hidden flex flex-col min-h-[600px]"
        >
          <div className="p-3.5 border-b border-white/10 space-y-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <label htmlFor="operator-notes-search" className="sr-only">
                Cari catatan atau ide
              </label>
              <input
                id="operator-notes-search"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari judul, isi, #tag, atau tugas..."
                className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm bg-zinc-950 border border-white/10 rounded-lg text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1 p-1 bg-zinc-950/80 border border-white/10 rounded-lg">
              {categoryButtons.map((btn) => (
                <button
                  key={btn.key}
                  type="button"
                  onClick={() => setCategoryFilter(btn.key)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                    categoryFilter === btn.key
                      ? "bg-zinc-800 text-zinc-100"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {btn.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setOnlyPinned((prev) => !prev)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  onlyPinned
                    ? "bg-indigo-600 text-white"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <Pin className="w-3 h-3" />
                Disematkan
              </button>
            </div>
          </div>

          {visibleNotes.length === 0 ? (
            <div className="p-8 text-center space-y-3 my-auto">
              <p className="text-sm font-medium text-zinc-100">
                {notes.length === 0
                  ? "Belum Ada Catatan Tersimpan"
                  : "Tidak Ada Catatan yang Cocok"}
              </p>
              <p className="text-xs text-zinc-400 leading-relaxed">
                {notes.length === 0
                  ? "Buat catatan pertama Anda untuk menyimpan ide, agenda rapat, atau daftar periksa pribadi."
                  : "Ubah filter kategori atau kata kunci pencarian untuk menampilkan catatan lainnya."}
              </p>
              {notes.length === 0 ? (
                <button
                  type="button"
                  onClick={() => setCreateModalOpen(true)}
                  className="px-3.5 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  Buat Catatan Pertama
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
                    setCategoryFilter("all");
                    setOnlyPinned(false);
                  }}
                  className="px-3.5 py-2 text-xs font-medium text-zinc-200 bg-zinc-800 hover:bg-zinc-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  Reset Filter Catatan
                </button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-white/10 overflow-y-auto flex-1">
              {visibleNotes.map((note) => {
                const isSelected = activeNote?.id === note.id;
                const metrics = computeNoteMetrics(note);

                return (
                  <button
                    key={note.id}
                    type="button"
                    onClick={() => onSelectNote(note.id)}
                    className={`w-full text-left p-4 transition-colors ${
                      isSelected
                        ? "bg-indigo-500/15"
                        : "bg-transparent hover:bg-zinc-800/60"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span
                        className={`text-sm font-semibold leading-snug line-clamp-1 ${
                          isSelected ? "text-indigo-200" : "text-zinc-100"
                        }`}
                      >
                        {note.title}
                      </span>
                      {note.pinned && (
                        <Pin
                          aria-label="Catatan disematkan"
                          className="w-3.5 h-3.5 text-indigo-400 shrink-0 mt-0.5"
                        />
                      )}
                    </div>

                    <p className="mt-1 text-xs text-zinc-400 line-clamp-2 leading-relaxed">
                      {note.content || "Belum ada uraian teks..."}
                    </p>

                    {/* Zero-Pill Unboxed Metadata Line */}
                    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-500">
                      <span className="text-zinc-300 font-medium">
                        {NOTE_CATEGORY_LABELS[note.category]}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {metrics.wordCount} kata
                      </span>
                      {metrics.totalTasks > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {metrics.completedTasks}/{metrics.totalTasks} tugas
                          </span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {note.updatedAt}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Right Column: Active Note Editor & Action Checklist */}
        <section
          aria-label="Editor catatan dan daftar tindak lanjut"
          className="lg:col-span-8 bg-zinc-900/75 border border-white/10 rounded-xl overflow-hidden flex flex-col min-h-[600px]"
        >
          {!activeNote || !activeMetrics ? (
            <div className="flex-1 flex flex-col items-center justify-center p-10 text-center">
              <h3 className="text-base font-semibold text-zinc-100">
                Pilih atau Buat Catatan Baru
              </h3>
              <p className="mt-1.5 text-sm text-zinc-400 max-w-md">
                Simpan ide produk, poin rapat, dan daftar tindak lanjut harian
                di satu tempat yang bersih tanpa tercampur dengan percakapan AI.
              </p>
              <button
                type="button"
                onClick={() => setCreateModalOpen(true)}
                className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Buat Catatan Baru
              </button>
            </div>
          ) : (
            <div className="flex-1 flex flex-col">
              {/* Editor Top Bar */}
              <div className="p-4 border-b border-white/10 bg-zinc-950/60 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs text-zinc-400">
                    <span className="font-mono tabular-nums">
                      Diperbarui {activeNote.updatedAt}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {activeMetrics.wordCount} kata ({activeMetrics.charCount}{" "}
                      karakter)
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onTogglePin(activeNote.id)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                        activeNote.pinned
                          ? "bg-indigo-500/15 text-indigo-200 border border-indigo-400/30"
                          : "text-zinc-200 bg-zinc-900 border border-white/10 hover:bg-zinc-800"
                      }`}
                    >
                      <Pin className="w-3.5 h-3.5" />
                      {activeNote.pinned ? "Disematkan" : "Sematkan"}
                    </button>

                    <button
                      type="button"
                      onClick={handleCopyMarkdown}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-zinc-200 bg-zinc-900 border border-white/10 hover:bg-zinc-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      Salin
                    </button>

                    <button
                      type="button"
                      onClick={handleDownloadSingleMd}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-zinc-200 bg-zinc-900 border border-white/10 hover:bg-zinc-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Unduh .md
                    </button>

                    <button
                      type="button"
                      onClick={() => onDeleteNote(activeNote.id)}
                      aria-label={`Hapus catatan ${activeNote.title}`}
                      className="p-1.5 text-zinc-400 hover:text-rose-400 hover:bg-rose-500/10 rounded-lg transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Title + Category + Tags */}
                <div className="space-y-2.5">
                  <div>
                    <label htmlFor="active-note-title" className="sr-only">
                      Judul Catatan
                    </label>
                    <input
                      id="active-note-title"
                      type="text"
                      value={activeNote.title}
                      onChange={(e) =>
                        onUpdateNote(activeNote.id, { title: e.target.value })
                      }
                      placeholder="Judul catatan..."
                      className="w-full text-lg font-semibold text-zinc-100 bg-transparent border-0 border-b border-transparent focus:border-indigo-500 focus:outline-none pb-1"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                    <div className="sm:col-span-4">
                      <label
                        htmlFor="active-note-category"
                        className="sr-only"
                      >
                        Kategori Catatan
                      </label>
                      <select
                        id="active-note-category"
                        value={activeNote.category}
                        onChange={(e) =>
                          onUpdateNote(activeNote.id, {
                            category: e.target.value as NoteCategory,
                          })
                        }
                        className="w-full px-2.5 py-1.5 text-xs font-medium bg-zinc-900 border border-white/10 rounded-lg text-zinc-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      >
                        {(
                          Object.keys(NOTE_CATEGORY_LABELS) as NoteCategory[]
                        ).map((cat) => (
                          <option key={cat} value={cat}>
                            Kategori: {NOTE_CATEGORY_LABELS[cat]}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="sm:col-span-8">
                      <label htmlFor="active-note-tags" className="sr-only">
                        Tag catatan (pisahkan dengan koma)
                      </label>
                      <input
                        id="active-note-tags"
                        type="text"
                        value={activeNote.tags.join(", ")}
                        onChange={(e) =>
                          onUpdateNote(activeNote.id, {
                            tags: parseTagsInput(e.target.value),
                          })
                        }
                        placeholder="Tag dipisahkan koma (contoh: strategi, q4, arsitektur)"
                        className="w-full px-3 py-1.5 text-xs font-mono bg-zinc-900 border border-white/10 rounded-lg text-zinc-200 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                  </div>
                </div>

                {/* Manual One-Way Promotion to Project Capsule (Explicit Operator Action Only) */}
                {projectCapsules.length > 0 && (
                  <div className="pt-2.5 border-t border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <span className="text-xs text-zinc-400">
                      Promosi manual satu arah ke Cortex (tanpa koneksi otomatis
                      API):
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <label
                        htmlFor="promote-capsule-select"
                        className="sr-only"
                      >
                        Pilih Kapsul Proyek Tujuan
                      </label>
                      <select
                        id="promote-capsule-select"
                        value={effectiveCapsuleId}
                        onChange={(e) => setTargetCapsuleId(e.target.value)}
                        className="px-2.5 py-1.5 text-xs bg-zinc-900 border border-white/10 rounded-lg text-zinc-200 focus:outline-none focus:ring-2 focus:ring-indigo-500 max-w-[210px] truncate"
                      >
                        {projectCapsules.map((cap) => (
                          <option key={cap.id} value={cap.id}>
                            {cap.name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={!activeNote.content.trim()}
                        onClick={handlePromoteToCapsule}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-200 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/30 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-40"
                      >
                        <ArrowUpRight className="w-3.5 h-3.5" />
                        Kirim Ringkasan ke Kapsul Proyek
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Body Textarea */}
              <div className="p-4 flex-1 flex flex-col">
                <label htmlFor="active-note-body" className="sr-only">
                  Isi Catatan Pribadi
                </label>
                <textarea
                  id="active-note-body"
                  rows={10}
                  value={activeNote.content}
                  onChange={(e) =>
                    onUpdateNote(activeNote.id, { content: e.target.value })
                  }
                  placeholder="Tulis ide bebas, hasil rapat, poin negosiasi, atau catatan harian Anda di sini..."
                  className="w-full flex-1 min-h-[220px] text-sm leading-relaxed text-zinc-200 placeholder:text-zinc-500 bg-transparent resize-y focus:outline-none"
                />
              </div>

              {/* Action Checklist Section */}
              <div className="p-4 border-t border-white/10 bg-zinc-950/60 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-zinc-200">
                    Daftar Tindak Lanjut & Checklist Ide
                  </h3>
                  <span className="text-xs font-mono tabular-nums text-zinc-400">
                    {activeMetrics.completedTasks}/{activeMetrics.totalTasks}{" "}
                    selesai
                  </span>
                </div>

                {activeNote.checklist.length > 0 && (
                  <div className="space-y-1.5">
                    {activeNote.checklist.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-2 py-1.5 px-2.5 bg-zinc-900 border border-white/10 rounded-lg"
                      >
                        <label className="flex items-center gap-2.5 text-xs text-zinc-200 cursor-pointer min-w-0 flex-1">
                          <input
                            type="checkbox"
                            checked={item.done}
                            onChange={() =>
                              onToggleChecklistItem(activeNote.id, item.id)
                            }
                            className="rounded border-white/20 bg-zinc-950 text-indigo-500 focus:ring-indigo-500 shrink-0"
                          />
                          <span
                            className={`truncate ${
                              item.done ? "line-through text-zinc-500" : ""
                            }`}
                          >
                            {item.text}
                          </span>
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            onRemoveChecklistItem(activeNote.id, item.id)
                          }
                          aria-label={`Hapus item checklist ${item.text}`}
                          className="p-1 text-zinc-500 hover:text-rose-400 rounded shrink-0"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <form
                  onSubmit={handleChecklistSubmit}
                  className="flex items-center gap-2"
                >
                  <label htmlFor="new-checklist-item-input" className="sr-only">
                    Tambah item daftar tindak lanjut
                  </label>
                  <input
                    id="new-checklist-item-input"
                    type="text"
                    value={newChecklistText}
                    onChange={(e) => setNewChecklistText(e.target.value)}
                    placeholder="Tambahkan poin tindak lanjut baru..."
                    className="flex-1 min-w-0 px-3 py-1.5 text-xs bg-zinc-900 border border-white/10 rounded-lg text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <button
                    type="submit"
                    disabled={!newChecklistText.trim()}
                    className="px-3 py-1.5 text-xs font-medium text-zinc-200 bg-zinc-800 border border-white/10 hover:bg-zinc-700 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-40"
                  >
                    Tambah Item
                  </button>
                </form>
              </div>
            </div>
          )}
        </section>
      </div>

      {createModalOpen && (
        <CreateNoteModal
          onClose={() => setCreateModalOpen(false)}
          onCreate={(input) => {
            onCreateNote(input);
            setCreateModalOpen(false);
          }}
        />
      )}

      {importPreviewModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="backup-import-preview-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 overflow-y-auto"
        >
          <div className="bg-zinc-900 border border-white/10 rounded-xl max-w-xl w-full p-6 space-y-5 my-8">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2
                  id="backup-import-preview-title"
                  className="text-base font-semibold text-zinc-100"
                >
                  Pratinjau Impor Cadangan JSON
                </h2>
                <p className="text-xs text-zinc-400 mt-1">
                  Berkas dipilih:{" "}
                  <span className="font-mono text-zinc-200">
                    {importPreviewModal.fileName}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setImportPreviewModal(null)}
                aria-label="Tutup dialog pratinjau impor"
                className="p-1.5 text-zinc-400 hover:text-zinc-100 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="border-t border-b border-white/10 py-3.5 space-y-2 text-xs">
              <div className="font-semibold text-zinc-200">
                Ringkasan Pratinjau Penggabungan (Smart Upsert)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-zinc-300">
                <div className="flex items-center justify-between py-1 border-b border-white/5">
                  <span className="text-zinc-400">Akun baru ditambahkan</span>
                  <span className="font-mono tabular-nums text-zinc-100">
                    +{importPreviewModal.summary.addedAccounts} (dilewati{" "}
                    {importPreviewModal.summary.skippedExistingAccounts})
                  </span>
                </div>
                <div className="flex items-center justify-between py-1 border-b border-white/5">
                  <span className="text-zinc-400">Alokasi ulang CTR-XX</span>
                  <span className="font-mono tabular-nums text-zinc-100">
                    {importPreviewModal.summary.reallocatedContainers.length}
                  </span>
                </div>
                <div className="flex items-center justify-between py-1 border-b border-white/5">
                  <span className="text-zinc-400">Kapsul proyek Cortex</span>
                  <span className="font-mono tabular-nums text-zinc-100">
                    +{importPreviewModal.summary.addedCapsules} baru ·{" "}
                    {importPreviewModal.summary.updatedCapsules} diperbarui
                  </span>
                </div>
                <div className="flex items-center justify-between py-1 border-b border-white/5">
                  <span className="text-zinc-400">Catatan pribadi baru</span>
                  <span className="font-mono tabular-nums text-zinc-100">
                    +{importPreviewModal.summary.addedNotes}
                  </span>
                </div>
                <div className="flex items-center justify-between py-1 sm:col-span-2">
                  <span className="text-zinc-400">
                    Episodic Bus & Kanal Bridge baru
                  </span>
                  <span className="font-mono tabular-nums text-zinc-100">
                    +{importPreviewModal.summary.addedEpisodicEntries} entri · +
                    {importPreviewModal.summary.addedBridges} kanal
                  </span>
                </div>
              </div>

              {importPreviewModal.summary.reallocatedContainers.length > 0 && (
                <div className="pt-1.5 text-[11px] font-mono text-amber-300">
                  Penyesuaian kontainer otomatis:{" "}
                  {importPreviewModal.summary.reallocatedContainers
                    .map(
                      (r) =>
                        `${r.accountName} (${r.fromContainerId} → ${r.toContainerId})`
                    )
                    .join(", ")}
                </div>
              )}
            </div>

            <fieldset className="space-y-2.5">
              <legend className="text-xs font-semibold text-zinc-200 mb-1.5">
                Pilih Mode Pemulihan Ruang Kerja
              </legend>

              <label
                className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-colors ${
                  selectedImportMode === "merge"
                    ? "bg-indigo-500/15 border-indigo-400/40"
                    : "bg-zinc-950/70 border-white/10 hover:bg-zinc-950"
                }`}
              >
                <input
                  type="radio"
                  name="workspace-import-mode"
                  value="merge"
                  checked={selectedImportMode === "merge"}
                  onChange={() => setSelectedImportMode("merge")}
                  className="mt-0.5 text-indigo-500 bg-zinc-950 border-white/20 focus:ring-indigo-500"
                />
                <div className="space-y-0.5">
                  <div className="text-xs font-semibold text-zinc-100">
                    Gabungkan Aman (Non-Destructive Merge — Direkomendasikan)
                  </div>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    Mempertahankan seluruh akun, catatan, dan kapsul lokal Anda;
                    memperbarui kapsul yang lebih baru berdasarkan waktu serta
                    mengalokasikan ulang kontainer CTR-XX yang bentrok.
                  </p>
                </div>
              </label>

              <label
                className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-colors ${
                  selectedImportMode === "replace"
                    ? "bg-rose-500/15 border-rose-400/40"
                    : "bg-zinc-950/70 border-white/10 hover:bg-zinc-950"
                }`}
              >
                <input
                  type="radio"
                  name="workspace-import-mode"
                  value="replace"
                  checked={selectedImportMode === "replace"}
                  onChange={() => setSelectedImportMode("replace")}
                  className="mt-0.5 text-rose-500 bg-zinc-950 border-white/20 focus:ring-rose-500"
                />
                <div className="space-y-0.5">
                  <div className="text-xs font-semibold text-zinc-100">
                    Timpa Seluruh Ruang Kerja (Full Replace)
                  </div>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    Mengganti seluruh daftar akun, jembatan diskusi, Shared
                    Cortex, dan catatan saat ini dengan isi berkas cadangan
                    (<span className="font-mono tabular-nums">{importPreviewModal.totalIncomingAccounts}</span>{" "}
                    akun,{" "}
                    <span className="font-mono tabular-nums">{importPreviewModal.totalIncomingCapsules}</span>{" "}
                    kapsul,{" "}
                    <span className="font-mono tabular-nums">{importPreviewModal.totalIncomingNotes}</span>{" "}
                    catatan).
                  </p>
                </div>
              </label>
            </fieldset>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/10">
              <button
                type="button"
                onClick={() => setImportPreviewModal(null)}
                className="px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmImportExecution}
                className={`px-4 py-2 text-xs font-medium text-white rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  selectedImportMode === "merge"
                    ? "bg-indigo-600 hover:bg-indigo-500"
                    : "bg-rose-600 hover:bg-rose-500"
                }`}
              >
                {selectedImportMode === "merge"
                  ? "Jalankan Gabungkan Aman"
                  : "Timpa Seluruh Ruang Kerja"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function CreateNoteModal({
  onClose,
  onCreate,
}: {
  onClose: () => void;
  onCreate: (input: NewNoteInput) => void;
}) {
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<NoteCategory>("ide");
  const [tagsRaw, setTagsRaw] = useState("");
  const [content, setContent] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const payload: NewNoteInput = {
      title,
      content,
      category,
      tagsRaw,
    };
    const check = validateNoteInput(payload);
    if (!check.valid) {
      setFormError(check.error || "Data catatan belum lengkap.");
      return;
    }
    setFormError(null);
    onCreate(payload);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-note-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 overflow-y-auto"
    >
      <div className="bg-zinc-900 border border-white/10 rounded-xl max-w-lg w-full p-6 space-y-4 my-8">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2
              id="create-note-dialog-title"
              className="text-base font-semibold text-zinc-100"
            >
              Buat Catatan & Ide Baru
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Tersimpan lokal di perangkat Anda, sepenuhnya terpisah dari
              konteks akun Muse AI.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog catatan baru"
            className="p-1.5 text-zinc-400 hover:text-zinc-100 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="space-y-3.5">
          <div>
            <label
              htmlFor="new-note-title"
              className="block text-xs font-medium text-zinc-300 mb-1"
            >
              Judul Catatan
            </label>
            <input
              id="new-note-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Contoh: Ide Bundel Layanan Klien Kuartal Depan"
              className="w-full px-3 py-2 text-sm bg-zinc-950 border border-white/10 text-zinc-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="new-note-category"
                className="block text-xs font-medium text-zinc-300 mb-1"
              >
                Kategori
              </label>
              <select
                id="new-note-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as NoteCategory)}
                className="w-full px-3 py-2 text-sm bg-zinc-950 border border-white/10 text-zinc-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {(Object.keys(NOTE_CATEGORY_LABELS) as NoteCategory[]).map(
                  (cat) => (
                    <option key={cat} value={cat}>
                      {NOTE_CATEGORY_LABELS[cat]}
                    </option>
                  )
                )}
              </select>
            </div>

            <div>
              <label
                htmlFor="new-note-tags"
                className="block text-xs font-medium text-zinc-300 mb-1"
              >
                Tag (Opsional)
              </label>
              <input
                id="new-note-tags"
                type="text"
                value={tagsRaw}
                onChange={(e) => setTagsRaw(e.target.value)}
                placeholder="produk, riset, pribadi"
                className="w-full px-3 py-2 text-sm font-mono bg-zinc-950 border border-white/10 text-zinc-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="new-note-content"
              className="block text-xs font-medium text-zinc-300 mb-1"
            >
              Isi Catatan / Uraian Ide
            </label>
            <textarea
              id="new-note-content"
              rows={4}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Catat poin utama ide, inspirasi, atau pengingat di sini..."
              className="w-full px-3 py-2 text-sm bg-zinc-950 border border-white/10 text-zinc-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          {formError && (
            <p role="alert" className="text-xs text-rose-400">
              {formError}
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
              Simpan Catatan
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
