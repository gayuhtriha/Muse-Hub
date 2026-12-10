import { useState } from "react";
import type { FormEvent } from "react";
import { X } from "lucide-react";
import type { MuseAccount, NewAccountInput } from "../utils/museWorkspaceLogic";
import {
  getNextAvailableContainerId,
  normalizeHandle,
  validateAccountInput,
} from "../utils/museWorkspaceLogic";
import type { ProjectCapsule } from "../utils/sharedCortexLogic";
import {
  ACCENT_COLOR_OPTIONS,
  normalizeAccentColor,
} from "../utils/sharedCortexLogic";

interface AccountFormModalProps {
  existingAccounts: MuseAccount[];
  projectCapsules: ProjectCapsule[];
  editingAccount?: MuseAccount | null;
  onClose: () => void;
  onSubmitAccount: (input: NewAccountInput, editingId?: string) => void;
}

export function AccountFormModal({
  existingAccounts,
  projectCapsules,
  editingAccount,
  onClose,
  onSubmitAccount,
}: AccountFormModalProps) {
  const nextContainerId = getNextAvailableContainerId(existingAccounts);
  const [name, setName] = useState(editingAccount?.name ?? "");
  const [handle, setHandle] = useState(editingAccount?.handle ?? "");
  const [handleTouched, setHandleTouched] = useState(Boolean(editingAccount));
  const [email, setEmail] = useState(editingAccount?.email ?? "");
  const [role, setRole] = useState(
    editingAccount?.role ?? "Sesi Web Muse AI Terisolasi"
  );
  const [portalUrl, setPortalUrl] = useState(
    editingAccount?.portalUrl ?? "https://muse.ai/"
  );
  const [accentColor, setAccentColor] = useState<string>(
    editingAccount?.accentColor
      ? normalizeAccentColor(editingAccount.accentColor)
      : ACCENT_COLOR_OPTIONS[existingAccounts.length % ACCENT_COLOR_OPTIONS.length]
          .key
  );
  const [inheritGlobalDna, setInheritGlobalDna] = useState<boolean>(
    editingAccount ? editingAccount.inheritGlobalDna !== false : true
  );
  const [subscribedCapsuleIds, setSubscribedCapsuleIds] = useState<string[]>(
    editingAccount?.subscribedCapsuleIds ?? projectCapsules.map((c) => c.id)
  );
  const [systemPrompt, setSystemPrompt] = useState(
    editingAccount?.systemPrompt ??
      "Pertahankan konteks proyek aktif secara terstruktur, presisi, dan terisolasi per kontainer."
  );
  const [memoryContext, setMemoryContext] = useState(
    editingAccount?.memoryContext ?? ""
  );
  const [errors, setErrors] = useState<Record<string, string>>({});

  const handleNameChange = (nextName: string) => {
    setName(nextName);
    if (!handleTouched && !editingAccount) {
      const slug = nextName
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ".")
        .replace(/^\.+|\.+$/g, "");
      setHandle(slug ? `@${slug}` : "");
    }
  };

  const toggleCapsule = (capsuleId: string) => {
    setSubscribedCapsuleIds((prev) =>
      prev.includes(capsuleId)
        ? prev.filter((id) => id !== capsuleId)
        : [...prev, capsuleId]
    );
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const resolvedHandle =
      handle.trim() ||
      (name.trim() ? normalizeHandle(name.trim()) : "");
    const payload: NewAccountInput = {
      name,
      handle: resolvedHandle,
      email,
      role,
      portalUrl,
      accentColor,
      inheritGlobalDna,
      subscribedCapsuleIds,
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 overflow-y-auto"
    >
      <div className="bg-zinc-900 border border-white/15 rounded-xl max-w-xl w-full p-6 space-y-5 my-8">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2
              id="account-modal-title"
              className="text-base font-semibold text-zinc-100"
            >
              {editingAccount
                ? `Edit Kontainer Akun ${editingAccount.name} (${editingAccount.containerId})`
                : `Tambah Kontainer Akun Muse AI Baru (${nextContainerId})`}
            </h2>
            <p className="text-xs text-zinc-400 mt-1">
              Kontainer baru otomatis memiliki cookie jar Cloudflare KV & storage
              lokal terpisah serta mewarisi pola proyek dari Shared Cortex.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup formulir akun"
            className="p-1.5 text-zinc-400 hover:text-zinc-100 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="acc-name-input"
                className="block text-xs font-medium text-zinc-300 mb-1"
              >
                Nama Label Akun *
              </label>
              <input
                id="acc-name-input"
                type="text"
                value={name}
                onChange={(e) => handleNameChange(e.target.value)}
                placeholder="Contoh: Muse Utama / Akun 01"
                className="w-full px-3 py-2 text-sm bg-zinc-950 border border-white/15 rounded-lg text-zinc-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              {errors.name && (
                <p role="alert" className="mt-1 text-xs text-rose-400">
                  {errors.name}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="acc-handle-input"
                className="block text-xs font-medium text-zinc-300 mb-1"
              >
                Handle Kontainer *
              </label>
              <input
                id="acc-handle-input"
                type="text"
                value={handle}
                onChange={(e) => {
                  setHandleTouched(true);
                  setHandle(e.target.value);
                }}
                placeholder="@muse.utama"
                className="w-full px-3 py-2 text-sm font-mono bg-zinc-950 border border-white/15 rounded-lg text-zinc-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              {errors.handle && (
                <p role="alert" className="mt-1 text-xs text-rose-400">
                  {errors.handle}
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="acc-email-input"
                className="block text-xs font-medium text-zinc-300 mb-1"
              >
                Email Login Akun Muse *
              </label>
              <input
                id="acc-email-input"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="email-akun@domain.com"
                className="w-full px-3 py-2 text-sm bg-zinc-950 border border-white/15 rounded-lg text-zinc-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              {errors.email && (
                <p role="alert" className="mt-1 text-xs text-rose-400">
                  {errors.email}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="acc-role-input"
                className="block text-xs font-medium text-zinc-300 mb-1"
              >
                Peran / Fokus Kontainer *
              </label>
              <input
                id="acc-role-input"
                type="text"
                value={role}
                onChange={(e) => setRole(e.target.value)}
                placeholder="Arsitek Sistem / Produksi"
                className="w-full px-3 py-2 text-sm bg-zinc-950 border border-white/15 rounded-lg text-zinc-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              {errors.role && (
                <p role="alert" className="mt-1 text-xs text-rose-400">
                  {errors.role}
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-7">
              <label
                htmlFor="acc-url-input"
                className="block text-xs font-medium text-zinc-300 mb-1"
              >
                URL Endpoint Sesi (Opsional)
              </label>
              <input
                id="acc-url-input"
                type="url"
                value={portalUrl}
                onChange={(e) => setPortalUrl(e.target.value)}
                placeholder="https://muse.ai/"
                className="w-full px-3 py-2 text-sm font-mono bg-zinc-950 border border-white/15 rounded-lg text-zinc-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              {errors.portalUrl && (
                <p role="alert" className="mt-1 text-xs text-rose-400">
                  {errors.portalUrl}
                </p>
              )}
            </div>

            <div className="sm:col-span-5">
              <span className="block text-xs font-medium text-zinc-300 mb-1.5">
                Warna Identitas Kontainer
              </span>
              <div className="flex items-center gap-2 px-3 py-2 bg-zinc-950 border border-white/15 rounded-lg">
                {ACCENT_COLOR_OPTIONS.map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setAccentColor(opt.key)}
                    aria-label={`Pilih warna kontainer ${opt.label}`}
                    className={`w-5 h-5 rounded-full ${opt.swatchBg} ${
                      accentColor === opt.key
                        ? "ring-2 ring-white ring-offset-2 ring-offset-zinc-950"
                        : "opacity-55 hover:opacity-100"
                    }`}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="p-3.5 bg-zinc-950/80 border border-white/10 rounded-lg space-y-3">
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <span className="block text-xs font-semibold text-zinc-200">
                  Warisi Global Engineering DNA
                </span>
                <span className="block text-[11px] text-zinc-400">
                  Sertakan standar arsitektur modular & validasi universal secara otomatis
                </span>
              </div>
              <input
                type="checkbox"
                checked={inheritGlobalDna}
                onChange={(e) => setInheritGlobalDna(e.target.checked)}
                className="rounded border-white/20 bg-zinc-900 text-indigo-500 focus:ring-indigo-500"
              />
            </label>

            {projectCapsules.length > 0 && (
              <div className="pt-2.5 border-t border-white/10 space-y-1.5">
                <span className="block text-xs font-medium text-zinc-300">
                  Warisi Kapsul Pola Proyek ({subscribedCapsuleIds.length} dipilih)
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-28 overflow-y-auto">
                  {projectCapsules.map((cap) => {
                    const checked = subscribedCapsuleIds.includes(cap.id);
                    return (
                      <label
                        key={cap.id}
                        className={`flex items-center gap-2 px-2.5 py-1.5 rounded-md border text-xs cursor-pointer transition-colors ${
                          checked
                            ? "bg-indigo-500/15 border-indigo-400/35 text-zinc-100"
                            : "bg-zinc-900/70 border-white/10 text-zinc-400"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleCapsule(cap.id)}
                          className="rounded border-white/20 bg-zinc-900 text-indigo-500 focus:ring-indigo-500"
                        />
                        <span className="truncate">{cap.name}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div>
            <label
              htmlFor="acc-sysprompt-input"
              className="block text-xs font-medium text-zinc-300 mb-1"
            >
              Instruksi Persona & Cara Kerja Akun *
            </label>
            <textarea
              id="acc-sysprompt-input"
              rows={3}
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
              placeholder="Jelaskan fokus keahlian, gaya analisis, dan batasan jawaban akun Muse ini..."
              className="w-full px-3 py-2 text-sm bg-zinc-950 border border-white/15 rounded-lg text-zinc-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            {errors.systemPrompt && (
              <p role="alert" className="mt-1 text-xs text-rose-400">
                {errors.systemPrompt}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="acc-memory-input"
              className="block text-xs font-medium text-zinc-300 mb-1"
            >
              Catatan Memori Lokal Kontainer (Opsional)
            </label>
            <textarea
              id="acc-memory-input"
              rows={2}
              value={memoryContext}
              onChange={(e) => setMemoryContext(e.target.value)}
              placeholder="Konteks khusus yang hanya berlaku untuk kontainer akun ini..."
              className="w-full px-3 py-2 text-sm bg-zinc-950 border border-white/15 rounded-lg text-zinc-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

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
              {editingAccount ? "Simpan Perubahan" : "Buat Kontainer Akun"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
