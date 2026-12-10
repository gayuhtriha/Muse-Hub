import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import {
  CheckCircle2,
  Cloud,
  Copy,
  Download,
  KeyRound,
  Lock,
  LogOut,
  Moon,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
  Unlock,
  X,
} from "lucide-react";
import type { MuseAccount } from "../utils/museWorkspaceLogic";
import type { SharedCortexState } from "../utils/sharedCortexLogic";
import { copyTextSafely } from "../utils/sharedCortexLogic";
import type {
  NewPromptTemplateInput,
  PromptCategory,
  PromptTemplate,
} from "../utils/v52FeaturesLogic";
import {
  DEFAULT_PROMPT_TEMPLATES,
  PROMPT_CATEGORY_LABELS,
  renderPromptTemplate,
  validatePromptTemplateInput,
} from "../utils/v52FeaturesLogic";
import type { MuseThemeMode } from "../utils/themeLogic";

const BUILTIN_TEMPLATE_IDS = new Set(
  DEFAULT_PROMPT_TEMPLATES.map((t) => t.id)
);

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

interface EdgePinLockOverlayProps {
  mode: "first_setup" | "locked";
  themeMode: MuseThemeMode;
  onChangeThemeMode: (mode: MuseThemeMode) => void;
  onSetupSuccess: () => void;
  onUnlockSuccess: () => void;
  onSkipFirstSetup: () => void;
}

