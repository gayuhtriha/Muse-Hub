import { useState } from "react";
import type { FormEvent } from "react";
import { X } from "lucide-react";
import type { MuseAccount, NewAccountInput } from "../utils/museWorkspaceLogic";
import { validateAccountInput } from "../utils/museWorkspaceLogic";

interface AccountFormModalProps {
  existingAccounts: MuseAccount[];
  editingAccount?: MuseAccount | null;
  onClose: () => void;
  onSubmitAccount: (input: NewAccountInput, editingId?: string) => void;
}

export function AccountFormModal({
  existingAccounts,
  editingAccount,
  onClose,
  onSubmitAccount,
}: AccountFormModalProps) {
  const [name, setName] = useState(editingAccount?.name ?? "");
  const [handle, setHandle] = useState(editingAccount?.handle ?? "");
  const [email, setEmail] = useState(editingAccount?.email ?? "");
  const [role, setRole] = useState(editingAccount?.role ?? "");
  const [portalUrl, setPortalUrl] = useState(
    editingAccount?.portalUrl ?? "https://muse.ai/"
  );
  const [systemPrompt, setSystemPrompt] = useState(
    editingAccount?.systemPrompt ?? ""
  );
  const [memoryContext, setMemoryContext] = useState(
    editingAccount?.memoryContext ?? ""
  );
  const [errors, setErrors] = useState<Record<string, string>>({});

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const payload: NewAccountInput = {
      name,
      handle,
      email,
      role,
      portalUrl,
      systemPrompt,
      memoryContext,
    };

    const validation = validateAccountInput(
      payload,
      existingAccounts,
      editingAccount?.id
    );
    if (!validation.valid) {
      setErrors(validation.errors);
      return;
    }

    setErrors({});
    onSubmitAccount(payload, editingAccount?.id);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 overflow-y-auto"
    >
      <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-5 my-8">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2
              id="account-modal-title"
              className="text-base font-semibold text-slate-900"
            >
              {editingAccount
                ? `Edit Kontainer Akun ${editingAccount.name}`
                : "Tambah Kontainer Akun Muse AI Baru"}
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Setiap akun dibuatkan kontainer sesi mandiri dan siap dihubungkan ke Muse Chat Bridge.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup formulir akun"
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="acc-name-input"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Nama Akun / Persona *
              </label>
              <input
                id="acc-name-input"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Contoh: Nadia Riset"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              {errors.name && (
                <p role="alert" className="mt-1 text-xs text-red-600">
                  {errors.name}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="acc-handle-input"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Handle Muse *
              </label>
              <input
                id="acc-handle-input"
                type="text"
                value={handle}
                onChange={(e) => setHandle(e.target.value)}
                placeholder="@muse.nadia"
                className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              {errors.handle && (
                <p role="alert" className="mt-1 text-xs text-red-600">
                  {errors.handle}
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="acc-email-input"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Email Identitas Sesi *
              </label>
              <input
                id="acc-email-input"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nadia@agensi-studio.id"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              {errors.email && (
                <p role="alert" className="mt-1 text-xs text-red-600">
                  {errors.email}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="acc-role-input"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Peran Spesialisasi *
              </label>
              <input
                id="acc-role-input"
                type="text"
                value={role}
                onChange={(e) => setRole(e.target.value)}
                placeholder="Analis SEO & Konten"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              {errors.role && (
                <p role="alert" className="mt-1 text-xs text-red-600">
                  {errors.role}
                </p>
              )}
            </div>
          </div>

          <div>
            <label
              htmlFor="acc-url-input"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              URL Endpoint Sesi (Opsional)
            </label>
            <input
              id="acc-url-input"
              type="url"
              value={portalUrl}
              onChange={(e) => setPortalUrl(e.target.value)}
              placeholder="https://muse.ai/"
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            {errors.portalUrl && (
              <p role="alert" className="mt-1 text-xs text-red-600">
                {errors.portalUrl}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="acc-sysprompt-input"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Instruksi Persona & Cara Kerja Akun *
            </label>
            <textarea
              id="acc-sysprompt-input"
              rows={3}
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
              placeholder="Jelaskan fokus keahlian, gaya analisis, dan batasan jawaban akun Muse ini..."
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            {errors.systemPrompt && (
              <p role="alert" className="mt-1 text-xs text-red-600">
                {errors.systemPrompt}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="acc-memory-input"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Catatan Memori Awal (Opsional)
            </label>
            <textarea
              id="acc-memory-input"
              rows={2}
              value={memoryContext}
              onChange={(e) => setMemoryContext(e.target.value)}
              placeholder="Konteks proyek atau pedoman brand yang disimpan khusus di kontainer ini..."
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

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
              {editingAccount ? "Simpan Perubahan" : "Buat Kontainer Akun"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
