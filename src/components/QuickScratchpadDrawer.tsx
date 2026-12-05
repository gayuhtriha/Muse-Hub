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
      className="fixed inset-0 z-50 flex justify-end"
    >
      <div
        className="fixed inset-0 bg-black/65"
        onClick={onClose}
        aria-hidden="true"
      />

      <aside className="relative z-10 w-full max-w-md bg-zinc-950 border-l border-white/10 h-full flex flex-col">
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
            className="p-1.5 text-zinc-400 hover:text-zinc-100 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 flex-1 overflow-y-auto">
          <form
            onSubmit={handleSubmit}
            noValidate
            className="bg-zinc-900/75 border border-white/10 rounded-xl p-4 space-y-3"
          >
            <div
              role="group"
              aria-label="Mode pencatatan cepat"
              className="inline-flex items-center gap-1 p-1 bg-zinc-950 border border-white/10 rounded-lg w-full"
            >
              <button
                type="button"
                onClick={() => {
                  setMode("new");
                  setErrorMsg(null);
                }}
                className={`flex-1 py-1.5 px-2.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  mode === "new"
                    ? "bg-zinc-800 text-zinc-100"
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
                className={`flex-1 py-1.5 px-2.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap disabled:opacity-40 ${
                  mode === "append"
                    ? "bg-zinc-800 text-zinc-100"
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
                    className="w-full px-3 py-1.5 text-xs bg-zinc-950 border border-white/10 text-zinc-100 placeholder:text-zinc-500 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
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
                    className="w-full px-2.5 py-1.5 text-xs bg-zinc-950 border border-white/10 text-zinc-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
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
                  className="w-full px-2.5 py-1.5 text-xs bg-zinc-950 border border-white/10 text-zinc-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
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
                className="w-full px-3 py-2 text-xs bg-zinc-950 border border-white/10 rounded-lg text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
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
              className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              {mode === "new" ? "Simpan ke Catatan Pribadi" : "Tambahkan Poin"}
            </button>
          </form>

          {/* Recent / Pinned Notes Quick List */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-zinc-200">
                Catatan Terbaru & Disematkan ({notes.length})
              </h3>
              <button
                type="button"
                onClick={() => onOpenFullNotesView()}
                className="inline-flex items-center gap-1 text-xs font-medium text-indigo-300 hover:text-indigo-200 whitespace-nowrap"
              >
                Buka Studio Catatan
                <ExternalLink className="w-3 h-3" />
              </button>
            </div>

            {notes.length === 0 ? (
              <p className="text-xs text-zinc-500 py-4 text-center">
                Belum ada catatan tersimpan.
              </p>
            ) : (
              <div className="divide-y divide-white/10 border border-white/10 rounded-xl overflow-hidden bg-zinc-900/60">
                {notes.slice(0, 4).map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => onOpenFullNotesView(n.id)}
                    className="w-full text-left p-3 hover:bg-zinc-800/70 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-zinc-100 truncate">
                        {n.title}
                      </span>
                      {n.pinned && (
                        <Pin className="w-3 h-3 text-indigo-400 shrink-0" />
                      )}
                    </div>
                    <p className="text-[11px] text-zinc-400 line-clamp-2 mt-1">
                      {n.content}
                    </p>
                    <div className="mt-1.5 flex items-center gap-1.5 text-[10px] text-zinc-500">
                      <span className="text-zinc-400">
                        {NOTE_CATEGORY_LABELS[n.category]}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {n.updatedAt}
                      </span>
                    </div>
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