export function EdgePinLockOverlay({
  mode,
  themeMode,
  onChangeThemeMode,
  onSetupSuccess,
  onUnlockSuccess,
  onSkipFirstSetup,
}: EdgePinLockOverlayProps) {
  const [pin, setPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (mode === "first_setup") {
      if (pin.trim().length < 4) {
        setError("PIN / Passphrase minimal 4 karakter.");
        return;
      }
      if (pin.trim() !== confirmPin.trim()) {
        setError("Konfirmasi PIN tidak sama.");
        return;
      }
      setBusy(true);
      try {
        const res = await fetch("/api/auth/setup-pin", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Requested-With": "MuseHub",
          },
          body: JSON.stringify({ pin: pin.trim() }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
        };
        if (!res.ok || !data.ok) {
          setError(data.error || "Gagal menyimpan PIN keamanan.");
          return;
        }
        setPin("");
        setConfirmPin("");
        onSetupSuccess();
      } catch {
        setError("Gagal menghubungi layanan keamanan Edge.");
      } finally {
        setBusy(false);
      }
      return;
    }

    if (!pin.trim()) {
      setError("Masukkan PIN keamanan Anda.");
      return;
    }

    setBusy(true);
    try {
      const res = await fetch("/api/auth/verify-pin", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "MuseHub",
        },
        body: JSON.stringify({ pin: pin.trim() }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setError(data.error || "PIN yang dimasukkan tidak sesuai.");
        return;
      }
      setPin("");
      onUnlockSuccess();
    } catch {
      setError("Gagal memverifikasi PIN di Cloudflare Edge.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="edge-pin-gate-title"
      className="fixed inset-0 z-50 flex items-center justify-center liquid-modal-backdrop p-4"
    >
      {/* Floating Top-Right Apple Liquid Glass Theme Switcher on Lock / First-Run Screen */}
      <div className="fixed top-4 right-4 z-10 inline-flex items-center p-1 rounded-full liquid-segmented-track">
        <button
          type="button"
          onClick={() => onChangeThemeMode("light")}
          aria-label="Aktifkan tema Light Liquid Glass"
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-full transition-all ${
            themeMode === "light"
              ? "liquid-segmented-pill font-semibold"
              : "text-zinc-400 hover:text-zinc-100"
          }`}
        >
          <Sun className="w-3.5 h-3.5" />
          Light
        </button>
        <button
          type="button"
          onClick={() => onChangeThemeMode("dark")}
          aria-label="Aktifkan tema Dark Liquid Glass"
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-full transition-all ${
            themeMode === "dark"
              ? "liquid-segmented-pill font-semibold"
              : "text-zinc-400 hover:text-zinc-100"
          }`}
        >
          <Moon className="w-3.5 h-3.5" />
          Dark
        </button>
      </div>

      <div className="max-w-md w-full liquid-glass-modal rounded-3xl p-7 space-y-6">
        <div className="flex flex-col items-center text-center space-y-3">
          <div className="w-14 h-14 rounded-2xl bg-indigo-500/15 border border-indigo-400/35 flex items-center justify-center text-indigo-400 shrink-0">
            {mode === "locked" ? (
              <Lock className="w-6 h-6" />
            ) : (
              <ShieldCheck className="w-6 h-6" />
            )}
          </div>
          <div>
            <h1
              id="edge-pin-gate-title"
              className="text-lg font-semibold text-zinc-100"
            >
              {mode === "locked"
                ? "MuseHub Studio Terkunci"
                : "Atur PIN Keamanan Pertama"}
            </h1>
            <p className="text-xs text-zinc-400 mt-1 leading-relaxed max-w-sm">
              {mode === "locked"
                ? "Masukkan PIN atau passphrase untuk membuka kontainer akun & Cloud KV."
                : "Lindungi cookie sesi kontainer CTR-XX & Shared Cortex Anda di Cloudflare Edge."}
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label
              htmlFor="edge-pin-input"
              className="block text-xs font-medium text-zinc-300 mb-1.5"
            >
              {mode === "locked"
                ? "PIN / Passphrase Operator"
                : "Buat PIN / Passphrase Baru (min. 4 karakter)"}
            </label>
            <input
              id="edge-pin-input"
              type="password"
              autoFocus
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              placeholder="Masukkan PIN atau passphrase..."
              className="w-full px-4 py-2.5 text-sm bg-zinc-950/80 border border-white/15 rounded-2xl text-zinc-100 focus:outline-none"
            />
          </div>

          {mode === "first_setup" && (
            <div>
              <label
                htmlFor="edge-pin-confirm-input"
                className="block text-xs font-medium text-zinc-300 mb-1.5"
              >
                Konfirmasi PIN / Passphrase
              </label>
              <input
                id="edge-pin-confirm-input"
                type="password"
                value={confirmPin}
                onChange={(e) => setConfirmPin(e.target.value)}
                placeholder="Ketik ulang PIN yang sama..."
                className="w-full px-4 py-2.5 text-sm bg-zinc-950/80 border border-white/15 rounded-2xl text-zinc-100 focus:outline-none"
              />
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="px-3.5 py-2.5 bg-rose-500/15 border border-rose-400/30 rounded-2xl text-xs text-rose-200"
            >
              {error}
            </div>
          )}

          <div className="pt-1.5 space-y-2.5">
            <button
              type="submit"
              disabled={busy}
              className="liquid-btn-primary w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-xs font-semibold rounded-full disabled:opacity-50"
            >
              {mode === "locked" ? (
                <>
                  <Unlock className="w-3.5 h-3.5" />
                  {busy ? "Memverifikasi PIN..." : "Buka Kunci Ruang Kendali"}
                </>
              ) : (
                <>
                  <ShieldCheck className="w-3.5 h-3.5" />
                  {busy ? "Menyimpan ke Cloudflare KV..." : "Aktifkan Kunci PIN Sekarang"}
                </>
              )}
            </button>

            {mode === "first_setup" && (
              <button
                type="button"
                onClick={onSkipFirstSetup}
                className="liquid-btn-glass w-full px-4 py-2.5 text-xs font-medium rounded-full"
              >
                Lewati Sementara (Bisa Diatur di Menu Pengaturan)
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}

interface SecurityAndSyncModalProps {
  open: boolean;
  initialTab?: "security" | "sync" | "prompts";
  themeMode: MuseThemeMode;
  pinConfigured: boolean;
  cloudSyncEnabled: boolean;
  syncNotesToCloud: boolean;
  cloudSyncStatusLabel: string;
  lastCloudSyncIso: string | null;
  promptTemplates: PromptTemplate[];
  activeAccount: MuseAccount | null;
  sharedCortex: SharedCortexState;
  pwaInstallPrompt: BeforeInstallPromptEvent | null;
  onClose: () => void;
  onChangeThemeMode: (mode: MuseThemeMode) => void;
  onPinStateChanged: (nextPinConfigured: boolean, nextAuthenticated: boolean) => void;
  onToggleCloudSync: (enabled: boolean) => void;
  onToggleSyncNotesToCloud: (enabled: boolean) => void;
  onPushCloudSyncNow: () => Promise<{ ok: boolean; message: string }>;
  onPullCloudSyncNow: () => Promise<{ ok: boolean; message: string }>;
  onCreatePromptTemplate: (input: NewPromptTemplateInput) => void;
  onDeletePromptTemplate: (templateId: string) => void;
  onApplyPromptToActiveTab: (renderedPrompt: string) => void;
  onTriggerPwaInstall: () => Promise<void>;
}

export function SecurityAndSyncModal({
  open,
  initialTab = "security",
  themeMode,
  pinConfigured,
  cloudSyncEnabled,
  syncNotesToCloud,
  cloudSyncStatusLabel,
  lastCloudSyncIso,
  promptTemplates,
  activeAccount,
  sharedCortex,
  pwaInstallPrompt,
  onClose,
  onChangeThemeMode,
  onPinStateChanged,
  onToggleCloudSync,
  onToggleSyncNotesToCloud,
  onPushCloudSyncNow,
  onPullCloudSyncNow,
  onCreatePromptTemplate,
  onDeletePromptTemplate,
  onApplyPromptToActiveTab,
  onTriggerPwaInstall,
}: SecurityAndSyncModalProps) {
  const [tab, setTab] = useState<"security" | "sync" | "prompts">(initialTab);
  const [currentPin, setCurrentPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [confirmNewPin, setConfirmNewPin] = useState("");
  const [secBusy, setSecBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(
    null
  );

  // Prompt Vault creation fields
  const [tplTitle, setTplTitle] = useState("");
  const [tplCategory, setTplCategory] = useState<PromptCategory>("custom");
  const [tplDesc, setTplDesc] = useState("");
  const [tplContent, setTplContent] = useState("");
  const [tplObjective, setTplObjective] = useState("");

  useEffect(() => {
    if (open) {
      setTab(initialTab);
    }
  }, [open, initialTab]);

  if (!open) return null;

  const notify = (ok: boolean, text: string) => {
    setFeedback({ ok, text });
    setTimeout(() => setFeedback(null), 4000);
  };

  const handleSavePinSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (newPin.trim().length < 4) {
      notify(false, "PIN baru minimal 4 karakter.");
      return;
    }
    if (newPin.trim() !== confirmNewPin.trim()) {
      notify(false, "Konfirmasi PIN baru tidak cocok.");
      return;
    }
    setSecBusy(true);
    try {
      const endpoint = pinConfigured
        ? "/api/auth/change-pin"
        : "/api/auth/setup-pin";
      const payload = pinConfigured
        ? {
            currentPin: currentPin.trim(),
            newPin: newPin.trim(),
            action: "change",
          }
        : { pin: newPin.trim() };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "MuseHub",
        },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        notify(false, data.error || "Gagal memperbarui PIN keamanan.");
        return;
      }
      setCurrentPin("");
      setNewPin("");
      setConfirmNewPin("");
      onPinStateChanged(true, true);
      notify(
        true,
        pinConfigured
          ? "PIN keamanan berhasil diperbarui & sesi lama di perangkat lain dicabut."
          : "PIN keamanan berhasil diaktifkan di Cloudflare Edge."
      );
    } catch {
      notify(false, "Gagal menghubungi endpoint keamanan Edge.");
    } finally {
      setSecBusy(false);
    }
  };

  const handleRemovePin = async () => {
    if (!currentPin.trim()) {
      notify(
        false,
        "Masukkan PIN saat ini terlebih dahulu untuk menonaktifkan proteksi PIN."
      );
      return;
    }
    setSecBusy(true);
    try {
      const res = await fetch("/api/auth/change-pin", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "MuseHub",
        },
        body: JSON.stringify({
          currentPin: currentPin.trim(),
          action: "remove",
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        notify(false, data.error || "Gagal menonaktifkan PIN.");
        return;
      }
      setCurrentPin("");
      onPinStateChanged(false, true);
      notify(true, "Proteksi PIN dinonaktifkan.");
    } finally {
      setSecBusy(false);
    }
  };

  const handleLockSessionNow = async () => {
    setSecBusy(true);
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        headers: { "X-Requested-With": "MuseHub" },
      });
      onPinStateChanged(true, false);
      onClose();
    } finally {
      setSecBusy(false);
    }
  };

  const handleAddTemplate = (e: FormEvent) => {
    e.preventDefault();
    const check = validatePromptTemplateInput({
      title: tplTitle,
      category: tplCategory,
      description: tplDesc,
      content: tplContent,
    });
    if (!check.valid) {
      notify(false, check.error || "Data template belum valid.");
      return;
    }
    onCreatePromptTemplate({
      title: tplTitle,
      category: tplCategory,
      description: tplDesc,
      content: tplContent,
    });
    setTplTitle("");
    setTplDesc("");
    setTplContent("");
    notify(true, "Template baru ditambahkan ke Prompt Vault & Ctrl+K.");
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center liquid-modal-backdrop p-4 overflow-y-auto"
    >
      <div className="liquid-glass-modal rounded-3xl max-w-2xl w-full overflow-hidden my-8">
        <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between gap-4">
          <div>
            <h2
              id="settings-modal-title"
              className="text-base font-semibold text-zinc-100"
            >
              Pengaturan Aplikasi, Tema Liquid Glass & PIN Edge
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Kelola tampilan Light/Dark Liquid Glass, proteksi PIN Cloudflare Edge,
              Cloud Sync KV, dan Prompt Vault.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pengaturan"
            className="p-1.5 text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/70 rounded-full transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Apple Segmented Control Tabs */}
        <div className="px-6 py-3 border-b border-white/10">
          <div className="inline-flex items-center p-1 rounded-full liquid-segmented-track w-full sm:w-auto overflow-x-auto">
            <button
              type="button"
              onClick={() => setTab("security")}
              className={`flex-1 sm:flex-initial px-4 py-1.5 text-xs font-medium rounded-full transition-all whitespace-nowrap ${
                tab === "security"
                  ? "liquid-segmented-pill font-semibold"
                  : "text-zinc-400 hover:text-zinc-100"
              }`}
            >
              Tema & PIN Edge
            </button>
            <button
              type="button"
              onClick={() => setTab("sync")}
              className={`flex-1 sm:flex-initial px-4 py-1.5 text-xs font-medium rounded-full transition-all whitespace-nowrap ${
                tab === "sync"
                  ? "liquid-segmented-pill font-semibold"
                  : "text-zinc-400 hover:text-zinc-100"
              }`}
            >
              Cloud Sync KV & PWA
            </button>
            <button
              type="button"
              onClick={() => setTab("prompts")}
              className={`flex-1 sm:flex-initial px-4 py-1.5 text-xs font-medium rounded-full transition-all whitespace-nowrap ${
                tab === "prompts"
                  ? "liquid-segmented-pill font-semibold"
                  : "text-zinc-400 hover:text-zinc-100"
              }`}
            >
              Prompt Vault ({promptTemplates.length})
            </button>
          </div>
        </div>

        <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
          {feedback && (
            <div
              role={feedback.ok ? "status" : "alert"}
              className={`px-4 py-2.5 rounded-2xl text-xs border flex items-center gap-2 ${
                feedback.ok
                  ? "bg-emerald-500/15 border-emerald-400/30 text-emerald-200"
                  : "bg-rose-500/15 border-rose-400/30 text-rose-200"
              }`}
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{feedback.text}</span>
            </div>
          )}

          {tab === "security" && (
            <div className="space-y-5">
              {/* Apple Appearance Dual-Theme Liquid Glass Selector */}
              <div className="p-4 bg-zinc-950/60 border border-white/10 rounded-2xl space-y-3">
                <div>
                  <div className="text-xs font-semibold text-zinc-100">
                    Tema Tampilan Apple Liquid Glass
                  </div>
                  <div className="text-[11px] text-zinc-400 mt-0.5">
                    Pilih nuansa kaca optik translusen yang paling nyaman untuk mata Anda.
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => onChangeThemeMode("light")}
                    className={`p-3.5 rounded-2xl border text-left transition-all flex items-center gap-3 ${
                      themeMode === "light"
                        ? "bg-indigo-500/15 border-indigo-400/45 ring-2 ring-indigo-500/30"
                        : "bg-zinc-900/65 border-white/10 hover:border-white/25"
                    }`}
                  >
                    <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-400/30 flex items-center justify-center text-amber-400 shrink-0">
                      <Sun className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-zinc-100">
                        Light Liquid Glass
                      </div>
                      <div className="text-[11px] text-zinc-400 truncate">
                        Daylight Frosted Quartz
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => onChangeThemeMode("dark")}
                    className={`p-3.5 rounded-2xl border text-left transition-all flex items-center gap-3 ${
                      themeMode === "dark"
                        ? "bg-indigo-500/15 border-indigo-400/45 ring-2 ring-indigo-500/30"
                        : "bg-zinc-900/65 border-white/10 hover:border-white/25"
                    }`}
                  >
                    <div className="w-10 h-10 rounded-xl bg-indigo-500/15 border border-indigo-400/30 flex items-center justify-center text-indigo-400 shrink-0">
                      <Moon className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-zinc-100">
                        Dark Liquid Glass
                      </div>
                      <div className="text-[11px] text-zinc-400 truncate">
                        Midnight Spatial Obsidian
                      </div>
                    </div>
                  </button>
                </div>
              </div>

              <div className="p-4 bg-zinc-950/60 border border-white/10 rounded-2xl flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <KeyRound className="w-5 h-5 text-indigo-400 shrink-0" />
                  <div>
                    <div className="text-xs font-semibold text-zinc-100">
                      Status Gerbang PIN Cloudflare Edge:{" "}
                      <span
                        className={
                          pinConfigured ? "text-emerald-400" : "text-amber-400"
                        }
                      >
                        {pinConfigured ? "AKTIF TERKUNCI" : "BELUM DIATUR"}
                      </span>
                    </div>
                    <div className="text-[11px] text-zinc-400 mt-0.5">
                      {pinConfigured
                        ? "Seluruh rute /muse-web/* dan /api/muse/* terlindungi cookie HttpOnly PBKDF2-SHA256."
                        : "Atur PIN agar tidak ada pihak luar yang dapat mengakses sesi kontainer Anda."}
                    </div>
                  </div>
                </div>

                {pinConfigured && (
                  <button
                    type="button"
                    disabled={secBusy}
                    onClick={() => void handleLockSessionNow()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-amber-200 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/30 rounded-full transition-colors whitespace-nowrap"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Kunci Sesi Sekarang
                  </button>
                )}
              </div>

              <form onSubmit={handleSavePinSubmit} className="space-y-3.5">
                {pinConfigured && (
                  <div>
                    <label
                      htmlFor="sec-current-pin"
                      className="block text-xs font-medium text-zinc-300 mb-1"
                    >
                      PIN Saat Ini *
                    </label>
                    <input
                      id="sec-current-pin"
                      type="password"
                      value={currentPin}
                      onChange={(e) => setCurrentPin(e.target.value)}
                      placeholder="Masukkan PIN aktif saat ini..."
                      className="w-full px-3.5 py-2 text-sm bg-zinc-950/80 border border-white/15 rounded-xl text-zinc-100 focus:outline-none"
                    />
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="sec-new-pin"
                      className="block text-xs font-medium text-zinc-300 mb-1"
                    >
                      {pinConfigured
                        ? "PIN / Passphrase Baru *"
                        : "Buat PIN / Passphrase (min. 4 karakter) *"}
                    </label>
                    <input
                      id="sec-new-pin"
                      type="password"
                      value={newPin}
                      onChange={(e) => setNewPin(e.target.value)}
                      placeholder="Contoh: 849201 atau frasa sandi"
                      className="w-full px-3.5 py-2 text-sm bg-zinc-950/80 border border-white/15 rounded-xl text-zinc-100 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="sec-confirm-pin"
                      className="block text-xs font-medium text-zinc-300 mb-1"
                    >
                      Konfirmasi PIN Baru *
                    </label>
                    <input
                      id="sec-confirm-pin"
                      type="password"
                      value={confirmNewPin}
                      onChange={(e) => setConfirmNewPin(e.target.value)}
                      placeholder="Ulangi PIN baru..."
                      className="w-full px-3.5 py-2 text-sm bg-zinc-950/80 border border-white/15 rounded-xl text-zinc-100 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                  {pinConfigured ? (
                    <button
                      type="button"
                      disabled={secBusy}
                      onClick={() => void handleRemovePin()}
                      className="px-4 py-2 text-xs font-medium text-rose-300 hover:bg-rose-500/15 border border-rose-400/25 rounded-full transition-colors"
                    >
                      Nonaktifkan Proteksi PIN
                    </button>
                  ) : (
                    <span />
                  )}

                  <button
                    type="submit"
                    disabled={secBusy}
                    className="liquid-btn-primary px-5 py-2 text-xs font-semibold rounded-full disabled:opacity-50"
                  >
                    {secBusy
                      ? "Menyimpan..."
                      : pinConfigured
                        ? "Simpan Perubahan PIN"
                        : "Aktifkan PIN Sekarang"}
                  </button>
                </div>
              </form>
            </div>
          )}

          {tab === "sync" && (
            <div className="space-y-5">
              <div className="p-4 bg-zinc-950/60 border border-white/10 rounded-2xl space-y-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <Cloud className="w-5 h-5 text-cyan-400 shrink-0" />
                    <div>
                      <div className="text-xs font-semibold text-zinc-100">
                        Cloud Sync MUSEHUB_KV Lintas Perangkat
                      </div>
                      <div className="text-[11px] text-zinc-400 mt-0.5">
                        Status: {cloudSyncStatusLabel}
                        {lastCloudSyncIso
                          ? ` · Terakhir: ${new Date(
                              lastCloudSyncIso
                            ).toLocaleTimeString("id-ID")}`
                          : ""}
                      </div>
                    </div>
                  </div>
                </div>

                <label className="flex items-center justify-between gap-3 pt-2 border-t border-white/10 cursor-pointer">
                  <div>
                    <span className="block text-xs font-medium text-zinc-200">
                      Sinkronisasi Otomatis Akun, Shared Cortex & Prompt Vault
                    </span>
                    <span className="block text-[11px] text-zinc-400">
                      Menyimpan perubahan ke Cloudflare KV secara otomatis agar langsung tersedia di perangkat lain
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={cloudSyncEnabled}
                    onChange={(e) => onToggleCloudSync(e.target.checked)}
                    className="rounded border-white/20 bg-zinc-900 text-indigo-500 focus:ring-indigo-500"
                  />
                </label>

                <label className="flex items-center justify-between gap-3 pt-2 border-t border-white/10 cursor-pointer">
                  <div>
                    <span className="block text-xs font-medium text-zinc-200">
                      Ikut Sinkronkan Catatan Pribadi Operator ke Cloud KV
                    </span>
                    <span className="block text-[11px] text-zinc-400">
                      Matikan bila ingin Catatan & Ide tetap 100% lokal di perangkat ini saja
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={syncNotesToCloud}
                    onChange={(e) => onToggleSyncNotesToCloud(e.target.checked)}
                    className="rounded border-white/20 bg-zinc-900 text-indigo-500 focus:ring-indigo-500"
                  />
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await onPushCloudSyncNow();
                      notify(res.ok, res.message);
                    }}
                    className="liquid-btn-primary inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-full"
                  >
                    <Cloud className="w-3.5 h-3.5" />
                    Simpan ke Cloud KV Sekarang
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await onPullCloudSyncNow();
                      notify(res.ok, res.message);
                    }}
                    className="liquid-btn-glass inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium rounded-full"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Tarik Snapshot dari Cloud KV
                  </button>
                </div>
              </div>

              <div className="p-4 bg-zinc-950/60 border border-white/10 rounded-2xl flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold text-zinc-100">
                    Aplikasi Mandiri Desktop & Perangkat (PWA)
                  </div>
                  <div className="text-[11px] text-zinc-400 mt-0.5">
                    Jalankan MuseHub Studio dalam jendela aplikasi tersendiri tanpa bar alamat browser luar.
                  </div>
                </div>
                {pwaInstallPrompt ? (
                  <button
                    type="button"
                    onClick={() => void onTriggerPwaInstall()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-full transition-colors whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Install Aplikasi Sekarang
                  </button>
                ) : (
                  <span className="text-[11px] font-mono text-zinc-400">
                    Siap di-install melalui menu browser (Install MuseHub)
                  </span>
                )}
              </div>
            </div>
          )}

          {tab === "prompts" && (
            <div className="space-y-5">
              <div>
                <label
                  htmlFor="vault-objective-input"
                  className="block text-xs font-medium text-zinc-300 mb-1"
                >
                  Variabel Sasaran Saat Ini (&#123;&#123;OBJECTIVE&#125;&#125;)
                </label>
                <input
                  id="vault-objective-input"
                  type="text"
                  value={tplObjective}
                  onChange={(e) => setTplObjective(e.target.value)}
                  placeholder="Contoh: Optimasi modul sinkronisasi sesi multi-akun..."
                  className="w-full px-3.5 py-2 text-xs bg-zinc-950/80 border border-white/15 rounded-xl text-zinc-100"
                />
              </div>

              <div className="space-y-2.5">
                {promptTemplates.map((tpl) => {
                  const isBuiltIn = BUILTIN_TEMPLATE_IDS.has(tpl.id);
                  return (
                    <div
                      key={tpl.id}
                      className="p-3.5 bg-zinc-950/60 border border-white/10 rounded-2xl space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-xs font-semibold text-zinc-100">
                            {tpl.title}
                          </div>
                          <div className="text-[11px] text-zinc-400">
                            {PROMPT_CATEGORY_LABELS[tpl.category]}
                            {tpl.description ? ` · ${tpl.description}` : ""}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              const rendered = renderPromptTemplate(
                                tpl,
                                activeAccount,
                                sharedCortex,
                                tplObjective
                              );
                              onApplyPromptToActiveTab(rendered);
                              onClose();
                            }}
                            className="liquid-btn-primary inline-flex items-center gap-1 px-3 py-1 text-xs font-medium rounded-full"
                          >
                            <Sparkles className="w-3 h-3" />
                            Suntikkan ke Tab
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const rendered = renderPromptTemplate(
                                tpl,
                                activeAccount,
                                sharedCortex,
                                tplObjective
                              );
                              const ok = await copyTextSafely(rendered);
                              notify(
                                ok,
                                ok
                                  ? `Prompt "${tpl.title}" disalin.`
                                  : "Gagal menyalin ke papan klip."
                              );
                            }}
                            className="p-1.5 text-zinc-300 hover:bg-zinc-800 rounded-full"
                            aria-label={`Salin prompt ${tpl.title}`}
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          {!isBuiltIn && (
                            <button
                              type="button"
                              onClick={() => onDeletePromptTemplate(tpl.id)}
                              className="p-1.5 text-zinc-400 hover:text-rose-300 rounded-full"
                              aria-label={`Hapus template ${tpl.title}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <form
                onSubmit={handleAddTemplate}
                className="p-4 bg-zinc-950/60 border border-white/10 rounded-2xl space-y-3"
              >
                <div className="text-xs font-semibold text-zinc-100">
                  Tambah Template Prompt Baru ke Vault
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                  <input
                    type="text"
                    value={tplTitle}
                    onChange={(e) => setTplTitle(e.target.value)}
                    placeholder="Judul template..."
                    className="sm:col-span-8 px-3.5 py-1.5 text-xs bg-zinc-900 border border-white/15 rounded-xl text-zinc-100"
                  />
                  <select
                    value={tplCategory}
                    onChange={(e) =>
                      setTplCategory(e.target.value as PromptCategory)
                    }
                    className="sm:col-span-4 px-2.5 py-1.5 text-xs bg-zinc-900 border border-white/15 rounded-xl text-zinc-100"
                  >
                    {(
                      Object.keys(PROMPT_CATEGORY_LABELS) as PromptCategory[]
                    ).map((cat) => (
                      <option key={cat} value={cat}>
                        {PROMPT_CATEGORY_LABELS[cat]}
                      </option>
                    ))}
                  </select>
                </div>
                <textarea
                  rows={3}
                  value={tplContent}
                  onChange={(e) => setTplContent(e.target.value)}
                  placeholder="Tulis template prompt (mendukung variabel {{CONTAINER_ID}}, {{ACCOUNT_NAME}}, {{BOOTSTRAP_PACKET}}, {{OBJECTIVE}})..."
                  className="w-full px-3.5 py-2 text-xs bg-zinc-900 border border-white/15 rounded-xl text-zinc-100"
                />
                <button
                  type="submit"
                  className="liquid-btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-full"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Simpan ke Prompt Vault
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
