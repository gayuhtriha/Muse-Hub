import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import {
  ArrowRightLeft,
  CheckCircle2,
  Copy,
  Cpu,
  FileText,
  Globe,
  LayoutGrid,
  Lock,
  Moon,
  NotebookPen,
  Plus,
  Search,
  Settings,
  Sparkles,
  Sun,
  Users,
  X,
  Zap,
} from "lucide-react";
import type { MuseAccount } from "../utils/museWorkspaceLogic";
import type { SharedCortexState } from "../utils/sharedCortexLogic";
import {
  buildMuseWebBootstrapMarkdown,
  copyTextSafely,
} from "../utils/sharedCortexLogic";
import type { PromptTemplate } from "../utils/v52FeaturesLogic";
import {
  PROMPT_CATEGORY_LABELS,
  renderPromptTemplate,
} from "../utils/v52FeaturesLogic";
import type { MuseThemeMode } from "../utils/themeLogic";

export type CommandTargetSection =
  | "browser"
  | "workspace"
  | "bridge"
  | "cortex"
  | "notes"
  | "accounts";

interface CommandPaletteModalProps {
  open: boolean;
  accounts: MuseAccount[];
  activeAccount: MuseAccount | null;
  sharedCortex: SharedCortexState;
  promptTemplates: PromptTemplate[];
  themeMode: MuseThemeMode;
  onChangeThemeMode: (mode: MuseThemeMode) => void;
  onClose: () => void;
  onNavigateSection: (section: CommandTargetSection) => void;
  onJumpToBrowserTab: (accountId: string) => void;
  onJumpToWorkspaceAccount: (accountId: string) => void;
  onOpenQuickScratchpad: () => void;
  onOpenNewAccountModal: () => void;
  onOpenSettingsModal: (tab?: "security" | "sync" | "prompts") => void;
  onTriggerQuotaFailover: () => void;
  onInjectPromptToActiveTab: (text: string) => void;
}

interface CommandActionItem {
  id: string;
  group: string;
  label: string;
  sublabel: string;
  keywords: string;
  icon:
    | "browser"
    | "workspace"
    | "bridge"
    | "cortex"
    | "notes"
    | "accounts"
    | "copy"
    | "plus"
    | "scratchpad"
    | "settings"
    | "failover"
    | "prompt"
    | "lock"
    | "sun"
    | "moon";
  run: () => void | Promise<void>;
}

