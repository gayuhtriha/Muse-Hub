import { useRef, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import {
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

interface OperatorNotesViewProps {
  notes: OperatorNote[];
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
  onExportWorkspaceJson: () => void;
  onImportWorkspaceJson: (rawJsonText: string) => string | undefined;
}

function triggerTextDownload(filename: string, content: string, mimeType: string) {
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
  selectedNoteId,
  onSelectNote,
  onCreateNote,
  onUpdateNote,
  onTogglePin,
  onDeleteNote,
  onAddChecklistItem,
  onToggleChecklistItem,
  onRemoveChecklistItem,
  onExportWorkspaceJson,
  onImportWorkspaceJson,
}: OperatorNotesViewProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<"all" | NoteCategory>("all");
  const [onlyPinned, setOnlyPinned] = useState(false);

  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [newChecklistText, setNewChecklistText] = useState("");
  const [statusFeedback, setStatusFeedback] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const visibleNotes = filterAndSortNotes(
    notes,
    searchQuery,
    categoryFilter,
    onlyPinned
  );

  const activeNote =
    notes.find((n) => n.id === selectedNoteId) ?? visibleNotes[0] ?? notes[0] ?? null;

  const showToast = (msg: string) => {
    setStatusFeedback(msg);
    setTimeout(() => setStatusFeedback(null), 3500);
  };

  const handleCopyMarkdown = async () => {
    if (!activeNote || !navigator.clipboard) return;
    await navigator.clipboard.writeText(formatSingleNoteMarkdown(activeNote));
    showToast(`Catatan "${activeNote.title}" disalin dalam format Markdown.`);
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
      const err = onImportWorkspaceJson(rawText);
      if (err) {
        setImportError(err);
      } else {
        setImportError(null);
        showToast("Cadangan ruang kerja & catatan berhasil dipulihkan.");
      }
    } catch {
      setImportError("Gagal membaca file cadangan JSON.");
    }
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
      <section className="bg-white border border-slate-200 rounded-xl px-4 py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-slate-900">
            Catatan & Ide Pribadi Operator (Lokal — Di Luar Konteks AI)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Seluruh ide, daftar tindak lanjut, dan draf di halaman ini disimpan mandiri di perangkat Anda dan tidak pernah dikirim ke memori akun Muse AI mana pun.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleDownloadAllMd}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Unduh Semua (.md)
          </button>

          <button
            type="button"
            onClick={onExportWorkspaceJson}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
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
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <FileUp className="w-3.5 h-3.5" />
            Impor JSON
          </button>

          <button
            type="button"
            onClick={() => setCreateModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Catatan Baru
          </button>
        </div>
      </section>

      {statusFeedback && (
        <div
          role="status"
          className="px-4 py-2.5 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-900 flex items-center justify-between gap-2"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            {statusFeedback}
          </span>
          <button
            type="button"
            onClick={() => setStatusFeedback(null)}
            className="font-medium text-emerald-800 whitespace-nowrap shrink-0"
          >
            Tutup
          </button>
        </div>
      )}

      {importError && (
        <div
          role="alert"
          className="px-4 py-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-900 flex items-center justify-between gap-2"
        >
          <span>{importError}</span>
          <button
            type="button"
            onClick={() => setImportError(null)}
            className="font-medium text-red-800 whitespace-nowrap shrink-0"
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
          className="lg:col-span-4 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col min-h-[600px]"
        >
          <div className="p-3.5 border-b border-slate-200 space-y-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <label htmlFor="operator-notes-search" className="sr-only">
                Cari catatan atau ide
              </label>
              <input
                id="operator-notes-search"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari judul, isi, #tag, atau tugas..."
                className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {categoryButtons.map((btn) => (
                <button
                  key={btn.key}
                  type="button"
                  onClick={() => setCategoryFilter(btn.key)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                    categoryFilter === btn.key
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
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
                    ? "bg-slate-900 text-white"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Pin className="w-3 h-3" />
                Disematkan
              </button>
            </div>
          </div>

          {visibleNotes.length === 0 ? (
            <div className="p-8 text-center space-y-3 my-auto">
              <p className="text-sm font-medium text-slate-900">
                {notes.length === 0
                  ? "Belum Ada Catatan Tersimpan"
                  : "Tidak Ada Catatan yang Cocok"}
              </p>
              <p className="text-xs text-slate-500 leading-relaxed">
                {notes.length === 0
                  ? "Buat catatan pertama Anda untuk menyimpan ide, agenda rapat, atau daftar periksa pribadi."
                  : "Ubah filter kategori atau kata kunci pencarian untuk menampilkan catatan lainnya."}
              </p>
              {notes.length === 0 ? (
                <button
                  type="button"
                  onClick={() => setCreateModalOpen(true)}
                  className="px-3.5 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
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
                  className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  Reset Filter Catatan
                </button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-slate-200 overflow-y-auto flex-1">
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
                        ? "bg-blue-50/70"
                        : "bg-white hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span
                        className={`text-sm font-semibold leading-snug line-clamp-1 ${
                          isSelected ? "text-blue-950" : "text-slate-900"
                        }`}
                      >
                        {note.title}
                      </span>
                      {note.pinned && (
                        <Pin
                          aria-label="Catatan disematkan"
                          className="w-3.5 h-3.5 text-blue-600 shrink-0 mt-0.5"
                        />
                      )}
                    </div>

                    <p className="mt-1 text-xs text-slate-600 line-clamp-2 leading-relaxed">
                      {note.content || "Belum ada uraian teks..."}
                    </p>

                    {/* Zero-Pill Unboxed Metadata Line */}
                    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                      <span className="text-slate-700 font-medium">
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
          className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col min-h-[600px]"
        >
          {!activeNote || !activeMetrics ? (
            <div className="flex-1 flex flex-col items-center justify-center p-10 text-center">
              <h3 className="text-base font-semibold text-slate-900">
                Pilih atau Buat Catatan Baru
              </h3>
              <p className="mt-1.5 text-sm text-slate-500 max-w-md">
                Simpan ide produk, poin rapat, dan daftar tindak lanjut harian di satu tempat yang bersih tanpa tercampur dengan percakapan AI.
              </p>
              <button
                type="button"
                onClick={() => setCreateModalOpen(true)}
                className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Buat Catatan Baru
              </button>
            </div>
          ) : (
            <div className="flex-1 flex flex-col">
              {/* Editor Top Bar */}
              <div className="p-4 border-b border-slate-200 bg-slate-50/60 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <span className="font-mono tabular-nums">
                      Diperbarui {activeNote.updatedAt}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {activeMetrics.wordCount} kata ({activeMetrics.charCount} karakter)
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onTogglePin(activeNote.id)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                        activeNote.pinned
                          ? "bg-blue-50 text-blue-800 border border-blue-200"
                          : "text-slate-700 bg-white border border-slate-200 hover:bg-slate-100"
                      }`}
                    >
                      <Pin className="w-3.5 h-3.5" />
                      {activeNote.pinned ? "Disematkan" : "Sematkan"}
                    </button>

                    <button
                      type="button"
                      onClick={handleCopyMarkdown}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      Salin
                    </button>

                    <button
                      type="button"
                      onClick={handleDownloadSingleMd}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Unduh .md
                    </button>

                    <button
                      type="button"
                      onClick={() => onDeleteNote(activeNote.id)}
                      aria-label={`Hapus catatan ${activeNote.title}`}
                      className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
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
                      className="w-full text-lg font-semibold text-slate-900 bg-transparent border-0 border-b border-transparent focus:border-blue-600 focus:outline-none pb-1"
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
                        className="w-full px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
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
                        placeholder="Tag dipisahkan koma (contoh: strategi, q4, klien)"
                        className="w-full px-3 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                  </div>
                </div>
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
                  className="w-full flex-1 min-h-[220px] text-sm leading-relaxed text-slate-800 bg-transparent resize-y focus:outline-none"
                />
              </div>

              {/* Action Checklist Section */}
              <div className="p-4 border-t border-slate-200 bg-slate-50/40 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-slate-900">
                    Daftar Tindak Lanjut & Checklist Ide
                  </h3>
                  <span className="text-xs font-mono tabular-nums text-slate-500">
                    {activeMetrics.completedTasks}/{activeMetrics.totalTasks} selesai
                  </span>
                </div>

                {activeNote.checklist.length > 0 && (
                  <div className="space-y-1.5">
                    {activeNote.checklist.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-2 py-1 px-2.5 bg-white border border-slate-200/80 rounded-lg"
                      >
                        <label className="flex items-center gap-2.5 text-xs text-slate-800 cursor-pointer min-w-0 flex-1">
                          <input
                            type="checkbox"
                            checked={item.done}
                            onChange={() =>
                              onToggleChecklistItem(activeNote.id, item.id)
                            }
                            className="rounded border-slate-300 text-blue-600 focus:ring-blue-600 shrink-0"
                          />
                          <span
                            className={`truncate ${
                              item.done ? "line-through text-slate-400" : ""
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
                          className="p-1 text-slate-400 hover:text-red-600 rounded shrink-0"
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
                    className="flex-1 min-w-0 px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <button
                    type="submit"
                    disabled={!newChecklistText.trim()}
                    className="px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-40"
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 overflow-y-auto"
    >
      <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-4 my-8">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2
              id="create-note-dialog-title"
              className="text-base font-semibold text-slate-900"
            >
              Buat Catatan & Ide Baru
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Tersimpan lokal di perangkat Anda, sepenuhnya terpisah dari konteks akun Muse AI.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog catatan baru"
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="space-y-3.5">
          <div>
            <label
              htmlFor="new-note-title"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Judul Catatan
            </label>
            <input
              id="new-note-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Contoh: Ide Bundel Layanan Klien Kuartal Depan"
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="new-note-category"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Kategori
              </label>
              <select
                id="new-note-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as NoteCategory)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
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
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Tag (Opsional)
              </label>
              <input
                id="new-note-tags"
                type="text"
                value={tagsRaw}
                onChange={(e) => setTagsRaw(e.target.value)}
                placeholder="produk, riset, pribadi"
                className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="new-note-content"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Isi Catatan / Uraian Ide
            </label>
            <textarea
              id="new-note-content"
              rows={4}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Catat poin utama ide, inspirasi, atau pengingat di sini..."
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          {formError && (
            <p role="alert" className="text-xs text-red-600">
              {formError}
            </p>
          )}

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
              Simpan Catatan
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
