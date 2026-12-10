import { useState } from "react";
import type { FormEvent } from "react";
import { CheckCircle2, ExternalLink, Pin, Plus, X } from "lucide-react";
import type {
  NewNoteInput,
  NoteCategory,
  OperatorNote,
} from "../utils/operatorNotesLogic";
import {
  NOTE_CATEGORY_LABELS,
  validateNoteInput,
} from "../utils/operatorNotesLogic";

interface QuickScratchpadDrawerProps {
  open: boolean;
  notes: OperatorNote[];
  onClose: () => void;
  onCreateQuickNote: (input: NewNoteInput) => void;
  onAppendToExistingNote: (noteId: string, bulletText: string) => void;
  onOpenFullNotesView: (noteId?: string) => void;
}

export function QuickScratchpadDrawer({
  open,
  notes,
  onClose,
  onCreateQuickNote,
  onAppendToExistingNote,
  onOpenFullNotesView,
}: QuickScratchpadDrawerProps) {
  const [mode, setMode] = useState<"new" | "append">("new");
  const [quickTitle, setQuickTitle] = useState("");
  const [quickCategory, setQuickCategory] = useState<NoteCategory>("ide");
  const [quickBody, setQuickBody] = useState("");
  const [targetNoteId, setTargetNoteId] = useState<string>(notes[0]?.id ?? "");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedBanner, setSavedBanner] = useState<string | null>(null);

  if (!open) return null;

  const effectiveTargetId = notes.some((n) => n.id === targetNoteId)
    ? targetNoteId
    : notes[0]?.id ?? "";

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (mode === "append" && effectiveTargetId) {
      if (!quickBody.trim()) {
        setErrorMsg("Tulis poin catatan yang ingin ditambahkan.");
        return;
      }
      onAppendToExistingNote(effectiveTargetId, quickBody.trim());
      setQuickBody("");
      setSavedBanner("Poin berhasil ditambahkan ke catatan.");
      setTimeout(() => setSavedBanner(null), 3000);
      return;
    }

    const payload: NewNoteInput = {
      title: quickTitle,
      content: quickBody,
      category: quickCategory,
    };
    const check = validateNoteInput(payload);
    if (!check.valid) {
      setErrorMsg(check.error || "Isi judul atau uraian ide terlebih dahulu.");
      return;
    }

    onCreateQuickNote(payload);
    setQuickTitle("");
    setQuickBody("");
    setSavedBanner("Ide baru tersimpan di Catatan Pribadi.");
    setTimeout(() => setSavedBanner(null), 3000);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="scratchpad-drawer-title"
      className="fixed inset-0 z-50 flex justify-end p-2.5 sm:p-3"
    >
      <div
        className="fixed inset-0 liquid-modal-backdrop"
        onClick={onClose}
        aria-hidden="true"
      />

      <aside className="relative z-10 w-full max-w-md liquid-glass-modal rounded-3xl h-full flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-white/10 flex items-start justify-between gap-3">
          <div>
            <h2
              id="scratchpad-drawer-title"
              className="text-sm font-semibold text-zinc-100"
            >
              Buku Catatan Cepat (Di Luar Konteks AI)
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Catat ide mendadak sambil membuka tab web atau sesi tanpa
              berpindah halaman.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup buku catatan cepat"
            className="p-1.5 text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/70 rounded-full transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 flex-1 overflow-y-auto">
          <form
            onSubmit={handleSubmit}
            noValidate
            className="liquid-glass-panel rounded-2xl p-4 space-y-3"
          >
            <div
              role="group"
              aria-label="Mode pencatatan cepat"
              className="inline-flex items-center gap-1 p-1 liquid-segmented-track rounded-full w-full"
            >
              <button
                type="button"
                onClick={() => {
                  setMode("new");
                  setErrorMsg(null);
                }}
                className={`flex-1 py-1.5 px-3 text-xs font-medium rounded-full transition-all whitespace-nowrap ${
                  mode === "new"
                    ? "liquid-segmented-pill font-semibold"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                Ide Baru
              </button>
              <button
                type="button"
                disabled={notes.length === 0}
                onClick={() => {
                  setMode("append");
                  setErrorMsg(null);
                }}
                className={`flex-1 py-1.5 px-3 text-xs font-medium rounded-full transition-all whitespace-nowrap disabled:opacity-40 ${
                  mode === "append"
                    ? "liquid-segmented-pill font-semibold"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                Tambah ke Catatan Ada
              </button>
            </div>

            {mode === "new" ? (
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <div className="sm:col-span-7">
                  <label htmlFor="quick-note-title" className="sr-only">
                    Judul singkat ide
                  </label>
                  <input
                    id="quick-note-title"
                    type="text"
                    value={quickTitle}
                    onChange={(e) => setQuickTitle(e.target.value)}
                    placeholder="Judul singkat (opsional)..."
                    className="w-full px-3 py-1.5 text-xs bg-zinc-950/75 border border-white/10 text-zinc-100 placeholder:text-zinc-500 rounded-xl focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-5">
                  <label htmlFor="quick-note-category" className="sr-only">
                    Kategori ide
                  </label>
                  <select
                    id="quick-note-category"
                    value={quickCategory}
                    onChange={(e) =>
                      setQuickCategory(e.target.value as NoteCategory)
                    }
                    className="w-full px-2.5 py-1.5 text-xs bg-zinc-950/75 border border-white/10 text-zinc-100 rounded-xl focus:outline-none"
                  >
                    {(
                      Object.keys(NOTE_CATEGORY_LABELS) as NoteCategory[]
                    ).map((cat) => (
                      <option key={cat} value={cat}>
                        {NOTE_CATEGORY_LABELS[cat]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ) : (
              <div>
                <label
                  htmlFor="quick-append-target"
                  className="block text-xs font-medium text-zinc-300 mb-1"
                >
                  Pilih Catatan Tujuan
                </label>
                <select
                  id="quick-append-target"
                  value={effectiveTargetId}
                  onChange={(e) => setTargetNoteId(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs bg-zinc-950/75 border border-white/10 text-zinc-100 rounded-xl focus:outline-none"
                >
                  {notes.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.title} ({NOTE_CATEGORY_LABELS[n.category]})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label htmlFor="quick-note-body" className="sr-only">
                Isi catatan cepat
              </label>
              <textarea
                id="quick-note-body"
                rows={4}
                value={quickBody}
                onChange={(e) => setQuickBody(e.target.value)}
                placeholder="Ketik ide, kutipan menarik, atau pengingat tindak lanjut di sini..."
                className="w-full px-3 py-2 text-xs bg-zinc-950/75 border border-white/10 rounded-xl text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
              />
            </div>

            {errorMsg && (
              <p role="alert" className="text-xs text-rose-400">
                {errorMsg}
              </p>
            )}

            {savedBanner && (
              <div
                role="status"
                className="flex items-center gap-1.5 text-xs text-emerald-300 font-medium"
              >
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>{savedBanner}</span>
              </div>
            )}

            <button
              type="submit"
              className="liquid-btn-primary w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-full whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              {mode === "append" ? "Tambahkan Poin" : "Simpan Catatan Cepat"}
            </button>
          </form>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-zinc-300">
                Catatan Terbaru ({notes.length})
              </h3>
              <button
                type="button"
                onClick={() => onOpenFullNotesView()}
                className="inline-flex items-center gap-1 text-xs font-medium text-indigo-400 hover:underline"
              >
                Buka Studio Catatan
                <ExternalLink className="w-3 h-3" />
              </button>
            </div>

            {notes.length === 0 ? (
              <p className="text-xs text-zinc-500 py-4 text-center">
                Belum ada catatan pribadi tersimpan.
              </p>
            ) : (
              <div className="space-y-2">
                {notes.slice(0, 6).map((note) => (
                  <button
                    key={note.id}
                    type="button"
                    onClick={() => onOpenFullNotesView(note.id)}
                    className="w-full text-left p-3.5 rounded-2xl liquid-glass-panel hover:border-white/20 transition-all space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-zinc-100 truncate flex items-center gap-1.5">
                        {note.pinned && (
                          <Pin className="w-3 h-3 text-amber-400 shrink-0" />
                        )}
                        {note.title}
                      </span>
                      <span className="text-[10px] font-mono text-zinc-500 shrink-0">
                        {note.updatedAt}
                      </span>
                    </div>
                    {note.content && (
                      <p className="text-xs text-zinc-400 line-clamp-2 leading-relaxed">
                        {note.content}
                      </p>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}