export function CommandPaletteModal({
  open,
  accounts,
  activeAccount,
  sharedCortex,
  promptTemplates,
  themeMode,
  onChangeThemeMode,
  onClose,
  onNavigateSection,
  onJumpToBrowserTab,
  onJumpToWorkspaceAccount,
  onOpenQuickScratchpad,
  onOpenNewAccountModal,
  onOpenSettingsModal,
  onTriggerQuotaFailover,
  onInjectPromptToActiveTab,
}: CommandPaletteModalProps) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [copiedFeedback, setCopiedFeedback] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActiveIndex(0);
      setCopiedFeedback(null);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const allItems = useMemo<CommandActionItem[]>(() => {
    const themeItems: CommandActionItem[] = [
      {
        id: "theme-switch-light",
        group: "Tema Apple Liquid Glass",
        label: `Tema: Light Liquid Glass${themeMode === "light" ? " (Aktif)" : ""}`,
        sublabel: "Kaca kuarsa terang bergaya Apple Daylight dengan kontras tajam",
        keywords: "tema theme light terang siang apple liquid glass",
        icon: "sun",
        run: () => {
          onChangeThemeMode("light");
          onClose();
        },
      },
      {
        id: "theme-switch-dark",
        group: "Tema Apple Liquid Glass",
        label: `Tema: Dark Liquid Glass${themeMode === "dark" ? " (Aktif)" : ""}`,
        sublabel: "Kaca obsidian spasial bergaya Apple Midnight dengan kilau tepi",
        keywords: "tema theme dark gelap malam apple liquid glass",
        icon: "moon",
        run: () => {
          onChangeThemeMode("dark");
          onClose();
        },
      },
    ];

    const quickItems: CommandActionItem[] = [
      {
        id: "act-failover",
        group: "Otomasi Produksi",
        label: "Limit Kuota → Oper Estafet ke Akun Berikutnya (Hot-Swap Failover)",
        sublabel:
          "Tandai tab aktif Cooldown 3 Jam, bangunkan kontainer segar berikutnya, & suntikkan paket konteks",
        keywords: "failover kuota habis limit cooldown oper akun berikutnya",
        icon: "failover",
        run: () => {
          onClose();
          onTriggerQuotaFailover();
        },
      },
      {
        id: "act-settings-pin",
        group: "Otomasi Produksi",
        label: "Pengaturan Tema, PIN Keamanan Edge & Cloud Sync KV",
        sublabel: "Atur tema Light/Dark, PIN akses, sinkronisasi MUSEHUB_KV lintas perangkat, & PWA",
        keywords: "pengaturan settings pin keamanan password cloud sync kv pwa tema",
        icon: "settings",
        run: () => {
          onClose();
          onOpenSettingsModal("security");
        },
      },
      {
        id: "act-settings-prompts",
        group: "Otomasi Produksi",
        label: "Kelola Pustaka Prompt Vault",
        sublabel: `Tambah atau ubah ${promptTemplates.length} template prompt lintas kontainer`,
        keywords: "prompt vault template pustaka",
        icon: "prompt",
        run: () => {
          onClose();
          onOpenSettingsModal("prompts");
        },
      },
    ];

    const promptVaultItems: CommandActionItem[] = promptTemplates.map((tpl) => ({
      id: `vault-${tpl.id}`,
      group: "Prompt Vault (1-Klik Suntikkan ke Tab Aktif)",
      label: `${tpl.title}`,
      sublabel: `${PROMPT_CATEGORY_LABELS[tpl.category]}${
        activeAccount
          ? ` → Suntikkan ke ${activeAccount.containerId}`
          : " → Salin ke Papan Klip"
      }`,
      keywords: `prompt vault ${tpl.title} ${tpl.category} ${tpl.description} suntik inject`,
      icon: "prompt",
      run: async () => {
        const rendered = renderPromptTemplate(tpl, activeAccount, sharedCortex);
        onInjectPromptToActiveTab(rendered);
        await copyTextSafely(rendered);
        setCopiedFeedback(
          activeAccount
            ? `Prompt "${tpl.title}" disuntikkan ke ${activeAccount.containerId} & disalin.`
            : `Prompt "${tpl.title}" disalin ke papan klip.`
        );
        setTimeout(() => onClose(), 700);
      },
    }));

    const navItems: CommandActionItem[] = [
      {
        id: "nav-browser",
        group: "Navigasi Ruang Kendali",
        label: "Buka Browser Akun Multi-Tab (muse.ai)",
        sublabel: "Akses langsung halaman web muse.ai per kontainer CTR-XX",
        keywords: "browser web tab muse.ai login",
        icon: "browser",
        run: () => {
          onNavigateSection("browser");
          onClose();
        },
      },
      {
        id: "nav-cortex",
        group: "Navigasi Ruang Kendali",
        label: "Buka Memori & Pola Proyek (Shared Cortex)",
        sublabel: `Kelola Global DNA, ${sharedCortex.projectCapsules.length} Kapsul Proyek, dan Episodic Bus`,
        keywords: "cortex memori pola proyek dna kapsul episodic",
        icon: "cortex",
        run: () => {
          onNavigateSection("cortex");
          onClose();
        },
      },
      {
        id: "nav-workspace",
        group: "Navigasi Ruang Kendali",
        label: "Buka Ruang Kerja Multi-Sesi (1 / 2 / 4 Panel)",
        sublabel: "Jalankan hingga 4 kontainer akun Muse AI berdampingan",
        keywords: "workspace ruang kerja panel sesi paralel",
        icon: "workspace",
        run: () => {
          onNavigateSection("workspace");
          onClose();
        },
      },
      {
        id: "nav-bridge",
        group: "Navigasi Ruang Kendali",
        label: "Buka Muse Chat Bridge",
        sublabel: "Orkestrasi diskusi & serah-terima pekerjaan lintas akun",
        keywords: "bridge muse chat relay kolaborasi",
        icon: "bridge",
        run: () => {
          onNavigateSection("bridge");
          onClose();
        },
      },
      {
        id: "nav-accounts",
        group: "Navigasi Ruang Kendali",
        label: "Buka Manajer Kontainer Akun (Bento Telemetry)",
        sublabel: `Kelola ${accounts.length} kontainer akun, kuota memori, dan pewarisan pola`,
        keywords: "manajer akun bento kontainer ctr",
        icon: "accounts",
        run: () => {
          onNavigateSection("accounts");
          onClose();
        },
      },
      {
        id: "nav-notes",
        group: "Navigasi Ruang Kendali",
        label: "Buka Studio Catatan & Ide Pribadi",
        sublabel: "Catatan lokal operator & ekspor JSON",
        keywords: "catatan ide notes markdown backup json",
        icon: "notes",
        run: () => {
          onNavigateSection("notes");
          onClose();
        },
      },
      {
        id: "act-scratchpad",
        group: "Tindakan Cepat",
        label: "Buka Laci Catatan Cepat",
        sublabel: "Catat ide mendadak tanpa meninggalkan tab aktif",
        keywords: "laci catatan cepat scratchpad ide",
        icon: "scratchpad",
        run: () => {
          onClose();
          onOpenQuickScratchpad();
        },
      },
      {
        id: "act-new-account",
        group: "Tindakan Cepat",
        label: "Tambah Kontainer Akun Muse AI Baru",
        sublabel: "Buat akun baru dengan pewarisan otomatis Global DNA & Kapsul Proyek",
        keywords: "tambah buat akun baru ctr",
        icon: "plus",
        run: () => {
          onClose();
          onOpenNewAccountModal();
        },
      },
    ];

    const tabJumpItems: CommandActionItem[] = accounts.map((acc) => ({
      id: `tab-${acc.id}`,
      group: "Lompat ke Tab Web Kontainer",
      label: `Tab Web ${acc.containerId} — ${acc.name}`,
      sublabel: `${acc.handle} · ${acc.role}`,
      keywords: `${acc.containerId} ${acc.name} ${acc.handle} ${acc.role} tab web`,
      icon: "browser",
      run: () => {
        onJumpToBrowserTab(acc.id);
        onClose();
      },
    }));

    const sessionJumpItems: CommandActionItem[] = accounts.map((acc) => ({
      id: `ws-${acc.id}`,
      group: "Buka Sesi Konsol Kontainer",
      label: `Konsol Sesi ${acc.containerId} — ${acc.name}`,
      sublabel: `Buka di Ruang Kerja Multi-Sesi (${acc.handle})`,
      keywords: `${acc.containerId} ${acc.name} ${acc.handle} konsol sesi`,
      icon: "workspace",
      run: () => {
        onJumpToWorkspaceAccount(acc.id);
        onClose();
      },
    }));

    const bootstrapCopyItems: CommandActionItem[] = accounts.map((acc) => ({
      id: `copy-boot-${acc.id}`,
      group: "Salin Paket Bootstrap Konteks (.md)",
      label: `Salin Context Handshake Packet — ${acc.name} (${acc.containerId})`,
      sublabel: "Siap ditempel ke chat muse.ai baru agar langsung paham pola proyek",
      keywords: `salin copy bootstrap markdown konteks ${acc.containerId} ${acc.name} ${acc.handle}`,
      icon: "copy",
      run: async () => {
        const packet = buildMuseWebBootstrapMarkdown(acc, sharedCortex);
        const copied = await copyTextSafely(packet);
        setCopiedFeedback(
          copied
            ? `Paket Bootstrap ${acc.containerId} (${acc.name}) berhasil disalin ke papan klip.`
            : `Papan klip dibatasi browser — buka tab Memori & Pola untuk mengunduh berkas.`
        );
        setTimeout(() => {
          onClose();
        }, 900);
      },
    }));

    return [
      ...themeItems,
      ...quickItems,
      ...promptVaultItems,
      ...navItems,
      ...tabJumpItems,
      ...sessionJumpItems,
      ...bootstrapCopyItems,
    ];
  }, [
    accounts,
    activeAccount,
    sharedCortex,
    promptTemplates,
    themeMode,
    onChangeThemeMode,
    onClose,
    onNavigateSection,
    onJumpToBrowserTab,
    onJumpToWorkspaceAccount,
    onOpenQuickScratchpad,
    onOpenNewAccountModal,
    onOpenSettingsModal,
    onTriggerQuotaFailover,
    onInjectPromptToActiveTab,
  ]);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allItems;
    return allItems.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.sublabel.toLowerCase().includes(q) ||
        item.keywords.toLowerCase().includes(q)
    );
  }, [allItems, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!open) return null;

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (filteredItems.length > 0) {
        setActiveIndex((prev) => (prev + 1) % filteredItems.length);
      }
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      if (filteredItems.length > 0) {
        setActiveIndex(
          (prev) => (prev - 1 + filteredItems.length) % filteredItems.length
        );
      }
      return;
    }
    if (e.key === "Enter") {
      const target = filteredItems[activeIndex];
      if (target) {
        e.preventDefault();
        void target.run();
      }
    }
  };

  const renderIcon = (kind: CommandActionItem["icon"]) => {
    const cls = "w-4 h-4 text-zinc-400 shrink-0";
    if (kind === "sun") return <Sun className="w-4 h-4 text-amber-400 shrink-0" />;
    if (kind === "moon") return <Moon className="w-4 h-4 text-indigo-400 shrink-0" />;
    if (kind === "failover") return <Zap className="w-4 h-4 text-amber-400 shrink-0" />;
    if (kind === "prompt") return <Sparkles className="w-4 h-4 text-indigo-400 shrink-0" />;
    if (kind === "settings") return <Settings className={cls} />;
    if (kind === "lock") return <Lock className={cls} />;
    if (kind === "browser") return <Globe className={cls} />;
    if (kind === "workspace") return <LayoutGrid className={cls} />;
    if (kind === "bridge") return <ArrowRightLeft className={cls} />;
    if (kind === "cortex") return <Cpu className={cls} />;
    if (kind === "notes") return <FileText className={cls} />;
    if (kind === "accounts") return <Users className={cls} />;
    if (kind === "copy") return <Copy className={cls} />;
    if (kind === "scratchpad") return <NotebookPen className={cls} />;
    return <Plus className={cls} />;
  };

  let lastGroup = "";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Palet Perintah Cepat MuseHub"
      onKeyDown={handleKeyDown}
      className="fixed inset-0 z-50 flex items-start justify-center liquid-modal-backdrop p-4 pt-16 sm:pt-24"
    >
      <div
        className="fixed inset-0"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full max-w-xl liquid-glass-modal rounded-3xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-white/10 flex items-center gap-3">
          <Search className="w-4 h-4 text-zinc-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Ketik perintah, tema Light/Dark, Prompt Vault, akun CTR-XX..."
            className="flex-1 bg-transparent text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup palet perintah"
            className="p-1.5 text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/70 rounded-full transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {copiedFeedback && (
          <div
            role="status"
            className="px-5 py-2.5 bg-emerald-500/15 border-b border-emerald-400/30 text-xs text-emerald-200 flex items-center gap-2"
          >
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{copiedFeedback}</span>
          </div>
        )}

        <div className="max-h-96 overflow-y-auto p-2.5 space-y-1">
          {filteredItems.length === 0 ? (
            <div className="py-10 text-center text-xs text-zinc-500">
              Tidak ada perintah atau template prompt yang cocok.
            </div>
          ) : (
            filteredItems.map((item, idx) => {
              const showGroupHeader = item.group !== lastGroup;
              lastGroup = item.group;
              const isFocused = idx === activeIndex;

              return (
                <div key={item.id}>
                  {showGroupHeader && (
                    <div className="px-3 pt-2.5 pb-1 text-[11px] font-semibold text-zinc-500">
                      {item.group}
                    </div>
                  )}
                  <button
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => void item.run()}
                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-left transition-all ${
                      isFocused
                        ? "bg-indigo-500/15 border border-indigo-400/35 text-zinc-100"
                        : "hover:bg-zinc-800/60 text-zinc-300 border border-transparent"
                    }`}
                  >
                    {renderIcon(item.icon)}
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-zinc-100 truncate">
                        {item.label}
                      </div>
                      <div className="text-[11px] text-zinc-400 truncate mt-0.5">
                        {item.sublabel}
                      </div>
                    </div>
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
