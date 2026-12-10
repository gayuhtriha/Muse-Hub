/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  ArrowRightLeft,
  CheckCircle2,
  Clock,
  Cpu,
  FileText,
  Globe,
  Layers,
  LayoutGrid,
  Lock,
  Menu,
  Moon,
  NotebookPen,
  PanelLeftClose,
  PanelLeftOpen,
  PauseCircle,
  Plus,
  RotateCcw,
  Search,
  Settings,
  ShieldAlert,
  Sun,
  Users,
  X,
} from "lucide-react";
import {
  INITIAL_BRIDGE_CHANNELS,
  INITIAL_MUSE_ACCOUNTS,
  INITIAL_OPERATOR_NOTES,
  INITIAL_SHARED_CORTEX,
  purgeLegacyDummySeedData,
} from "./data/seedWorkspace";
import type {
  BridgeChannel,
  BridgeMessage,
  MuseAccount,
  NewAccountInput,
  NewBridgeInput,
  SessionMessage,
  WorkspaceLayoutMode,
} from "./utils/museWorkspaceLogic";
import {
  appendAccountMessage,
  appendBoundedMemoryNote,
  formatTimeShort,
  forwardMessageBetweenAccounts,
  getNextAvailableContainerId,
  getNextRelayAccounts,
  normalizeHandle,
} from "./utils/museWorkspaceLogic";
import type { BrowserTabState } from "./utils/museBrowserLogic";
import {
  DEFAULT_MAX_ACTIVE_IFRAMES,
  clampMaxActiveIframes,
  createDefaultBrowserTab,
  goBackBrowserTab,
  goForwardBrowserTab,
  hibernateBrowserTab,
  navigateBrowserTab,
  openOrFocusBrowserTab,
  rebalanceActiveTabs,
  reloadBrowserTab,
  syncInternalTabNavigation,
  wakeAndFocusBrowserTab,
} from "./utils/museBrowserLogic";
import type { NewNoteInput, OperatorNote } from "./utils/operatorNotesLogic";
import {
  addNoteChecklistItem,
  appendQuickTextToNote,
  createOperatorNote,
  mergeWorkspaceBackupPayload,
  previewWorkspaceBackupMerge,
  removeNoteChecklistItem,
  toggleNoteChecklistItem,
  toggleNotePin,
  validateWorkspaceBackupPayload,
} from "./utils/operatorNotesLogic";
import type {
  DistilledPatternPayload,
  NewProjectCapsuleInput,
  ProjectCapsule,
  SharedCortexState,
} from "./utils/sharedCortexLogic";
import {
  ACCENT_COLOR_OPTIONS,
  appendEpisodicEntry,
  clampGlobalDna,
  composeEffectiveAgentMemory,
  copyTextSafely,
  createProjectCapsule,
  isValidSharedCortexState,
  mergeDistilledPatternIntoCapsule,
  normalizeAccentColor,
  promoteNoteToCapsule,
} from "./utils/sharedCortexLogic";
import type {
  NewPromptTemplateInput,
  PromptTemplate,
} from "./utils/v52FeaturesLogic";
import {
  DEFAULT_PROMPT_TEMPLATES,
  clearExpiredCooldowns,
  createPromptTemplate,
  isAccountInCooldown,
  planQuotaFailover,
} from "./utils/v52FeaturesLogic";
import type { MuseThemeMode } from "./utils/themeLogic";
import {
  applyThemeToDocument,
  loadInitialThemeMode,
  toggleThemeMode,
} from "./utils/themeLogic";
import { MuseBrowserView } from "./components/MuseBrowserView";
import { MultiSessionWorkspace } from "./components/MultiSessionWorkspace";
import { MuseChatBridgeView } from "./components/MuseChatBridgeView";
import type { PendingRelayTurnState } from "./components/MuseChatBridgeView";
import { SharedCortexView } from "./components/SharedCortexView";
import { OperatorNotesView } from "./components/OperatorNotesView";
import type { BackupImportPreviewResult } from "./components/OperatorNotesView";
import { QuickScratchpadDrawer } from "./components/QuickScratchpadDrawer";
import { AccountManagerView } from "./components/AccountManagerView";
import { AccountFormModal } from "./components/AccountFormModal";
import { AccountAvatar } from "./components/AccountAvatar";
import { CommandPaletteModal } from "./components/CommandPaletteModal";
import {
  type BeforeInstallPromptEvent,
  EdgePinLockOverlay,
  SecurityAndSyncModal,
} from "./components/SecurityAndSyncModal";

type ActiveSection =
  | "browser"
  | "workspace"
  | "bridge"
  | "cortex"
  | "notes"
  | "accounts";

const STORAGE_KEY = "musehub_workspace_state_v5";
const LEGACY_STORAGE_KEY_V4 = "musehub_workspace_state_v4";
const LEGACY_STORAGE_KEY_V3 = "musehub_workspace_state_v3";
const CLOUD_SYNC_PREFS_KEY = "musehub_cloud_sync_prefs_v52";
const SKIP_FIRST_PIN_SESSION_KEY = "musehub_skip_first_pin_v52";

function buildInitialBrowserTabs(accounts: MuseAccount[]): BrowserTabState[] {
  return accounts
    .slice(0, 3)
    .map((acc) =>
      createDefaultBrowserTab(acc.id, acc.portalUrl || "https://muse.ai/")
    );
}

function hydrateAccountsWithCortexDefaults(
  rawAccounts: MuseAccount[],
  cortex: SharedCortexState
): MuseAccount[] {
  const defaultCapsuleIds = cortex.projectCapsules.map((c) => c.id);
  return rawAccounts.map((acc, idx) => ({
    ...acc,
    accentColor: acc.accentColor
      ? normalizeAccentColor(acc.accentColor)
      : ACCENT_COLOR_OPTIONS[idx % ACCENT_COLOR_OPTIONS.length].key,
    inheritGlobalDna: acc.inheritGlobalDna !== false,
    subscribedCapsuleIds: Array.isArray(acc.subscribedCapsuleIds)
      ? acc.subscribedCapsuleIds
      : defaultCapsuleIds,
  }));
}

interface PersistedWorkspaceState {
  accounts: MuseAccount[];
  bridges: BridgeChannel[];
  layoutMode: WorkspaceLayoutMode;
  paneAccountIds: string[];
  browserTabs: BrowserTabState[];
  activeTabAccountId: string;
  maxActiveIframes: number;
  operatorNotes: OperatorNote[];
  sharedCortex: SharedCortexState;
  promptTemplates: PromptTemplate[];
  updatedAtMs: number;
}

function hydratePromptTemplates(raw?: unknown): PromptTemplate[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return DEFAULT_PROMPT_TEMPLATES;
  }
  const valid = raw.filter(
    (item): item is PromptTemplate =>
      Boolean(item) &&
      typeof item === "object" &&
      typeof (item as PromptTemplate).id === "string" &&
      typeof (item as PromptTemplate).title === "string" &&
      typeof (item as PromptTemplate).content === "string"
  );
  if (valid.length === 0) return DEFAULT_PROMPT_TEMPLATES;
  const existingIds = new Set(valid.map((v) => v.id));
  const missingBuiltIns = DEFAULT_PROMPT_TEMPLATES.filter(
    (b) => !existingIds.has(b.id)
  );
  return [...missingBuiltIns, ...valid];
}

function loadCloudSyncPrefs(): {
  cloudSyncEnabled: boolean;
  syncNotesToCloud: boolean;
} {
  try {
    const raw = window.localStorage.getItem(CLOUD_SYNC_PREFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as {
        cloudSyncEnabled?: boolean;
        syncNotesToCloud?: boolean;
      };
      return {
        cloudSyncEnabled: parsed.cloudSyncEnabled !== false,
        syncNotesToCloud: Boolean(parsed.syncNotesToCloud),
      };
    }
  } catch {
    // Ignore localStorage error
  }
  return { cloudSyncEnabled: true, syncNotesToCloud: false };
}

function loadInitialState(): PersistedWorkspaceState {
  try {
    const raw =
      window.localStorage.getItem(STORAGE_KEY) ??
      window.localStorage.getItem(LEGACY_STORAGE_KEY_V4) ??
      window.localStorage.getItem(LEGACY_STORAGE_KEY_V3);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedWorkspaceState>;
      if (Array.isArray(parsed.accounts) && Array.isArray(parsed.bridges)) {
        const rawCortex: SharedCortexState = isValidSharedCortexState(
          parsed.sharedCortex
        )
          ? parsed.sharedCortex
          : INITIAL_SHARED_CORTEX;
        const rawNotes = Array.isArray(parsed.operatorNotes)
          ? parsed.operatorNotes
          : INITIAL_OPERATOR_NOTES;

        const purged = purgeLegacyDummySeedData({
          accounts: parsed.accounts,
          bridges: parsed.bridges,
          operatorNotes: rawNotes,
          sharedCortex: rawCortex,
        });

        const hydratedAccounts = hydrateAccountsWithCortexDefaults(
          purged.accounts,
          purged.sharedCortex
        );
        const validAccountIds = new Set(hydratedAccounts.map((a) => a.id));

        const loadedMaxIframes = clampMaxActiveIframes(
          typeof parsed.maxActiveIframes === "number"
            ? parsed.maxActiveIframes
            : DEFAULT_MAX_ACTIVE_IFRAMES
        );

        const filteredStoredTabs = Array.isArray(parsed.browserTabs)
          ? parsed.browserTabs.filter((t) => validAccountIds.has(t.accountId))
          : [];

        const rawTabs =
          filteredStoredTabs.length > 0
            ? filteredStoredTabs.map((t, idx) => ({
                ...t,
                frameUrl: t.frameUrl || t.currentUrl || "https://muse.ai/",
                reloadNonce:
                  typeof t.reloadNonce === "number" ? t.reloadNonce : 0,
                status:
                  t.status === "hibernated"
                    ? ("hibernated" as const)
                    : ("active" as const),
                lastAccessedAt:
                  typeof t.lastAccessedAt === "number" ? t.lastAccessedAt : idx,
              }))
            : buildInitialBrowserTabs(hydratedAccounts);

        const resolvedActiveTabId =
          parsed.activeTabAccountId &&
          validAccountIds.has(parsed.activeTabAccountId)
            ? parsed.activeTabAccountId
            : rawTabs[0]?.accountId || hydratedAccounts[0]?.id || "";

        const tabs = rebalanceActiveTabs(
          rawTabs,
          resolvedActiveTabId,
          loadedMaxIframes
        );

        const cleanPaneIds = Array.isArray(parsed.paneAccountIds)
          ? parsed.paneAccountIds.filter((id) => validAccountIds.has(id))
          : [];

        return {
          accounts: hydratedAccounts,
          bridges: purged.bridges,
          layoutMode:
            parsed.layoutMode === 1 ||
            parsed.layoutMode === 2 ||
            parsed.layoutMode === 4
              ? parsed.layoutMode
              : 2,
          paneAccountIds:
            cleanPaneIds.length > 0
              ? cleanPaneIds
              : hydratedAccounts.map((a) => a.id),
          browserTabs: tabs,
          activeTabAccountId: resolvedActiveTabId,
          maxActiveIframes: loadedMaxIframes,
          operatorNotes: purged.operatorNotes,
          sharedCortex: purged.sharedCortex,
          promptTemplates: hydratePromptTemplates(parsed.promptTemplates),
          updatedAtMs:
            typeof parsed.updatedAtMs === "number" && parsed.updatedAtMs > 0
              ? parsed.updatedAtMs
              : 0,
        };
      }
    }
  } catch {
    // Fallback cleanly to deterministic empty workspace
  }

  const seedTabs = buildInitialBrowserTabs(INITIAL_MUSE_ACCOUNTS);
  return {
    accounts: INITIAL_MUSE_ACCOUNTS,
    bridges: INITIAL_BRIDGE_CHANNELS,
    layoutMode: 2,
    paneAccountIds: INITIAL_MUSE_ACCOUNTS.map((a) => a.id),
    browserTabs: seedTabs,
    activeTabAccountId: seedTabs[0]?.accountId ?? "",
    maxActiveIframes: DEFAULT_MAX_ACTIVE_IFRAMES,
    operatorNotes: INITIAL_OPERATOR_NOTES,
    sharedCortex: INITIAL_SHARED_CORTEX,
    promptTemplates: DEFAULT_PROMPT_TEMPLATES,
    updatedAtMs: 0,
  };
}

function getInitialSectionFromUrl(): ActiveSection {
  try {
    const params = new URLSearchParams(window.location.search);
    const v = params.get("view");
    if (
      v === "browser" ||
      v === "bridge" ||
      v === "cortex" ||
      v === "notes" ||
      v === "accounts" ||
      v === "workspace"
    ) {
      return v;
    }
  } catch {
    // Default to browser
  }
  return "browser";
}

export default function App() {
  const [initial] = useState<PersistedWorkspaceState>(() => loadInitialState());
  const [initialSyncPrefs] = useState(() => loadCloudSyncPrefs());
  const [themeMode, setThemeMode] = useState<MuseThemeMode>(() =>
    loadInitialThemeMode()
  );

  const [activeSection, setActiveSection] = useState<ActiveSection>(() =>
    getInitialSectionFromUrl()
  );
  const [accounts, setAccounts] = useState<MuseAccount[]>(initial.accounts);
  const [bridges, setBridges] = useState<BridgeChannel[]>(initial.bridges);
  const [sharedCortex, setSharedCortex] = useState<SharedCortexState>(
    initial.sharedCortex
  );
  const [promptTemplates, setPromptTemplates] = useState<PromptTemplate[]>(
    initial.promptTemplates
  );
  const [layoutMode, setLayoutMode] = useState<WorkspaceLayoutMode>(
    initial.layoutMode
  );
  const [paneAccountIds, setPaneAccountIds] = useState<string[]>(
    initial.paneAccountIds
  );
  const [browserTabs, setBrowserTabs] = useState<BrowserTabState[]>(
    initial.browserTabs
  );
  const [activeTabAccountId, setActiveTabAccountId] = useState<string>(
    initial.activeTabAccountId
  );
  const [maxActiveIframes, setMaxActiveIframes] = useState<number>(
    initial.maxActiveIframes
  );

  // Standalone Personal Notes & Idea Board (100% isolated from automatic Muse AI calls)
  const [operatorNotes, setOperatorNotes] = useState<OperatorNote[]>(
    initial.operatorNotes
  );
  const [selectedNoteId, setSelectedNoteId] = useState<string>(
    initial.operatorNotes[0]?.id ?? ""
  );
  const [scratchpadOpen, setScratchpadOpen] = useState(false);

  const [selectedBridgeId, setSelectedBridgeId] = useState<string>(
    initial.bridges[0]?.id ?? ""
  );
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);

  // Edge PIN Security Gate, Cloud KV Sync, Iframe Inject Bridge & PWA State
  const [authLoaded, setAuthLoaded] = useState(false);
  const [pinConfigured, setPinConfigured] = useState(false);
  const [authenticated, setAuthenticated] = useState(true);
  const [skippedFirstPinSetup, setSkippedFirstPinSetup] = useState<boolean>(
    () => {
      try {
        return (
          window.sessionStorage.getItem(SKIP_FIRST_PIN_SESSION_KEY) === "1"
        );
      } catch {
        return false;
      }
    }
  );
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<
    "security" | "sync" | "prompts"
  >("security");

  const [cloudSyncEnabled, setCloudSyncEnabled] = useState<boolean>(
    initialSyncPrefs.cloudSyncEnabled
  );
  const [syncNotesToCloud, setSyncNotesToCloud] = useState<boolean>(
    initialSyncPrefs.syncNotesToCloud
  );
  const [cloudSyncStatusLabel, setCloudSyncStatusLabel] =
    useState<string>("Siap tersambung");
  const [lastCloudSyncIso, setLastCloudSyncIso] = useState<string | null>(null);
  const [pendingInjectPayload, setPendingInjectPayload] = useState<{
    containerId: string;
    text: string;
    nonce: number;
  } | null>(null);
  const [pwaInstallPrompt, setPwaInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);

  const localUpdatedAtMsRef = useRef<number>(initial.updatedAtMs);
  const initialCloudPullDoneRef = useRef<boolean>(false);
  const suppressNextCloudAutoPushRef = useRef<boolean>(false);

  // Account Modal state
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [confirmClearPending, setConfirmClearPending] = useState(false);
  const [editingAccount, setEditingAccount] = useState<MuseAccount | null>(
    null
  );

  // Async states, AbortController refs, per-turn confirmation, & session quota telemetry
  const [loadingByAccount, setLoadingByAccount] = useState<
    Record<string, boolean>
  >({});
  const [errorByAccount, setErrorByAccount] = useState<
    Record<string, string | null>
  >({});
  const [activeRelayStepLabel, setActiveRelayStepLabel] = useState<
    string | null
  >(null);
  const [bridgeError, setBridgeError] = useState<string | null>(null);

  const [sessionTelemetry, setSessionTelemetry] = useState<{
    apiCallCount: number;
    estimatedTokens: number;
  }>({
    apiCallCount: 0,
    estimatedTokens: 0,
  });

  const [pausePerTurn, setPausePerTurn] = useState<boolean>(false);
  const pausePerTurnRef = useRef<boolean>(false);
  const [pendingRelayTurn, setPendingRelayTurn] =
    useState<PendingRelayTurnState | null>(null);
  const pendingRelayTurnRef = useRef<PendingRelayTurnState | null>(null);
  const pendingRelayResolverRef = useRef<
    ((decision: { proceed: boolean; instruction: string }) => void) | null
  >(null);

  const accountAbortControllersRef = useRef<
    Record<string, AbortController | undefined>
  >({});
  const bridgeAbortControllerRef = useRef<AbortController | null>(null);
  const relayStopRequestedRef = useRef<boolean>(false);

  const activeAccount =
    accounts.find((a) => a.id === activeTabAccountId) ?? accounts[0] ?? null;

  // Apply Dark / Light Liquid Glass theme to <html> & <meta name="theme-color">
  useEffect(() => {
    applyThemeToDocument(themeMode);
  }, [themeMode]);

  const handleSetThemeMode = (nextMode: MuseThemeMode) => {
    setThemeMode(nextMode);
  };

  const handleToggleThemeMode = () => {
    setThemeMode((prev) => toggleThemeMode(prev));
  };

  const recordApiUsage = (estimatedTokens: number) => {
    const safeTokens = Math.max(1, Math.round(estimatedTokens));
    setSessionTelemetry((prev) => ({
      apiCallCount: prev.apiCallCount + 1,
      estimatedTokens: prev.estimatedTokens + safeTokens,
    }));
  };

  const isAbortError = (err: unknown): boolean =>
    (err instanceof DOMException && err.name === "AbortError") ||
    (err instanceof Error && err.name === "AbortError");

  useEffect(() => {
    pausePerTurnRef.current = pausePerTurn;
  }, [pausePerTurn]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        CLOUD_SYNC_PREFS_KEY,
        JSON.stringify({ cloudSyncEnabled, syncNotesToCloud })
      );
    } catch {
      // Ignore quota errors
    }
  }, [cloudSyncEnabled, syncNotesToCloud]);

  useEffect(() => {
    try {
      const hasContent =
        accounts.length > 0 ||
        bridges.length > 0 ||
        operatorNotes.length > 0 ||
        sharedCortex.projectCapsules.length > 0 ||
        sharedCortex.episodicBus.length > 0 ||
        Boolean(sharedCortex.globalEngineeringDna.trim());
      if (hasContent || localUpdatedAtMsRef.current > 0) {
        localUpdatedAtMsRef.current = Date.now();
      }
      const payload: PersistedWorkspaceState = {
        accounts,
        bridges,
        layoutMode,
        paneAccountIds,
        browserTabs,
        activeTabAccountId,
        maxActiveIframes,
        operatorNotes,
        sharedCortex,
        promptTemplates,
        updatedAtMs: localUpdatedAtMsRef.current,
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota issues
    }
  }, [
    accounts,
    bridges,
    layoutMode,
    paneAccountIds,
    browserTabs,
    activeTabAccountId,
    maxActiveIframes,
    operatorNotes,
    sharedCortex,
    promptTemplates,
  ]);

  // 1. Check Edge PIN Gate status on mount
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/auth/status");
        if (!res.ok) {
          if (!cancelled) setAuthLoaded(true);
          return;
        }
        const data = (await res.json()) as {
          pinConfigured?: boolean;
          authenticated?: boolean;
        };
        if (!cancelled) {
          setPinConfigured(Boolean(data.pinConfigured));
          setAuthenticated(
            data.pinConfigured ? Boolean(data.authenticated) : true
          );
          setAuthLoaded(true);
        }
      } catch {
        if (!cancelled) setAuthLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // 2. Apply Cloud KV Snapshot helper
  const applyIncomingCloudSnapshot = useCallback(
    (snapshot: {
      updatedAtMs?: number;
      updatedAtIso?: string;
      syncNotesToCloud?: boolean;
      accounts?: MuseAccount[];
      bridges?: BridgeChannel[];
      sharedCortex?: SharedCortexState;
      promptTemplates?: PromptTemplate[];
      operatorNotes?: OperatorNote[];
    }) => {
      suppressNextCloudAutoPushRef.current = true;
      const rawCortex = isValidSharedCortexState(snapshot.sharedCortex)
        ? snapshot.sharedCortex
        : INITIAL_SHARED_CORTEX;
      const incomingAccounts = Array.isArray(snapshot.accounts)
        ? snapshot.accounts
        : [];
      const incomingBridges = Array.isArray(snapshot.bridges)
        ? snapshot.bridges
        : [];
      const incomingNotes = Array.isArray(snapshot.operatorNotes)
        ? snapshot.operatorNotes
        : operatorNotes;

      const purged = purgeLegacyDummySeedData({
        accounts: incomingAccounts,
        bridges: incomingBridges,
        operatorNotes: incomingNotes,
        sharedCortex: rawCortex,
      });

      const hydratedAccs = hydrateAccountsWithCortexDefaults(
        purged.accounts,
        purged.sharedCortex
      );
      const nextTabs = rebalanceActiveTabs(
        buildInitialBrowserTabs(hydratedAccs),
        hydratedAccs[0]?.id ?? "",
        maxActiveIframes
      );

      setSharedCortex(purged.sharedCortex);
      setAccounts(hydratedAccs);
      setBridges(purged.bridges);
      setPromptTemplates(hydratePromptTemplates(snapshot.promptTemplates));
      setPaneAccountIds(hydratedAccs.map((a) => a.id));
      setBrowserTabs(nextTabs);
      setActiveTabAccountId(nextTabs[0]?.accountId ?? "");
      if (purged.bridges[0]) {
        setSelectedBridgeId(purged.bridges[0].id);
      }
      if (snapshot.syncNotesToCloud && Array.isArray(snapshot.operatorNotes)) {
        setOperatorNotes(purged.operatorNotes);
        setSelectedNoteId(purged.operatorNotes[0]?.id ?? "");
      }
      if (typeof snapshot.updatedAtMs === "number") {
        localUpdatedAtMsRef.current = snapshot.updatedAtMs;
      }
      if (snapshot.updatedAtIso) {
        setLastCloudSyncIso(snapshot.updatedAtIso);
      }
    },
    [maxActiveIframes, operatorNotes]
  );

  const handlePullCloudSyncNow = useCallback(async (): Promise<{
    ok: boolean;
    message: string;
  }> => {
    try {
      setCloudSyncStatusLabel("Menarik dari Cloud KV...");
      const res = await fetch("/api/muse/workspace-sync");
      if (res.status === 401) {
        setAuthenticated(false);
        setCloudSyncStatusLabel("Terkunci PIN");
        return { ok: false, message: "Sesi terkunci PIN keamanan." };
      }
      const data = (await res.json()) as {
        ok?: boolean;
        hasSnapshot?: boolean;
        snapshot?: {
          updatedAtMs?: number;
          updatedAtIso?: string;
          syncNotesToCloud?: boolean;
          accounts?: MuseAccount[];
          bridges?: BridgeChannel[];
          sharedCortex?: SharedCortexState;
          promptTemplates?: PromptTemplate[];
          operatorNotes?: OperatorNote[];
        };
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setCloudSyncStatusLabel("Gagal menarik Cloud KV");
        return {
          ok: false,
          message: data.error || "Gagal membaca snapshot dari MUSEHUB_KV.",
        };
      }
      if (!data.hasSnapshot || !data.snapshot) {
        setCloudSyncStatusLabel("Cloud KV siap (belum ada snapshot)");
        return {
          ok: false,
          message: "Belum ada snapshot ruang kerja tersimpan di MUSEHUB_KV.",
        };
      }
      applyIncomingCloudSnapshot(data.snapshot);
      setCloudSyncStatusLabel("Tersinkron dari Cloud KV");
      return {
        ok: true,
        message: "Ruang kerja berhasil disinkronkan dari Cloud KV.",
      };
    } catch {
      setCloudSyncStatusLabel("Offline / Lokal");
      return { ok: false, message: "Gagal menghubungi endpoint Cloud Sync." };
    }
  }, [applyIncomingCloudSnapshot]);

  const handlePushCloudSyncNow = useCallback(async (): Promise<{
    ok: boolean;
    message: string;
  }> => {
    try {
      setCloudSyncStatusLabel("Menyimpan ke Cloud KV...");
      const nowMs = Date.now();
      localUpdatedAtMsRef.current = nowMs;
      const res = await fetch("/api/muse/workspace-sync", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "MuseHub",
        },
        body: JSON.stringify({
          updatedAtMs: nowMs,
          syncNotesToCloud,
          accounts,
          bridges,
          sharedCortex,
          promptTemplates,
          operatorNotes: syncNotesToCloud ? operatorNotes : undefined,
        }),
      });
      if (res.status === 401) {
        setAuthenticated(false);
        setCloudSyncStatusLabel("Terkunci PIN");
        return { ok: false, message: "Sesi terkunci PIN keamanan." };
      }
      const data = (await res.json()) as {
        ok?: boolean;
        updatedAtIso?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setCloudSyncStatusLabel("Gagal sinkron Cloud KV");
        return {
          ok: false,
          message: data.error || "Gagal menyimpan ke MUSEHUB_KV.",
        };
      }
      if (data.updatedAtIso) {
        setLastCloudSyncIso(data.updatedAtIso);
      }
      setCloudSyncStatusLabel("Tersimpan di Cloud KV");
      return {
        ok: true,
        message: "Snapshot ruang kerja berhasil disimpan ke MUSEHUB_KV.",
      };
    } catch {
      setCloudSyncStatusLabel("Offline / Lokal");
      return { ok: false, message: "Gagal menghubungi layanan Cloud KV." };
    }
  }, [
    accounts,
    bridges,
    operatorNotes,
    promptTemplates,
    sharedCortex,
    syncNotesToCloud,
  ]);

  // Auto-pull once after unlock if Cloud Sync is enabled
  useEffect(() => {
    if (!authLoaded || !authenticated || initialCloudPullDoneRef.current) {
      return;
    }
    initialCloudPullDoneRef.current = true;
    if (!cloudSyncEnabled) return;

    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/muse/workspace-sync");
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as {
          ok?: boolean;
          hasSnapshot?: boolean;
          snapshot?: {
            updatedAtMs?: number;
            updatedAtIso?: string;
            syncNotesToCloud?: boolean;
            accounts?: MuseAccount[];
            bridges?: BridgeChannel[];
            sharedCortex?: SharedCortexState;
            promptTemplates?: PromptTemplate[];
            operatorNotes?: OperatorNote[];
          };
        };
        if (!data.ok || !data.hasSnapshot || !data.snapshot || cancelled) {
          setCloudSyncStatusLabel("Cloud KV aktif");
          return;
        }
        const remoteMs = data.snapshot.updatedAtMs ?? 0;
        const localEmpty =
          accounts.length === 0 &&
          sharedCortex.projectCapsules.length === 0 &&
          bridges.length === 0;
        const remoteHasData =
          (data.snapshot.accounts?.length ?? 0) > 0 ||
          (data.snapshot.sharedCortex?.projectCapsules?.length ?? 0) > 0;

        if (
          (localEmpty && remoteHasData) ||
          (remoteMs > localUpdatedAtMsRef.current && remoteHasData)
        ) {
          applyIncomingCloudSnapshot(data.snapshot);
          setCloudSyncStatusLabel("Dipulihkan dari Cloud KV");
        } else {
          if (data.snapshot.updatedAtIso) {
            setLastCloudSyncIso(data.snapshot.updatedAtIso);
          }
          setCloudSyncStatusLabel("Cloud KV aktif");
        }
      } catch {
        // Silent fallback to local state
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    accounts.length,
    applyIncomingCloudSnapshot,
    authLoaded,
    authenticated,
    bridges.length,
    cloudSyncEnabled,
    sharedCortex.projectCapsules.length,
  ]);

  // Debounced auto-push to Cloud KV on workspace edits
  useEffect(() => {
    if (
      !authLoaded ||
      !authenticated ||
      !cloudSyncEnabled ||
      !initialCloudPullDoneRef.current
    ) {
      return;
    }
    if (suppressNextCloudAutoPushRef.current) {
      suppressNextCloudAutoPushRef.current = false;
      return;
    }
    const hasDataToSync =
      accounts.length > 0 ||
      bridges.length > 0 ||
      sharedCortex.projectCapsules.length > 0 ||
      sharedCortex.episodicBus.length > 0 ||
      Boolean(sharedCortex.globalEngineeringDna.trim()) ||
      promptTemplates.length > DEFAULT_PROMPT_TEMPLATES.length ||
      (syncNotesToCloud && operatorNotes.length > 0);

    if (!hasDataToSync) return;

    const timer = window.setTimeout(() => {
      void handlePushCloudSyncNow();
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [
    accounts,
    authLoaded,
    authenticated,
    bridges,
    cloudSyncEnabled,
    handlePushCloudSyncNow,
    operatorNotes,
    promptTemplates,
    sharedCortex,
    syncNotesToCloud,
  ]);

  // 3. Auto-clear expired quota cooldowns every 30s
  useEffect(() => {
    const interval = window.setInterval(() => {
      setAccounts((prev) => {
        const res = clearExpiredCooldowns(prev, Date.now());
        return res.changed ? res.accounts : prev;
      });
    }, 30_000);
    return () => window.clearInterval(interval);
  }, []);

  // 4. PWA beforeinstallprompt listener
  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setPwaInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  const handleTriggerPwaInstall = async () => {
    if (!pwaInstallPrompt) return;
    await pwaInstallPrompt.prompt();
    await pwaInstallPrompt.userChoice.catch(() => null);
    setPwaInstallPrompt(null);
  };

  // Global Ctrl+K / Cmd+K Command Palette Shortcut
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCommandPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, []);

  const nowTime = () => formatTimeShort(new Date().toISOString());

  const openSettingsWithTab = (
    tab: "security" | "sync" | "prompts" = "security"
  ) => {
    setSettingsInitialTab(tab);
    setSettingsModalOpen(true);
    setMobileDrawerOpen(false);
  };

  // --- Prompt Vault & 1-Click Iframe Inject Handlers ---
  const handleCreatePromptTemplate = (input: NewPromptTemplateInput) => {
    const created = createPromptTemplate(input, nowTime());
    setPromptTemplates((prev) => [...prev, created]);
  };

  const handleDeletePromptTemplate = (templateId: string) => {
    setPromptTemplates((prev) => prev.filter((t) => t.id !== templateId));
  };

  const handleInjectPromptToActiveTab = (renderedPrompt: string) => {
    const target =
      accounts.find((a) => a.id === activeTabAccountId) ?? accounts[0] ?? null;
    void copyTextSafely(renderedPrompt);
    if (!target) return;
    setBrowserTabs((prev) =>
      openOrFocusBrowserTab(
        prev,
        target.id,
        target.portalUrl || "https://muse.ai/",
        maxActiveIframes,
        Date.now()
      )
    );
    setActiveTabAccountId(target.id);
    setActiveSection("browser");
    setPendingInjectPayload({
      containerId: target.containerId,
      text: renderedPrompt,
      nonce: Date.now(),
    });
  };

  // --- Hot-Swap Quota Failover & Cooldown Handler ---
  const handleTriggerQuotaFailover = (
    fromAccountId: string,
    cooldownMinutes: number,
    checkpointNote: string
  ): { ok: boolean; message: string } => {
    const outcome = planQuotaFailover({
      accounts,
      fromAccountId,
      sharedCortex,
      cooldownMinutes,
      checkpointNote,
      nowMs: Date.now(),
      timestampLabel: nowTime(),
    });

    if (!outcome.ok) {
      return {
        ok: false,
        message: outcome.error || "Gagal menjalankan oper estafet kuota.",
      };
    }

    setAccounts(outcome.updatedAccounts);
    setSharedCortex(outcome.updatedCortex);
    void copyTextSafely(outcome.handoffPacket);

    if (outcome.nextAccount) {
      const nextAcc = outcome.nextAccount;
      setBrowserTabs((prev) =>
        openOrFocusBrowserTab(
          prev,
          nextAcc.id,
          nextAcc.portalUrl || "https://muse.ai/",
          maxActiveIframes,
          Date.now()
        )
      );
      setActiveTabAccountId(nextAcc.id);
      setActiveSection("browser");
      setPendingInjectPayload({
        containerId: nextAcc.containerId,
        text: outcome.handoffPacket,
        nonce: Date.now(),
      });
      return {
        ok: true,
        message: `Estafet kuota aktif ke ${nextAcc.containerId} (${nextAcc.name}). Paket konteks telah disalin & disuntikkan ke tab tujuan.`,
      };
    }

    return {
      ok: true,
      message:
        "Akun ditandai Cooldown & paket konteks disimpan ke papan klip. Tambahkan kontainer akun cadangan untuk failover instan.",
    };
  };

  const handleClearAccountCooldown = (accountId: string) => {
    setAccounts((prev) =>
      prev.map((acc) =>
        acc.id === accountId
          ? {
              ...acc,
              status: "active",
              cooldownUntilMs: undefined,
              cooldownReason: undefined,
              lastActiveAt: nowTime(),
            }
          : acc
      )
    );
  };

  const handleAbortAccountRequest = (accountId: string) => {
    const existing = accountAbortControllersRef.current[accountId];
    if (existing) {
      existing.abort();
      delete accountAbortControllersRef.current[accountId];
    }
    setLoadingByAccount((prev) => ({ ...prev, [accountId]: false }));
  };

  const requestIsolatedAccountReply = async (
    targetAccount: MuseAccount,
    currentHistory: SessionMessage[],
    promptText: string
  ) => {
    const prevCtrl = accountAbortControllersRef.current[targetAccount.id];
    if (prevCtrl) {
      prevCtrl.abort();
    }
    const controller = new AbortController();
    accountAbortControllersRef.current[targetAccount.id] = controller;

    setLoadingByAccount((prev) => ({ ...prev, [targetAccount.id]: true }));
    setErrorByAccount((prev) => ({ ...prev, [targetAccount.id]: null }));

    try {
      const effectiveMemory = composeEffectiveAgentMemory(
        targetAccount,
        sharedCortex
      );

      const response = await fetch("/api/muse/session-reply", {
        method: "POST",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "MuseHub",
        },
        body: JSON.stringify({
          account: {
            id: targetAccount.id,
            name: targetAccount.name,
            handle: targetAccount.handle,
            role: targetAccount.role,
            systemPrompt: targetAccount.systemPrompt,
            memoryContext: effectiveMemory,
          },
          history: currentHistory.map((m) => ({
            senderLabel: m.senderLabel,
            role: m.senderRole,
            content: m.content,
          })),
          prompt: promptText,
        }),
      });

      if (response.status === 401) {
        setAuthenticated(false);
        throw new Error("Sesi terkunci PIN keamanan.");
      }

      const data = (await response.json()) as {
        reply?: string;
        error?: string;
        usage?: { estimatedTokens?: number };
      };

      if (!response.ok || !data.reply) {
        throw new Error(
          data.error || "Gagal mendapatkan balasan dari sesi akun Muse AI."
        );
      }

      const fallbackEstimate = Math.ceil(
        (effectiveMemory.length + promptText.length + data.reply.length) / 4
      );
      recordApiUsage(data.usage?.estimatedTokens ?? fallbackEstimate);

      const replyMsg: SessionMessage = {
        id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        senderRole: "assistant",
        senderLabel: targetAccount.name,
        content: data.reply,
        timestamp: nowTime(),
      };

      setAccounts((prev) =>
        appendAccountMessage(prev, targetAccount.id, replyMsg)
      );
    } catch (err) {
      if (isAbortError(err)) {
        return;
      }
      const msg =
        err instanceof Error
          ? err.message
          : "Terjadi kesalahan saat menghubungi server AI.";
      setErrorByAccount((prev) => ({ ...prev, [targetAccount.id]: msg }));
    } finally {
      if (accountAbortControllersRef.current[targetAccount.id] === controller) {
        delete accountAbortControllersRef.current[targetAccount.id];
      }
      setLoadingByAccount((prev) => ({ ...prev, [targetAccount.id]: false }));
    }
  };

  const handleSendSessionPrompt = async (
    accountId: string,
    promptText: string
  ) => {
    const target = accounts.find((a) => a.id === accountId);
    if (!target) return;

    const userMsg: SessionMessage = {
      id: `msg-${Date.now()}-u`,
      senderRole: "user",
      senderLabel: "Operator",
      content: promptText,
      timestamp: nowTime(),
    };

    const nextHistory = [...target.messages, userMsg];
    setAccounts((prev) => appendAccountMessage(prev, accountId, userMsg));
    await requestIsolatedAccountReply(target, nextHistory, promptText);
  };

  const handleForwardMessageBetweenAccounts = async (
    fromAccountId: string,
    toAccountId: string,
    messageId: string,
    note: string,
    autoReplyOnTarget: boolean
  ) => {
    const timestamp = nowTime();
    const fromAcc = accounts.find((a) => a.id === fromAccountId);
    const toAcc = accounts.find((a) => a.id === toAccountId);
    const { accounts: updatedAccounts, transferredMessage } =
      forwardMessageBetweenAccounts(
        accounts,
        fromAccountId,
        toAccountId,
        messageId,
        note,
        timestamp
      );

    setAccounts(updatedAccounts);

    if (fromAcc && toAcc && transferredMessage) {
      setSharedCortex((prev) => ({
        ...prev,
        episodicBus: appendEpisodicEntry(prev.episodicBus, {
          containerId: fromAcc.containerId,
          accountName: fromAcc.name,
          decisionSummary: `Estafet ke ${toAcc.containerId} (${toAcc.handle}): ${(
            note.trim() || transferredMessage.content
          ).slice(0, 160)}`,
          timestamp,
        }),
      }));
    }

    setPaneAccountIds((prev) => {
      if (prev.slice(0, layoutMode).includes(toAccountId)) return prev;
      const copy = [...prev];
      const slot = layoutMode > 1 ? 1 : 0;
      copy[slot] = toAccountId;
      return copy;
    });

    if (autoReplyOnTarget && transferredMessage) {
      const updatedTarget = updatedAccounts.find((a) => a.id === toAccountId);
      if (updatedTarget && updatedTarget.status === "active") {
        await requestIsolatedAccountReply(
          updatedTarget,
          updatedTarget.messages,
          note.trim()
            ? `${note.trim()}\n\nKonteks terlampir:\n${transferredMessage.content}`
            : `Tanggapi dan olah kiriman konteks berikut sesuai keahlian akun Anda:\n${transferredMessage.content}`
        );
      }
    }
  };

  const handleSendQuickNoteBetweenAccounts = async (
    fromAccountId: string,
    toAccountId: string,
    noteText: string,
    autoReply: boolean
  ) => {
    const fromAcc = accounts.find((a) => a.id === fromAccountId);
    const toAcc = accounts.find((a) => a.id === toAccountId);
    if (!fromAcc || !toAcc || fromAccountId === toAccountId) return;

    const ts = nowTime();
    const handoff: SessionMessage = {
      id: `msg-tab-bridge-${Date.now()}`,
      senderRole: "bridge",
      senderLabel: `Tab ${fromAcc.name}`,
      sourceAccountHandle: fromAcc.handle,
      content: `[Kiriman dari Tab ${fromAcc.containerId} · ${fromAcc.handle}]\n${noteText}`,
      timestamp: ts,
    };

    const nextTargetMessages = [...toAcc.messages, handoff];
    setAccounts((prev) =>
      prev.map((acc) =>
        acc.id === toAccountId
          ? { ...acc, messages: nextTargetMessages, lastActiveAt: ts }
          : acc
      )
    );

    setSharedCortex((prev) => ({
      ...prev,
      episodicBus: appendEpisodicEntry(prev.episodicBus, {
        containerId: fromAcc.containerId,
        accountName: fromAcc.name,
        decisionSummary: `Kiriman Tab Web ke ${toAcc.containerId} (${toAcc.handle}): ${noteText.slice(
          0,
          160
        )}`,
        timestamp: ts,
      }),
    }));

    if (autoReply && toAcc.status === "active") {
      await requestIsolatedAccountReply(
        toAcc,
        nextTargetMessages,
        `Tanggapi kiriman dari ${fromAcc.name} (${fromAcc.handle}) berikut sesuai keahlian Anda:\n${noteText}`
      );
    }
  };

  // --- Muse Chat Bridge Execution ---
  const handleStopRelay = () => {
    relayStopRequestedRef.current = true;
    if (bridgeAbortControllerRef.current) {
      bridgeAbortControllerRef.current.abort();
      bridgeAbortControllerRef.current = null;
    }
    if (pendingRelayResolverRef.current) {
      const resolve = pendingRelayResolverRef.current;
      pendingRelayResolverRef.current = null;
      resolve({ proceed: false, instruction: "" });
    }
    pendingRelayTurnRef.current = null;
    setPendingRelayTurn(null);
    setActiveRelayStepLabel(null);
  };

  const awaitRelayTurnConfirmation = (
    turnState: PendingRelayTurnState
  ): Promise<{ proceed: boolean; instruction: string }> => {
    pendingRelayTurnRef.current = turnState;
    setPendingRelayTurn(turnState);
    setActiveRelayStepLabel(null);
    return new Promise((resolve) => {
      pendingRelayResolverRef.current = resolve;
    });
  };

  const handleChangePendingRelayInstruction = (nextText: string) => {
    setPendingRelayTurn((prev) => {
      if (!prev) return null;
      const updated = { ...prev, instructionDraft: nextText };
      pendingRelayTurnRef.current = updated;
      return updated;
    });
  };

  const handleConfirmNextRelayTurn = () => {
    if (!pendingRelayResolverRef.current) return;
    const resolve = pendingRelayResolverRef.current;
    const draft = pendingRelayTurnRef.current?.instructionDraft ?? "";
    pendingRelayResolverRef.current = null;
    pendingRelayTurnRef.current = null;
    setPendingRelayTurn(null);
    resolve({ proceed: true, instruction: draft });
  };

  const executeSingleBridgeTurn = async (
    bridge: BridgeChannel,
    speakerAccount: MuseAccount,
    nextPartnerHandle: string | undefined,
    currentMessages: BridgeMessage[],
    customInstruction?: string
  ): Promise<BridgeMessage | null> => {
    if (relayStopRequestedRef.current) {
      return null;
    }

    const controller = new AbortController();
    bridgeAbortControllerRef.current = controller;

    setActiveRelayStepLabel(
      `${speakerAccount.name} (${speakerAccount.handle}) sedang menanggapi di jembatan...`
    );

    const partnerAccounts = bridge.participantIds
      .map((id) => accounts.find((a) => a.id === id))
      .filter((a): a is MuseAccount => Boolean(a));

    const speakerEffectiveMemory = composeEffectiveAgentMemory(
      speakerAccount,
      sharedCortex
    );

    try {
      const response = await fetch("/api/muse/bridge-turn", {
        method: "POST",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "MuseHub",
        },
        body: JSON.stringify({
          targetAccount: {
            id: speakerAccount.id,
            name: speakerAccount.name,
            handle: speakerAccount.handle,
            role: speakerAccount.role,
            systemPrompt: speakerAccount.systemPrompt,
            memoryContext: speakerEffectiveMemory,
          },
          partnerAccounts: partnerAccounts.map((p) => ({
            id: p.id,
            name: p.name,
            handle: p.handle,
            role: p.role,
            systemPrompt: p.systemPrompt,
            memoryContext: composeEffectiveAgentMemory(p, sharedCortex),
          })),
          bridgeTopic: bridge.topic,
          threadMessages: currentMessages.map((m) => ({
            senderName: m.senderName,
            senderHandle: m.senderHandle,
            content: m.content,
          })),
          instruction: customInstruction,
        }),
      });

      if (response.status === 401) {
        setAuthenticated(false);
        throw new Error("Sesi terkunci PIN keamanan.");
      }

      const data = (await response.json()) as {
        reply?: string;
        error?: string;
        usage?: { estimatedTokens?: number };
      };
      if (!response.ok || !data.reply) {
        throw new Error(
          data.error ||
            `Gagal memproses giliran jembatan untuk ${speakerAccount.name}.`
        );
      }

      const fallbackEstimate = Math.ceil(
        (speakerEffectiveMemory.length +
          bridge.topic.length +
          data.reply.length) /
          4
      );
      recordApiUsage(data.usage?.estimatedTokens ?? fallbackEstimate);

      const turnTime = nowTime();
      const newBridgeMsg: BridgeMessage = {
        id: `bm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        senderType: "muse_account",
        accountId: speakerAccount.id,
        senderName: speakerAccount.name,
        senderHandle: speakerAccount.handle,
        targetAccountHandle: nextPartnerHandle,
        content: data.reply,
        timestamp: turnTime,
      };

      setBridges((prev) =>
        prev.map((b) =>
          b.id === bridge.id
            ? {
                ...b,
                messages: [...b.messages, newBridgeMsg],
                updatedAt: turnTime,
              }
            : b
        )
      );

      if (bridge.autoSyncMemory) {
        setAccounts((prev) =>
          prev.map((acc) => {
            if (!bridge.participantIds.includes(acc.id)) return acc;
            const summaryNote = `• [${bridge.name}] ${speakerAccount.handle}: ${data.reply!.slice(0, 120)}...`;
            return {
              ...acc,
              lastActiveAt: turnTime,
              memoryContext: appendBoundedMemoryNote(
                acc.memoryContext,
                summaryNote
              ),
            };
          })
        );

        setSharedCortex((prev) => ({
          ...prev,
          episodicBus: appendEpisodicEntry(prev.episodicBus, {
            containerId: speakerAccount.containerId,
            accountName: speakerAccount.name,
            projectId: (speakerAccount.subscribedCapsuleIds ?? [])[0],
            decisionSummary: `[${bridge.name}] ${data.reply!.slice(0, 180)}`,
            timestamp: turnTime,
          }),
        }));
      }

      return newBridgeMsg;
    } finally {
      if (bridgeAbortControllerRef.current === controller) {
        bridgeAbortControllerRef.current = null;
      }
    }
  };

  const executeRelayQueueWithBrake = async (
    bridge: BridgeChannel,
    relayQueue: MuseAccount[],
    initialThread: BridgeMessage[],
    firstTurnInstruction?: string,
    pauseOnFirstTurn = false
  ) => {
    let runningThread = [...initialThread];
    for (let i = 0; i < relayQueue.length; i++) {
      if (relayStopRequestedRef.current) break;

      const speaker = relayQueue[i];
      const nextPartner = relayQueue[(i + 1) % relayQueue.length]?.handle;
      const defaultInstruction =
        i === 0
          ? firstTurnInstruction ||
            `Lanjutkan diskusi pada kanal "${bridge.name}" sesuai peran ${speaker.role}.`
          : `Tanggapi masukan dari ${relayQueue[i - 1].name} (${relayQueue[i - 1].handle}) dan lengkapi dari sudut pandang peran Anda.`;

      let resolvedInstruction = defaultInstruction;

      if (pausePerTurnRef.current && (pauseOnFirstTurn || i > 0)) {
        const decision = await awaitRelayTurnConfirmation({
          bridgeId: bridge.id,
          nextSpeakerName: speaker.name,
          nextSpeakerHandle: speaker.handle,
          nextSpeakerContainerId: speaker.containerId,
          stepNumber: i + 1,
          totalSteps: relayQueue.length,
          instructionDraft: defaultInstruction,
        });
        if (!decision.proceed || relayStopRequestedRef.current) {
          break;
        }
        resolvedInstruction =
          decision.instruction.trim() || defaultInstruction;
      }

      const created = await executeSingleBridgeTurn(
        bridge,
        speaker,
        relayQueue.length > 1 ? nextPartner : undefined,
        runningThread,
        resolvedInstruction
      );
      if (created) {
        runningThread = [...runningThread, created];
      }
    }
  };

  const handleSendBridgeOperatorPrompt = async (
    bridgeId: string,
    prompt: string,
    mode: "relay_all" | "single_target",
    targetAccountId?: string
  ) => {
    const bridge = bridges.find((b) => b.id === bridgeId);
    if (!bridge) return;

    relayStopRequestedRef.current = false;
    setBridgeError(null);
    const ts = nowTime();
    const operatorMsg: BridgeMessage = {
      id: `bm-op-${Date.now()}`,
      senderType: "operator",
      senderName: "Operator",
      senderHandle: "@operator",
      content: prompt,
      timestamp: ts,
    };

    const runningThread = [...bridge.messages, operatorMsg];
    setBridges((prev) =>
      prev.map((b) =>
        b.id === bridgeId
          ? { ...b, messages: runningThread, updatedAt: ts }
          : b
      )
    );

    try {
      if (mode === "single_target" && targetAccountId) {
        const speaker = accounts.find((a) => a.id === targetAccountId);
        if (speaker) {
          const otherHandle = bridge.participantIds
            .map((id) => accounts.find((a) => a.id === id))
            .find((a) => a && a.id !== speaker.id)?.handle;
          await executeSingleBridgeTurn(
            bridge,
            speaker,
            otherHandle,
            runningThread,
            prompt
          );
        }
      } else {
        const relayQueue = getNextRelayAccounts(bridge, accounts, 3);
        await executeRelayQueueWithBrake(
          bridge,
          relayQueue,
          runningThread,
          prompt,
          false
        );
      }
    } catch (err) {
      if (!isAbortError(err)) {
        setBridgeError(
          err instanceof Error
            ? err.message
            : "Gagal menjalankan komunikasi Muse Chat Bridge."
        );
      }
    } finally {
      pendingRelayTurnRef.current = null;
      setPendingRelayTurn(null);
      setActiveRelayStepLabel(null);
    }
  };

  const handleTriggerSingleBridgeAccount = async (
    bridgeId: string,
    accountId: string
  ) => {
    const bridge = bridges.find((b) => b.id === bridgeId);
    const speaker = accounts.find((a) => a.id === accountId);
    if (!bridge || !speaker) return;

    relayStopRequestedRef.current = false;
    setBridgeError(null);
    try {
      const otherHandle = bridge.participantIds
        .map((id) => accounts.find((a) => a.id === id))
        .find((a) => a && a.id !== speaker.id)?.handle;
      await executeSingleBridgeTurn(
        bridge,
        speaker,
        otherHandle,
        bridge.messages
      );
    } catch (err) {
      if (!isAbortError(err)) {
        setBridgeError(
          err instanceof Error
            ? err.message
            : "Gagal memicu respons akun di Muse Chat Bridge."
        );
      }
    } finally {
      setActiveRelayStepLabel(null);
    }
  };

  const handleTriggerFullRelay = async (bridgeId: string) => {
    const bridge = bridges.find((b) => b.id === bridgeId);
    if (!bridge) return;

    relayStopRequestedRef.current = false;
    setBridgeError(null);
    try {
      const relayQueue = getNextRelayAccounts(bridge, accounts, 3);
      await executeRelayQueueWithBrake(
        bridge,
        relayQueue,
        bridge.messages,
        undefined,
        true
      );
    } catch (err) {
      if (!isAbortError(err)) {
        setBridgeError(
          err instanceof Error
            ? err.message
            : "Gagal menjalankan relay otomatis antar akun."
        );
      }
    } finally {
      pendingRelayTurnRef.current = null;
      setPendingRelayTurn(null);
      setActiveRelayStepLabel(null);
    }
  };

  // --- Shared Engineering Cortex Distillation & Management Handlers ---
  const distillTextToCortex = async (
    rawTranscript: string,
    sourceContainerId: string,
    sourceAccountName: string,
    sourceAccountId: string | undefined,
    targetCapsuleId: string | "new" | "episodic_only",
    contextHint: string
  ): Promise<{ ok: boolean; message: string }> => {
    const trimmed = rawTranscript.trim().slice(0, 5900);
    if (trimmed.length < 10) {
      return {
        ok: false,
        message: "Transkrip terlalu pendek untuk diekstrak menjadi pola proyek.",
      };
    }

    const ts = nowTime();

    if (targetCapsuleId === "episodic_only") {
      setSharedCortex((prev) => ({
        ...prev,
        episodicBus: appendEpisodicEntry(prev.episodicBus, {
          containerId: sourceContainerId,
          accountName: sourceAccountName,
          decisionSummary: trimmed.replace(/\s+/g, " ").slice(0, 220),
          timestamp: ts,
        }),
      }));
      return {
        ok: true,
        message: `Ringkasan dari ${sourceContainerId} tercatat di Episodic Bus lintas akun.`,
      };
    }

    try {
      const response = await fetch("/api/muse/distill-pattern", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "MuseHub",
        },
        body: JSON.stringify({
          transcript: trimmed,
          sourceContainerId,
          projectHint: contextHint,
        }),
      });

      if (response.status === 401) {
        setAuthenticated(false);
        return { ok: false, message: "Sesi terkunci PIN keamanan." };
      }

      const data = (await response.json()) as {
        distilled?: DistilledPatternPayload;
        error?: string;
        usage?: { estimatedTokens?: number };
      };

      if (!response.ok || !data.distilled) {
        throw new Error(
          data.error || "Gagal mengekstrak pola teknis ke Shared Cortex."
        );
      }

      recordApiUsage(
        data.usage?.estimatedTokens ?? Math.ceil((trimmed.length + 400) / 4)
      );

      const distilled = data.distilled;

      if (targetCapsuleId === "new") {
        const createdCap = createProjectCapsule(
          {
            name: distilled.suggestedName?.trim() || `Kapsul ${contextHint}`,
            accentColor: "cyan",
            summary: distilled.summary,
            architecturePatterns: distilled.architecturePatterns,
            workflowRules: distilled.workflowRules,
            lessonsLearned: distilled.lessonsLearned,
            sourceContainerIds: [sourceContainerId],
          },
          ts
        );

        setSharedCortex((prev) => ({
          ...prev,
          projectCapsules: [createdCap, ...prev.projectCapsules],
          episodicBus: appendEpisodicEntry(prev.episodicBus, {
            containerId: sourceContainerId,
            accountName: sourceAccountName,
            projectId: createdCap.id,
            decisionSummary: `Membuat kapsul baru "${createdCap.name}": ${createdCap.summary}`,
            timestamp: ts,
          }),
        }));

        if (sourceAccountId) {
          setAccounts((prev) =>
            prev.map((a) =>
              a.id === sourceAccountId
                ? {
                    ...a,
                    subscribedCapsuleIds: Array.from(
                      new Set([...(a.subscribedCapsuleIds ?? []), createdCap.id])
                    ),
                  }
                : a
            )
          );
        }

        return {
          ok: true,
          message: `Kapsul proyek baru "${createdCap.name}" berhasil diekstrak ke Shared Cortex.`,
        };
      }

      const existingTarget = sharedCortex.projectCapsules.find(
        (c) => c.id === targetCapsuleId
      );
      if (!existingTarget) {
        return { ok: false, message: "Kapsul proyek tujuan tidak ditemukan." };
      }

      setSharedCortex((prev) => ({
        ...prev,
        projectCapsules: prev.projectCapsules.map((c) =>
          c.id === targetCapsuleId
            ? mergeDistilledPatternIntoCapsule(
                c,
                distilled,
                sourceContainerId,
                ts
              )
            : c
        ),
        episodicBus: appendEpisodicEntry(prev.episodicBus, {
          containerId: sourceContainerId,
          accountName: sourceAccountName,
          projectId: targetCapsuleId,
          decisionSummary: `Memperbarui kapsul "${existingTarget.name}": ${distilled.summary.slice(
            0,
            160
          )}`,
          timestamp: ts,
        }),
      }));

      return {
        ok: true,
        message: `Pola dari ${sourceContainerId} berhasil digabungkan ke kapsul "${existingTarget.name}".`,
      };
    } catch (err) {
      return {
        ok: false,
        message:
          err instanceof Error
            ? err.message
            : "Terjadi kesalahan saat mengekstrak pola ke Cortex.",
      };
    }
  };

  const handleCaptureWebOutputToCortex = async (
    sourceAccountId: string,
    rawWebText: string,
    targetCapsuleId: string | "new" | "episodic_only"
  ): Promise<{ ok: boolean; message: string }> => {
    const acc = accounts.find((a) => a.id === sourceAccountId);
    if (!acc) {
      return { ok: false, message: "Akun sumber tidak ditemukan." };
    }
    return distillTextToCortex(
      rawWebText,
      acc.containerId,
      acc.name,
      acc.id,
      targetCapsuleId,
      `Tab Web ${acc.name} (${acc.role})`
    );
  };

  const handleDistillSessionToCortex = async (
    accountId: string,
    targetCapsuleId: string | "new" | "episodic_only"
  ): Promise<{ ok: boolean; message: string }> => {
    const acc = accounts.find((a) => a.id === accountId);
    if (!acc || acc.messages.length === 0) {
      return {
        ok: false,
        message: "Belum ada riwayat percakapan pada sesi ini.",
      };
    }
    const transcript = acc.messages
      .slice(-14)
      .map((m) => `[${m.senderLabel}]: ${m.content}`)
      .join("\n\n");
    return distillTextToCortex(
      transcript,
      acc.containerId,
      acc.name,
      acc.id,
      targetCapsuleId,
      `Sesi ${acc.name} (${acc.role})`
    );
  };

  const handleDistillBridgeToCortex = async (
    bridgeId: string,
    targetCapsuleId: string | "new" | "episodic_only"
  ): Promise<{ ok: boolean; message: string }> => {
    const bridge = bridges.find((b) => b.id === bridgeId);
    if (!bridge || bridge.messages.length === 0) {
      return {
        ok: false,
        message: "Belum ada diskusi pada kanal Muse Chat Bridge ini.",
      };
    }
    const firstParticipant = accounts.find(
      (a) => a.id === bridge.participantIds[0]
    );
    const transcript = [
      `Topik Kanal: ${bridge.name} — ${bridge.topic}`,
      ...bridge.messages
        .slice(-14)
        .map((m) => `[${m.senderName} ${m.senderHandle}]: ${m.content}`),
    ].join("\n\n");

    return distillTextToCortex(
      transcript,
      firstParticipant?.containerId || "CTR-01",
      firstParticipant?.name || bridge.name,
      firstParticipant?.id,
      targetCapsuleId,
      bridge.name
    );
  };

  const handleSaveGlobalDna = (nextDna: string) => {
    setSharedCortex((prev) => ({
      ...prev,
      globalEngineeringDna: clampGlobalDna(nextDna),
    }));
  };

  const handleCreateCapsule = (
    input: NewProjectCapsuleInput,
    subscribeAccountIds: string[]
  ) => {
    const ts = nowTime();
    const created = createProjectCapsule(input, ts);
    setSharedCortex((prev) => ({
      ...prev,
      projectCapsules: [created, ...prev.projectCapsules],
    }));
    if (subscribeAccountIds.length > 0) {
      setAccounts((prev) =>
        prev.map((acc) =>
          subscribeAccountIds.includes(acc.id)
            ? {
                ...acc,
                subscribedCapsuleIds: Array.from(
                  new Set([...(acc.subscribedCapsuleIds ?? []), created.id])
                ),
              }
            : acc
        )
      );
    }
  };

  const handleUpdateCapsule = (
    capsuleId: string,
    updated: Partial<ProjectCapsule>
  ) => {
    const ts = nowTime();
    setSharedCortex((prev) => ({
      ...prev,
      projectCapsules: prev.projectCapsules.map((c) =>
        c.id === capsuleId ? { ...c, ...updated, updatedAt: ts } : c
      ),
    }));
  };

  const handleDeleteCapsule = (capsuleId: string) => {
    setSharedCortex((prev) => ({
      ...prev,
      projectCapsules: prev.projectCapsules.filter((c) => c.id !== capsuleId),
    }));
    setAccounts((prev) =>
      prev.map((acc) => ({
        ...acc,
        subscribedCapsuleIds: (acc.subscribedCapsuleIds ?? []).filter(
          (id) => id !== capsuleId
        ),
      }))
    );
  };

  const handleToggleAccountCapsuleSubscription = (
    accountId: string,
    capsuleId: string
  ) => {
    setAccounts((prev) =>
      prev.map((acc) => {
        if (acc.id !== accountId) return acc;
        const current = acc.subscribedCapsuleIds ?? [];
        const next = current.includes(capsuleId)
          ? current.filter((id) => id !== capsuleId)
          : [...current, capsuleId];
        return { ...acc, subscribedCapsuleIds: next };
      })
    );
  };

  const handleToggleAccountGlobalDna = (accountId: string) => {
    setAccounts((prev) =>
      prev.map((acc) =>
        acc.id === accountId
          ? { ...acc, inheritGlobalDna: acc.inheritGlobalDna === false }
          : acc
      )
    );
  };

  const handleAppendManualEpisodicEntry = (
    accountId: string,
    projectId: string | undefined,
    decisionSummary: string
  ) => {
    const acc = accounts.find((a) => a.id === accountId);
    const ts = nowTime();
    setSharedCortex((prev) => ({
      ...prev,
      episodicBus: appendEpisodicEntry(prev.episodicBus, {
        containerId: acc?.containerId || "CTR-00",
        accountName: acc?.name || "Operator",
        projectId,
        decisionSummary,
        timestamp: ts,
      }),
    }));
  };

  const handlePromoteNoteToCapsule = (
    capsuleId: string,
    noteTitle: string,
    noteContent: string
  ) => {
    const ts = nowTime();
    setSharedCortex((prev) => ({
      ...prev,
      projectCapsules: prev.projectCapsules.map((cap) =>
        cap.id === capsuleId
          ? promoteNoteToCapsule(cap, noteTitle, noteContent, ts)
          : cap
      ),
    }));
  };

  // --- Account CRUD Handlers ---
  const handleSubmitAccountForm = (
    input: NewAccountInput,
    editingId?: string
  ) => {
    const cleanHandle = normalizeHandle(input.handle);
    const ts = nowTime();
    const cleanPortalUrl = input.portalUrl?.trim() || "https://muse.ai/";
    const cleanAccent = normalizeAccentColor(input.accentColor);
    const inheritDna = input.inheritGlobalDna !== false;
    const subscribedIds = Array.isArray(input.subscribedCapsuleIds)
      ? input.subscribedCapsuleIds
      : sharedCortex.projectCapsules.map((c) => c.id);

    if (editingId) {
      setAccounts((prev) =>
        prev.map((acc) =>
          acc.id === editingId
            ? {
                ...acc,
                name: input.name.trim(),
                handle: cleanHandle,
                email: input.email.trim(),
                role: input.role.trim(),
                portalUrl: cleanPortalUrl,
                accentColor: cleanAccent,
                inheritGlobalDna: inheritDna,
                subscribedCapsuleIds: subscribedIds,
                systemPrompt: input.systemPrompt.trim(),
                memoryContext: input.memoryContext?.trim() ?? "",
                lastActiveAt: ts,
              }
            : acc
        )
      );
    } else {
      const uniqueContainerId = getNextAvailableContainerId(accounts);
      const newAcc: MuseAccount = {
        id: `acc-${Date.now()}`,
        containerId: uniqueContainerId,
        name: input.name.trim(),
        handle: cleanHandle,
        email: input.email.trim(),
        role: input.role.trim(),
        portalUrl: cleanPortalUrl,
        accentColor: cleanAccent,
        inheritGlobalDna: inheritDna,
        subscribedCapsuleIds: subscribedIds,
        status: "active",
        systemPrompt: input.systemPrompt.trim(),
        memoryContext: input.memoryContext?.trim() ?? "",
        quickPrompts: [
          `Perkenalkan fokus kerja ${cleanHandle} sesuai pola proyek`,
          "Susun langkah eksekusi berdasarkan arsitektur kapsul aktif",
        ],
        lastActiveAt: ts,
        messages: [
          {
            id: `m-init-${Date.now()}`,
            senderRole: "assistant",
            senderLabel: input.name.trim(),
            content: `Kontainer sesi ${uniqueContainerId} untuk ${input.name.trim()} (${cleanHandle}) telah aktif di ${cleanPortalUrl} dengan warisan ${subscribedIds.length} kapsul proyek${inheritDna ? " + Global Engineering DNA" : ""}.`,
            timestamp: ts,
          },
        ],
      };

      setAccounts((prev) => [...prev, newAcc]);
      setPaneAccountIds((prev) => [...prev, newAcc.id]);
      setBrowserTabs((prev) =>
        openOrFocusBrowserTab(
          prev,
          newAcc.id,
          cleanPortalUrl,
          maxActiveIframes,
          Date.now()
        )
      );
      setActiveTabAccountId(newAcc.id);
    }

    setAccountModalOpen(false);
    setEditingAccount(null);
  };

  const handleToggleAccountStatus = (accountId: string) => {
    setAccounts((prev) =>
      prev.map((acc) =>
        acc.id === accountId
          ? {
              ...acc,
              status: acc.status === "active" ? "paused" : "active",
              cooldownUntilMs:
                acc.status === "active" ? acc.cooldownUntilMs : undefined,
              cooldownReason:
                acc.status === "active" ? acc.cooldownReason : undefined,
              lastActiveAt: nowTime(),
            }
          : acc
      )
    );
  };

  const handleDeleteAccount = (accountId: string) => {
    handleAbortAccountRequest(accountId);
    const targetAcc = accounts.find((a) => a.id === accountId);
    if (targetAcc?.containerId) {
      fetch("/api/muse/clear-container-cookies", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "MuseHub",
        },
        body: JSON.stringify({ containerId: targetAcc.containerId }),
      }).catch(() => {});
    }
    setAccounts((prev) => prev.filter((a) => a.id !== accountId));
    setPaneAccountIds((prev) => prev.filter((id) => id !== accountId));
    setBrowserTabs((prev) => {
      const nextTabs = prev.filter((t) => t.accountId !== accountId);
      if (activeTabAccountId === accountId) {
        setActiveTabAccountId(nextTabs[0]?.accountId ?? "");
      }
      return nextTabs;
    });
    setBridges((prev) =>
      prev
        .map((b) => ({
          ...b,
          participantIds: b.participantIds.filter((id) => id !== accountId),
        }))
        .filter((b) => b.participantIds.length >= 2)
    );
  };

  const handleJumpToBrowserAccount = (accountId: string) => {
    const targetAcc = accounts.find((a) => a.id === accountId);
    setBrowserTabs((prev) =>
      openOrFocusBrowserTab(
        prev,
        accountId,
        targetAcc?.portalUrl || "https://muse.ai/",
        maxActiveIframes,
        Date.now()
      )
    );
    setActiveTabAccountId(accountId);
    setActiveSection("browser");
    setMobileDrawerOpen(false);
  };

  const handleJumpToWorkspaceAccount = (accountId: string) => {
    setPaneAccountIds((prev) => {
      const without = prev.filter((id) => id !== accountId);
      return [accountId, ...without];
    });
    setActiveSection("workspace");
    setMobileDrawerOpen(false);
  };

  const handleSidebarSelectAccount = (accountId: string) => {
    if (activeSection === "browser") {
      handleJumpToBrowserAccount(accountId);
      return;
    }
    handleJumpToWorkspaceAccount(accountId);
  };

  // --- Multi-Tab Web Browser + LRU Hibernation Handlers ---
  const handleSelectBrowserTab = (accountId: string) => {
    setActiveTabAccountId(accountId);
    setBrowserTabs((prev) =>
      prev.map((t) =>
        t.accountId === accountId && t.status !== "hibernated"
          ? { ...t, lastAccessedAt: Date.now() }
          : t
      )
    );
  };

  const handleOpenBrowserTab = (accountId: string) => {
    const targetAcc = accounts.find((a) => a.id === accountId);
    setBrowserTabs((prev) =>
      openOrFocusBrowserTab(
        prev,
        accountId,
        targetAcc?.portalUrl || "https://muse.ai/",
        maxActiveIframes,
        Date.now()
      )
    );
    setActiveTabAccountId(accountId);
  };

  const handleChangeMaxActiveIframes = (nextMax: number) => {
    const clamped = clampMaxActiveIframes(nextMax);
    setMaxActiveIframes(clamped);
    setBrowserTabs((prev) =>
      rebalanceActiveTabs(prev, activeTabAccountId, clamped)
    );
  };

  const handleHibernateBrowserTab = (accountId: string) => {
    setBrowserTabs((prev) => hibernateBrowserTab(prev, accountId));
  };

  const handleWakeBrowserTab = (accountId: string) => {
    setActiveTabAccountId(accountId);
    setBrowserTabs((prev) =>
      wakeAndFocusBrowserTab(prev, accountId, maxActiveIframes, Date.now())
    );
  };

  const handleCloseBrowserTab = (accountId: string) => {
    setBrowserTabs((prev) => {
      if (prev.length <= 1) return prev;
      const filtered = prev.filter((t) => t.accountId !== accountId);
      if (activeTabAccountId === accountId) {
        setActiveTabAccountId(filtered[0]?.accountId ?? "");
      }
      return filtered;
    });
  };

  const handleNavigateBrowserTab = (
    accountId: string,
    rawUrl: string
  ): string | undefined => {
    const existing = browserTabs.find((t) => t.accountId === accountId);
    if (!existing) return undefined;
    const validationCheck = navigateBrowserTab(existing, rawUrl, Date.now());
    if (validationCheck.error) {
      return validationCheck.error;
    }
    setBrowserTabs((prev) =>
      rebalanceActiveTabs(
        prev.map((t) =>
          t.accountId === accountId
            ? navigateBrowserTab(t, rawUrl, Date.now()).tab
            : t
        ),
        accountId,
        maxActiveIframes
      )
    );
    return undefined;
  };

  const handleSyncInternalTabUrl = useCallback(
    (containerId: string, newUrl: string) => {
      const matchingAccount = accounts.find(
        (a) => a.containerId === containerId
      );
      if (!matchingAccount) return;
      setBrowserTabs((prev) =>
        prev.map((t) =>
          t.accountId === matchingAccount.id
            ? syncInternalTabNavigation(t, newUrl)
            : t
        )
      );
    },
    [accounts]
  );

  // --- Standalone Personal Notes Handlers ---
  const handleCreateOperatorNote = (input: NewNoteInput) => {
    const ts = nowTime();
    const created = createOperatorNote(input, ts);
    setOperatorNotes((prev) => [created, ...prev]);
    setSelectedNoteId(created.id);
  };

  const handleUpdateOperatorNote = (
    noteId: string,
    patch: Partial<Pick<OperatorNote, "title" | "content" | "category" | "tags">>
  ) => {
    const ts = nowTime();
    setOperatorNotes((prev) =>
      prev.map((n) => (n.id === noteId ? { ...n, ...patch, updatedAt: ts } : n))
    );
  };

  const handleDeleteOperatorNote = (noteId: string) => {
    setOperatorNotes((prev) => {
      const remaining = prev.filter((n) => n.id !== noteId);
      if (selectedNoteId === noteId) {
        setSelectedNoteId(remaining[0]?.id ?? "");
      }
      return remaining;
    });
  };

  // --- Workspace Backup Export & Smart Merge ---
  const handleExportWorkspaceJson = () => {
    const snapshot: PersistedWorkspaceState = {
      accounts,
      bridges,
      layoutMode,
      paneAccountIds,
      browserTabs,
      activeTabAccountId,
      maxActiveIframes,
      operatorNotes,
      sharedCortex,
      promptTemplates,
      updatedAtMs: Date.now(),
    };
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], {
      type: "application/json;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "cadangan-musehub-studio-v5.json";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handlePreviewWorkspaceBackup = (
    rawJsonText: string
  ): BackupImportPreviewResult => {
    try {
      const parsed = JSON.parse(rawJsonText) as unknown;
      const preview = previewWorkspaceBackupMerge(
        {
          accounts,
          bridges,
          operatorNotes,
          sharedCortex,
        },
        parsed
      );
      if (!preview.valid || !preview.summary) {
        return {
          valid: false,
          error: preview.error || "Struktur file cadangan tidak valid.",
        };
      }
      const rawObj = parsed as {
        accounts?: unknown[];
        bridges?: unknown[];
        operatorNotes?: unknown[];
        sharedCortex?: { projectCapsules?: unknown[] };
      };
      return {
        valid: true,
        summary: preview.summary,
        totalIncomingAccounts: Array.isArray(rawObj.accounts)
          ? rawObj.accounts.length
          : 0,
        totalIncomingCapsules: Array.isArray(
          rawObj.sharedCortex?.projectCapsules
        )
          ? rawObj.sharedCortex.projectCapsules.length
          : 0,
        totalIncomingNotes: Array.isArray(rawObj.operatorNotes)
          ? rawObj.operatorNotes.length
          : 0,
        totalIncomingBridges: Array.isArray(rawObj.bridges)
          ? rawObj.bridges.length
          : 0,
      };
    } catch {
      return {
        valid: false,
        error: "Format file JSON tidak dapat dibaca.",
      };
    }
  };

  const handleApplyWorkspaceBackup = (
    rawJsonText: string,
    mode: "merge" | "replace"
  ): { ok: boolean; message: string } => {
    try {
      const parsed = JSON.parse(rawJsonText) as unknown;

      if (mode === "merge") {
        const result = mergeWorkspaceBackupPayload(
          {
            accounts,
            bridges,
            operatorNotes,
            sharedCortex,
          },
          parsed
        );
        if (!result.valid || !result.merged || !result.summary) {
          return {
            ok: false,
            message:
              result.error || "Gagal menggabungkan file cadangan JSON.",
          };
        }

        const { merged, summary } = result;
        setSharedCortex(merged.sharedCortex);
        setAccounts(merged.accounts);
        setBridges(merged.bridges);
        setOperatorNotes(merged.operatorNotes);
        if (!selectedNoteId && merged.operatorNotes[0]) {
          setSelectedNoteId(merged.operatorNotes[0].id);
        }
        setPaneAccountIds((prev) => {
          const addedIds = merged.accounts
            .map((a) => a.id)
            .filter((id) => !prev.includes(id));
          return [...prev, ...addedIds];
        });

        return {
          ok: true,
          message: `Gabungkan Aman selesai: +${summary.addedAccounts} akun baru, +${summary.addedCapsules} kapsul baru (${summary.updatedCapsules} diperbarui), +${summary.addedNotes} catatan baru.`,
        };
      }

      const check = validateWorkspaceBackupPayload(parsed);
      if (!check.valid) {
        return {
          ok: false,
          message: check.error || "File cadangan JSON tidak valid.",
        };
      }

      const validData = parsed as Partial<PersistedWorkspaceState>;
      const nextCortex = isValidSharedCortexState(validData.sharedCortex)
        ? validData.sharedCortex
        : sharedCortex;
      const nextAccounts = hydrateAccountsWithCortexDefaults(
        validData.accounts ?? INITIAL_MUSE_ACCOUNTS,
        nextCortex
      );
      const nextBridges = validData.bridges ?? [];
      const nextNotes = validData.operatorNotes ?? operatorNotes;
      const nextTabs = rebalanceActiveTabs(
        buildInitialBrowserTabs(nextAccounts),
        nextAccounts[0]?.id ?? "",
        maxActiveIframes
      );

      setSharedCortex(nextCortex);
      setAccounts(nextAccounts);
      setBridges(nextBridges);
      setOperatorNotes(nextNotes);
      if (Array.isArray(validData.promptTemplates)) {
        setPromptTemplates(hydratePromptTemplates(validData.promptTemplates));
      }
      setSelectedNoteId(nextNotes[0]?.id ?? "");
      setPaneAccountIds(nextAccounts.map((a) => a.id));
      setBrowserTabs(nextTabs);
      setActiveTabAccountId(nextTabs[0]?.accountId ?? "");
      if (nextBridges[0]) {
        setSelectedBridgeId(nextBridges[0].id);
      }

      return {
        ok: true,
        message:
          "Seluruh ruang kerja, Shared Cortex, & catatan berhasil dipulihkan (Full Replace).",
      };
    } catch {
      return {
        ok: false,
        message: "Format file JSON tidak dapat dibaca.",
      };
    }
  };

  const handleCreateBridge = (input: NewBridgeInput) => {
    const ts = nowTime();
    const newBridge: BridgeChannel = {
      id: `bridge-${Date.now()}`,
      name: input.name.trim(),
      topic: input.topic.trim(),
      participantIds: Array.from(new Set(input.participantIds)),
      autoSyncMemory: Boolean(input.autoSyncMemory),
      updatedAt: ts,
      messages: [],
    };
    setBridges((prev) => [newBridge, ...prev]);
    setSelectedBridgeId(newBridge.id);
    setActiveSection("bridge");
  };

  const handleDeleteBridge = (bridgeId: string) => {
    if (pendingRelayTurn?.bridgeId === bridgeId) {
      handleStopRelay();
    }
    const remaining = bridges.filter((b) => b.id !== bridgeId);
    setBridges(remaining);
    if (selectedBridgeId === bridgeId) {
      setSelectedBridgeId(remaining[0]?.id ?? "");
    }
  };

  const handleResetDemoData = () => {
    if (!confirmClearPending) {
      setConfirmClearPending(true);
      setTimeout(() => setConfirmClearPending(false), 4000);
      return;
    }
    setConfirmClearPending(false);
    handleStopRelay();
    for (const acc of accounts) {
      if (acc.containerId) {
        fetch("/api/muse/clear-container-cookies", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Requested-With": "MuseHub",
          },
          body: JSON.stringify({ containerId: acc.containerId }),
        }).catch(() => {});
      }
    }
    setAccounts([]);
    setBridges([]);
    setSharedCortex(INITIAL_SHARED_CORTEX);
    setPromptTemplates(DEFAULT_PROMPT_TEMPLATES);
    setLayoutMode(2);
    setPaneAccountIds([]);
    setBrowserTabs([]);
    setActiveTabAccountId("");
    setMaxActiveIframes(DEFAULT_MAX_ACTIVE_IFRAMES);
    setSelectedBridgeId("");
    setOperatorNotes([]);
    setSelectedNoteId("");
    setMobileDrawerOpen(false);
  };

  const sectionLabel =
    activeSection === "browser"
      ? "Multi-Tab Web (muse.ai)"
      : activeSection === "workspace"
        ? "Ruang Kerja Multi-Sesi"
        : activeSection === "bridge"
          ? "Muse Chat Bridge"
          : activeSection === "cortex"
            ? "Memori & Pola Proyek"
            : activeSection === "notes"
              ? "Catatan & Ide Pribadi"
              : "Manajer Kontainer Akun";

  const topSegmentedItems: Array<{ key: ActiveSection; label: string }> = [
    { key: "browser", label: "Browser Akun" },
    { key: "workspace", label: "Ruang Kerja" },
    { key: "bridge", label: "Muse Chat" },
    { key: "cortex", label: "Memori Proyek" },
    { key: "accounts", label: "Manajer Akun" },
  ];

  const showPinLockOverlay = authLoaded && pinConfigured && !authenticated;
  const showFirstPinSetupOverlay =
    authLoaded && !pinConfigured && !skippedFirstPinSetup;

  const renderSidebarContent = (collapsed: boolean) => (
    <div className="flex flex-col h-full liquid-glass-sidebar rounded-3xl overflow-hidden">
      {/* Apple macOS Tahoe Floating Sidebar Header */}
      <div
        className={`h-14 border-b border-white/10 flex items-center ${
          collapsed ? "justify-center px-2" : "justify-between px-4"
        }`}
      >
        {!collapsed && (
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveSection("browser");
              setMobileDrawerOpen(false);
            }}
            className="inline-flex items-center gap-2.5 text-sm font-semibold tracking-tight text-zinc-100 whitespace-nowrap shrink-0"
          >
            <span className="w-7 h-7 rounded-xl liquid-btn-primary flex items-center justify-center shrink-0">
              <Layers className="w-3.5 h-3.5 text-white" />
            </span>
            <span>MuseHub Studio</span>
          </a>
        )}

        <button
          type="button"
          onClick={() => setSidebarCollapsed((prev) => !prev)}
          aria-label={
            collapsed
              ? "Perluas bilah navigasi samping"
              : "Lipat bilah navigasi samping"
          }
          title={collapsed ? "Perluas Smart Rail" : "Lipat Smart Rail"}
          className="hidden lg:inline-flex p-1.5 text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/60 rounded-full transition-colors"
        >
          {collapsed ? (
            <PanelLeftOpen className="w-4 h-4" />
          ) : (
            <PanelLeftClose className="w-4 h-4" />
          )}
        </button>

        <button
          type="button"
          onClick={() => setMobileDrawerOpen(false)}
          aria-label="Tutup navigasi samping"
          className="lg:hidden p-1.5 text-zinc-400 hover:text-zinc-100 rounded-full"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Apple Spotlight Command Pill Trigger */}
      <div className="p-2.5 border-b border-white/10">
        <button
          type="button"
          onClick={() => {
            setCommandPaletteOpen(true);
            setMobileDrawerOpen(false);
          }}
          aria-label="Buka Palet Perintah Cepat (Ctrl+K)"
          title="Palet Perintah Cepat (Ctrl+K)"
          className={`w-full flex items-center ${
            collapsed ? "justify-center p-2" : "justify-between px-3.5 py-2"
          } text-xs text-zinc-400 hover:text-zinc-100 liquid-safari-omnibox rounded-full transition-colors whitespace-nowrap`}
        >
          <span className="inline-flex items-center gap-2">
            <Search className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            {!collapsed && <span>Cari Perintah...</span>}
          </span>
          {!collapsed && (
            <kbd className="font-mono text-[10px] text-zinc-400 bg-zinc-900/80 px-2 py-0.5 rounded-full border border-white/10">
              ⌘K
            </kbd>
          )}
        </button>
      </div>

      {/* Primary Workspace Views */}
      <nav aria-label="Menu utama MuseHub" className="p-2.5 space-y-1">
        <SidebarNavButton
          collapsed={collapsed}
          active={activeSection === "browser"}
          label="Browser Akun"
          counter={`${browserTabs.length}T`}
          icon={<Globe className="w-4 h-4 shrink-0" />}
          onClick={() => {
            setActiveSection("browser");
            setMobileDrawerOpen(false);
          }}
        />
        <SidebarNavButton
          collapsed={collapsed}
          active={activeSection === "workspace"}
          label="Ruang Kerja Sesi"
          counter={`${layoutMode}P`}
          icon={<LayoutGrid className="w-4 h-4 shrink-0" />}
          onClick={() => {
            setActiveSection("workspace");
            setMobileDrawerOpen(false);
          }}
        />
        <SidebarNavButton
          collapsed={collapsed}
          active={activeSection === "bridge"}
          label="Muse Chat Bridge"
          counter={`${bridges.length}`}
          icon={<ArrowRightLeft className="w-4 h-4 shrink-0" />}
          onClick={() => {
            setActiveSection("bridge");
            setMobileDrawerOpen(false);
          }}
        />
        <SidebarNavButton
          collapsed={collapsed}
          active={activeSection === "cortex"}
          label="Memori & Pola Proyek"
          counter={`${sharedCortex.projectCapsules.length}K`}
          icon={<Cpu className="w-4 h-4 shrink-0" />}
          onClick={() => {
            setActiveSection("cortex");
            setMobileDrawerOpen(false);
          }}
        />
        <SidebarNavButton
          collapsed={collapsed}
          active={activeSection === "notes"}
          label="Catatan & Ide"
          counter={`${operatorNotes.length}`}
          icon={<FileText className="w-4 h-4 shrink-0" />}
          onClick={() => {
            setActiveSection("notes");
            setMobileDrawerOpen(false);
          }}
        />
        <SidebarNavButton
          collapsed={collapsed}
          active={activeSection === "accounts"}
          label="Manajer Akun"
          counter={`${accounts.length}`}
          icon={<Users className="w-4 h-4 shrink-0" />}
          onClick={() => {
            setActiveSection("accounts");
            setMobileDrawerOpen(false);
          }}
        />
      </nav>

      {/* Quick Account Switcher List */}
      {!collapsed ? (
        <div className="px-4 pt-3 pb-1.5 border-t border-white/10 flex items-center justify-between">
          <span className="text-[11px] font-semibold text-zinc-400">
            Kontainer Akun ({accounts.length})
          </span>
          <button
            type="button"
            onClick={() => {
              setEditingAccount(null);
              setAccountModalOpen(true);
              setMobileDrawerOpen(false);
            }}
            aria-label="Tambah kontainer akun Muse AI"
            className="text-xs font-semibold text-indigo-400 hover:underline whitespace-nowrap"
          >
            + Baru
          </button>
        </div>
      ) : (
        <div className="pt-2 border-t border-white/10" />
      )}

      <div className="flex-1 overflow-y-auto px-2.5 pb-3 space-y-1">
        {accounts.map((acc) => {
          const isSelectedInCurrentView =
            activeSection === "browser"
              ? activeTabAccountId === acc.id
              : paneAccountIds.slice(0, layoutMode).includes(acc.id) &&
                activeSection === "workspace";
          const inCooldown = isAccountInCooldown(acc);

          return (
            <button
              key={acc.id}
              type="button"
              onClick={() => handleSidebarSelectAccount(acc.id)}
              aria-label={`Buka kontainer ${acc.containerId} ${acc.name}`}
              title={`${acc.name} (${acc.containerId} · ${acc.handle})`}
              className={`w-full flex items-center ${
                collapsed ? "justify-center p-1.5" : "gap-2.5 px-2.5 py-2"
              } rounded-2xl text-left transition-all ${
                isSelectedInCurrentView
                  ? "liquid-segmented-pill"
                  : "hover:bg-zinc-800/50 text-zinc-300"
              }`}
            >
              <AccountAvatar
                name={acc.name}
                avatarUrl={acc.avatarUrl}
                accentColor={acc.accentColor}
                size="sm"
              />
              {!collapsed && (
                <>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-zinc-100 truncate">
                      {acc.name}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-zinc-400 truncate">
                      {acc.containerId} · {acc.handle}
                    </div>
                  </div>
                  {inCooldown ? (
                    <Clock
                      aria-label="Cooldown kuota"
                      className="w-3.5 h-3.5 text-amber-400 shrink-0"
                    />
                  ) : acc.status === "active" ? (
                    <CheckCircle2
                      aria-label="Aktif"
                      className="w-3.5 h-3.5 text-emerald-400 shrink-0"
                    />
                  ) : (
                    <PauseCircle
                      aria-label="Dijeda"
                      className="w-3.5 h-3.5 text-amber-400 shrink-0"
                    />
                  )}
                </>
              )}
            </button>
          );
        })}
      </div>

      {/* Footer Dock: Theme Toggle + Settings & PIN + Scratchpad + Clear */}
      <div className="p-2.5 border-t border-white/10 space-y-1.5">
        {collapsed ? (
          <button
            type="button"
            onClick={handleToggleThemeMode}
            aria-label="Ganti tema Light atau Dark Liquid Glass"
            title={
              themeMode === "light"
                ? "Beralih ke Dark Liquid Glass"
                : "Beralih ke Light Liquid Glass"
            }
            className="w-full inline-flex items-center justify-center p-2 text-xs font-medium liquid-btn-glass rounded-full"
          >
            {themeMode === "light" ? (
              <Sun className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            ) : (
              <Moon className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
            )}
          </button>
        ) : (
          <div
            role="group"
            aria-label="Pemilih tema tampilan"
            className="grid grid-cols-2 gap-1 p-1 rounded-full liquid-segmented-track"
          >
            <button
              type="button"
              onClick={() => handleSetThemeMode("light")}
              className={`inline-flex items-center justify-center gap-1.5 py-1.5 px-2 text-xs font-medium rounded-full transition-all ${
                themeMode === "light"
                  ? "liquid-segmented-pill font-semibold"
                  : "text-zinc-400 hover:text-zinc-100"
              }`}
            >
              <Sun className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>Light</span>
            </button>
            <button
              type="button"
              onClick={() => handleSetThemeMode("dark")}
              className={`inline-flex items-center justify-center gap-1.5 py-1.5 px-2 text-xs font-medium rounded-full transition-all ${
                themeMode === "dark"
                  ? "liquid-segmented-pill font-semibold"
                  : "text-zinc-400 hover:text-zinc-100"
              }`}
            >
              <Moon className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
              <span>Dark</span>
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={() => openSettingsWithTab("security")}
          aria-label="Pengaturan Aplikasi, PIN Keamanan & Cloud Sync"
          title="Pengaturan Aplikasi, PIN & Cloud Sync"
          className={`w-full inline-flex items-center justify-center gap-2 ${
            collapsed ? "p-2" : "px-3.5 py-2"
          } text-xs font-medium liquid-btn-glass rounded-full whitespace-nowrap`}
        >
          {pinConfigured ? (
            <Lock className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          ) : (
            <Settings className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          )}
          {!collapsed && (
            <span>
              Pengaturan & PIN {pinConfigured ? "(Aktif)" : "(Atur)"}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            setScratchpadOpen(true);
            setMobileDrawerOpen(false);
          }}
          aria-label={`Buka Catatan Cepat (${operatorNotes.length})`}
          title={`Catatan Cepat (${operatorNotes.length})`}
          className={`w-full inline-flex items-center justify-center gap-2 ${
            collapsed ? "p-2" : "px-3.5 py-2"
          } text-xs font-medium liquid-btn-glass rounded-full whitespace-nowrap`}
        >
          <NotebookPen className="w-3.5 h-3.5 shrink-0" />
          {!collapsed && <span>Catatan Cepat ({operatorNotes.length})</span>}
        </button>

        <button
          type="button"
          onClick={handleResetDemoData}
          aria-label="Kosongkan Ruang Kerja"
          title="Kosongkan Ruang Kerja"
          className={`w-full inline-flex items-center justify-center gap-1.5 ${
            collapsed ? "p-2" : "px-3.5 py-1.5"
          } text-xs ${
            confirmClearPending
              ? "text-rose-200 bg-rose-500/20 border border-rose-400/40"
              : "text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/50"
          } rounded-full transition-colors whitespace-nowrap`}
        >
          <RotateCcw className="w-3.5 h-3.5 shrink-0" />
          {!collapsed && (
            <span>
              {confirmClearPending
                ? "Klik Lagi untuk Kosongkan"
                : "Kosongkan Ruang Kerja"}
            </span>
          )}
        </button>
      </div>
    </div>
  );

  return (
    <div id="top" className="min-h-screen flex relative text-zinc-100">
      {/* Optical Refraction Ambient Wallpaper Mesh Behind All Liquid Glass Panels */}
      <div className="liquid-ambient-stage" aria-hidden="true" />

      {/* Edge PIN Security Gate Overlay (Locked OR First-Run PIN Setup) */}
      {(showPinLockOverlay || showFirstPinSetupOverlay) && (
        <EdgePinLockOverlay
          mode={showPinLockOverlay ? "locked" : "first_setup"}
          themeMode={themeMode}
          onChangeThemeMode={handleSetThemeMode}
          onSetupSuccess={() => {
            setPinConfigured(true);
            setAuthenticated(true);
          }}
          onUnlockSuccess={() => {
            setAuthenticated(true);
          }}
          onSkipFirstSetup={() => {
            setSkippedFirstPinSetup(true);
            try {
              window.sessionStorage.setItem(SKIP_FIRST_PIN_SESSION_KEY, "1");
            } catch {
              // Ignore sessionStorage error
            }
          }}
        />
      )}

      {/* Desktop Floating macOS Tahoe Liquid Glass Sidebar Dock */}
      <aside
        className={`hidden lg:block relative z-20 ${
          sidebarCollapsed ? "w-[4.75rem]" : "w-[17rem]"
        } shrink-0 sticky top-0 h-screen p-3 pr-0 transition-[width] duration-200`}
      >
        {renderSidebarContent(sidebarCollapsed)}
      </aside>

      {/* Mobile Floating Liquid Glass Drawer */}
      {mobileDrawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex p-2.5">
          <div
            className="fixed inset-0 liquid-modal-backdrop"
            onClick={() => setMobileDrawerOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-72 max-w-[86vw] h-full">
            {renderSidebarContent(false)}
          </aside>
        </div>
      )}

      {/* Main Spatial Content Shell */}
      <div className="relative z-10 flex-1 flex flex-col min-w-0">
        {/* Floating Apple Liquid Glass Top Navigation Bar */}
        <header className="sticky top-3 z-30 mx-3 sm:mx-5 mt-3 h-14 liquid-glass-topbar rounded-2xl px-3.5 sm:px-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label="Buka menu navigasi"
              className="lg:hidden p-1.5 text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/60 rounded-full"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-xs sm:text-sm font-medium text-zinc-400 whitespace-nowrap truncate">
              <span className="hidden sm:inline text-zinc-500">MuseHub</span>
              <span className="hidden sm:inline mx-2 text-zinc-500/60">/</span>
              <span className="font-semibold text-zinc-100">
                {sectionLabel}
              </span>
            </div>
          </div>

          {/* Center Apple Segmented Control Pill Switcher */}
          <nav
            aria-label="Pintasan tampilan ruang kerja"
            className="hidden xl:inline-flex items-center gap-1 p-1 rounded-full liquid-segmented-track"
          >
            {topSegmentedItems.map((item) => {
              const active = activeSection === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setActiveSection(item.key)}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-full transition-all whitespace-nowrap shrink-0 ${
                    active
                      ? "liquid-segmented-pill font-semibold"
                      : "text-zinc-400 hover:text-zinc-100"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Right Controls: Dual-Theme Liquid Glass Pill + Settings & PIN + Add Account */}
          <div className="flex items-center gap-2 shrink-0">
            {/* 1-Click Light / Dark Apple Liquid Glass Pill Switcher */}
            <div
              role="group"
              aria-label="Sakelar tema Light dan Dark Liquid Glass"
              className="inline-flex items-center p-0.5 rounded-full liquid-segmented-track"
            >
              <button
                type="button"
                onClick={() => handleSetThemeMode("light")}
                aria-label="Tema Light Liquid Glass"
                title="Tema Light Liquid Glass"
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-full transition-all ${
                  themeMode === "light"
                    ? "liquid-segmented-pill font-semibold"
                    : "text-zinc-400 hover:text-zinc-100"
                }`}
              >
                <Sun className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span className="hidden md:inline">Light</span>
              </button>
              <button
                type="button"
                onClick={() => handleSetThemeMode("dark")}
                aria-label="Tema Dark Liquid Glass"
                title="Tema Dark Liquid Glass"
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-full transition-all ${
                  themeMode === "dark"
                    ? "liquid-segmented-pill font-semibold"
                    : "text-zinc-400 hover:text-zinc-100"
                }`}
              >
                <Moon className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                <span className="hidden md:inline">Dark</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => openSettingsWithTab("security")}
              aria-label="Buka pengaturan aplikasi, PIN keamanan & Cloud Sync"
              title="Pengaturan Aplikasi, Tema, PIN & Cloud Sync"
              className="liquid-btn-glass inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-full whitespace-nowrap shrink-0"
            >
              {pinConfigured ? (
                <Lock className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
              )}
              <span className="hidden sm:inline">Pengaturan & PIN</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setEditingAccount(null);
                setAccountModalOpen(true);
              }}
              className="liquid-btn-primary inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold rounded-full whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Tambah Akun</span>
              <span className="sm:hidden">Akun</span>
            </button>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-3 sm:p-5 max-w-[1440px] w-full mx-auto">
          {activeSection === "browser" && (
            <MuseBrowserView
              accounts={accounts}
              bridges={bridges}
              browserTabs={browserTabs}
              activeTabAccountId={activeTabAccountId}
              maxActiveIframes={maxActiveIframes}
              sharedCortex={sharedCortex}
              promptTemplates={promptTemplates}
              pendingInjectPayload={pendingInjectPayload}
              loadingByAccount={loadingByAccount}
              onClearPendingInject={() => setPendingInjectPayload(null)}
              onSelectTabAccount={handleSelectBrowserTab}
              onOpenAccountTab={handleOpenBrowserTab}
              onCloseAccountTab={handleCloseBrowserTab}
              onChangeMaxActiveIframes={handleChangeMaxActiveIframes}
              onHibernateTab={handleHibernateBrowserTab}
              onWakeTab={handleWakeBrowserTab}
              onNavigateTab={handleNavigateBrowserTab}
              onReloadTab={(id) =>
                setBrowserTabs((prev) =>
                  rebalanceActiveTabs(
                    prev.map((t) =>
                      t.accountId === id ? reloadBrowserTab(t, Date.now()) : t
                    ),
                    id,
                    maxActiveIframes
                  )
                )
              }
              onBackTab={(id) =>
                setBrowserTabs((prev) =>
                  rebalanceActiveTabs(
                    prev.map((t) =>
                      t.accountId === id ? goBackBrowserTab(t, Date.now()) : t
                    ),
                    id,
                    maxActiveIframes
                  )
                )
              }
              onForwardTab={(id) =>
                setBrowserTabs((prev) =>
                  rebalanceActiveTabs(
                    prev.map((t) =>
                      t.accountId === id
                        ? goForwardBrowserTab(t, Date.now())
                        : t
                    ),
                    id,
                    maxActiveIframes
                  )
                )
              }
              onSyncInternalTabUrl={handleSyncInternalTabUrl}
              onTriggerQuotaFailover={handleTriggerQuotaFailover}
              onClearAccountCooldown={handleClearAccountCooldown}
              onOpenPromptVaultSettings={() => openSettingsWithTab("prompts")}
              onSendQuickNoteBetweenAccounts={
                handleSendQuickNoteBetweenAccounts
              }
              onCaptureWebOutputToCortex={handleCaptureWebOutputToCortex}
              onOpenAddAccountModal={() => {
                setEditingAccount(null);
                setAccountModalOpen(true);
              }}
              onJumpToFullBridge={() => setActiveSection("bridge")}
              onJumpToCortexStudio={() => setActiveSection("cortex")}
            />
          )}

          {activeSection === "workspace" && (
            <MultiSessionWorkspace
              accounts={accounts}
              bridges={bridges}
              sharedCortex={sharedCortex}
              layoutMode={layoutMode}
              paneAccountIds={paneAccountIds}
              loadingByAccount={loadingByAccount}
              errorByAccount={errorByAccount}
              telemetry={sessionTelemetry}
              onAbortAccountRequest={handleAbortAccountRequest}
              onChangeLayoutMode={(mode) => setLayoutMode(mode)}
              onChangePaneAccount={(paneIdx, accId) => {
                setPaneAccountIds((prev) => {
                  const next = [...prev];
                  next[paneIdx] = accId;
                  return next;
                });
              }}
              onSendPrompt={handleSendSessionPrompt}
              onForwardMessage={handleForwardMessageBetweenAccounts}
              onUpdateAccountMemory={(accountId, memoryContext, systemPrompt) =>
                setAccounts((prev) =>
                  prev.map((a) =>
                    a.id === accountId
                      ? {
                          ...a,
                          memoryContext,
                          systemPrompt,
                          lastActiveAt: nowTime(),
                        }
                      : a
                  )
                )
              }
              onToggleAccountGlobalDna={handleToggleAccountGlobalDna}
              onToggleAccountCapsuleSubscription={
                handleToggleAccountCapsuleSubscription
              }
              onDistillSessionToCortex={handleDistillSessionToCortex}
              onClearSessionMessages={(accountId) =>
                setAccounts((prev) =>
                  prev.map((a) =>
                    a.id === accountId ? { ...a, messages: [] } : a
                  )
                )
              }
              onToggleAccountStatus={handleToggleAccountStatus}
              onOpenAddAccount={() => {
                setEditingAccount(null);
                setAccountModalOpen(true);
              }}
              onDismissAccountError={(accountId) =>
                setErrorByAccount((prev) => ({ ...prev, [accountId]: null }))
              }
            />
          )}

          {activeSection === "bridge" && (
            <MuseChatBridgeView
              accounts={accounts}
              bridges={bridges}
              sharedCortex={sharedCortex}
              selectedBridgeId={selectedBridgeId}
              activeRelayStepLabel={activeRelayStepLabel}
              bridgeError={bridgeError}
              telemetry={sessionTelemetry}
              pausePerTurn={pausePerTurn}
              onTogglePausePerTurn={() => setPausePerTurn((prev) => !prev)}
              pendingRelayTurn={pendingRelayTurn}
              onChangePendingInstruction={handleChangePendingRelayInstruction}
              onConfirmNextTurn={handleConfirmNextRelayTurn}
              onStopRelay={handleStopRelay}
              onSelectBridge={(id) => setSelectedBridgeId(id)}
              onCreateBridge={handleCreateBridge}
              onDeleteBridge={handleDeleteBridge}
              onToggleBridgeSync={(bridgeId) =>
                setBridges((prev) =>
                  prev.map((b) =>
                    b.id === bridgeId
                      ? { ...b, autoSyncMemory: !b.autoSyncMemory }
                      : b
                  )
                )
              }
              onSendBridgeOperatorPrompt={handleSendBridgeOperatorPrompt}
              onTriggerSingleAccountTurn={handleTriggerSingleBridgeAccount}
              onTriggerFullRelay={handleTriggerFullRelay}
              onDistillBridgeToCortex={handleDistillBridgeToCortex}
              onDismissBridgeError={() => setBridgeError(null)}
            />
          )}

          {activeSection === "cortex" && (
            <SharedCortexView
              accounts={accounts}
              sharedCortex={sharedCortex}
              onSaveGlobalDna={handleSaveGlobalDna}
              onCreateCapsule={handleCreateCapsule}
              onUpdateCapsule={handleUpdateCapsule}
              onDeleteCapsule={handleDeleteCapsule}
              onToggleAccountCapsuleSubscription={
                handleToggleAccountCapsuleSubscription
              }
              onToggleAccountGlobalDna={handleToggleAccountGlobalDna}
              onAppendManualEpisodicEntry={handleAppendManualEpisodicEntry}
              onClearEpisodicBus={() =>
                setSharedCortex((prev) => ({ ...prev, episodicBus: [] }))
              }
            />
          )}

          {activeSection === "notes" && (
            <OperatorNotesView
              notes={operatorNotes}
              projectCapsules={sharedCortex.projectCapsules}
              selectedNoteId={selectedNoteId}
              onSelectNote={(id) => setSelectedNoteId(id)}
              onCreateNote={handleCreateOperatorNote}
              onUpdateNote={handleUpdateOperatorNote}
              onTogglePin={(id) =>
                setOperatorNotes((prev) => toggleNotePin(prev, id, nowTime()))
              }
              onDeleteNote={handleDeleteOperatorNote}
              onAddChecklistItem={(id, text) =>
                setOperatorNotes((prev) =>
                  addNoteChecklistItem(prev, id, text, nowTime())
                )
              }
              onToggleChecklistItem={(id, itemId) =>
                setOperatorNotes((prev) =>
                  toggleNoteChecklistItem(prev, id, itemId, nowTime())
                )
              }
              onRemoveChecklistItem={(id, itemId) =>
                setOperatorNotes((prev) =>
                  removeNoteChecklistItem(prev, id, itemId, nowTime())
                )
              }
              onPromoteNoteToCapsule={handlePromoteNoteToCapsule}
              onExportWorkspaceJson={handleExportWorkspaceJson}
              onPreviewWorkspaceBackup={handlePreviewWorkspaceBackup}
              onApplyWorkspaceBackup={handleApplyWorkspaceBackup}
            />
          )}

          {activeSection === "accounts" && (
            <AccountManagerView
              accounts={accounts}
              bridges={bridges}
              sharedCortex={sharedCortex}
              onOpenInBrowserTab={handleJumpToBrowserAccount}
              onOpenInWorkspace={handleJumpToWorkspaceAccount}
              onOpenAddModal={() => {
                setEditingAccount(null);
                setAccountModalOpen(true);
              }}
              onOpenEditModal={(acc) => {
                setEditingAccount(acc);
                setAccountModalOpen(true);
              }}
              onToggleStatus={handleToggleAccountStatus}
              onClearAccountCooldown={handleClearAccountCooldown}
              onDeleteAccount={handleDeleteAccount}
              onJumpToBridges={() => setActiveSection("bridge")}
              onJumpToCortex={() => setActiveSection("cortex")}
            />
          )}
        </main>
      </div>

      {/* Global Slide-Over Scratchpad Sheet */}
      <QuickScratchpadDrawer
        open={scratchpadOpen}
        notes={operatorNotes}
        onClose={() => setScratchpadOpen(false)}
        onCreateQuickNote={handleCreateOperatorNote}
        onAppendToExistingNote={(noteId, bullet) =>
          setOperatorNotes((prev) =>
            appendQuickTextToNote(prev, noteId, bullet, nowTime())
          )
        }
        onOpenFullNotesView={(noteId) => {
          if (noteId) setSelectedNoteId(noteId);
          setScratchpadOpen(false);
          setActiveSection("notes");
        }}
      />

      {/* Global Ctrl+K Apple Spotlight Command Palette */}
      <CommandPaletteModal
        open={commandPaletteOpen}
        accounts={accounts}
        activeAccount={activeAccount}
        sharedCortex={sharedCortex}
        promptTemplates={promptTemplates}
        themeMode={themeMode}
        onChangeThemeMode={handleSetThemeMode}
        onClose={() => setCommandPaletteOpen(false)}
        onNavigateSection={(sec) => setActiveSection(sec)}
        onJumpToBrowserTab={handleJumpToBrowserAccount}
        onJumpToWorkspaceAccount={handleJumpToWorkspaceAccount}
        onOpenQuickScratchpad={() => setScratchpadOpen(true)}
        onOpenNewAccountModal={() => {
          setEditingAccount(null);
          setAccountModalOpen(true);
        }}
        onOpenSettingsModal={(tab) => openSettingsWithTab(tab ?? "security")}
        onTriggerQuotaFailover={() => {
          if (activeAccount) {
            handleTriggerQuotaFailover(activeAccount.id, 180, "");
          }
        }}
        onInjectPromptToActiveTab={handleInjectPromptToActiveTab}
      />

      {/* Application Settings, Theme Selector, Edge PIN Gate, Cloud KV Sync & Prompt Vault Modal */}
      <SecurityAndSyncModal
        open={settingsModalOpen}
        initialTab={settingsInitialTab}
        themeMode={themeMode}
        pinConfigured={pinConfigured}
        cloudSyncEnabled={cloudSyncEnabled}
        syncNotesToCloud={syncNotesToCloud}
        cloudSyncStatusLabel={cloudSyncStatusLabel}
        lastCloudSyncIso={lastCloudSyncIso}
        promptTemplates={promptTemplates}
        activeAccount={activeAccount}
        sharedCortex={sharedCortex}
        pwaInstallPrompt={pwaInstallPrompt}
        onClose={() => setSettingsModalOpen(false)}
        onChangeThemeMode={handleSetThemeMode}
        onPinStateChanged={(nextCfg, nextAuth) => {
          setPinConfigured(nextCfg);
          setAuthenticated(nextAuth);
        }}
        onToggleCloudSync={(enabled) => setCloudSyncEnabled(enabled)}
        onToggleSyncNotesToCloud={(enabled) => setSyncNotesToCloud(enabled)}
        onPushCloudSyncNow={handlePushCloudSyncNow}
        onPullCloudSyncNow={handlePullCloudSyncNow}
        onCreatePromptTemplate={handleCreatePromptTemplate}
        onDeletePromptTemplate={handleDeletePromptTemplate}
        onApplyPromptToActiveTab={handleInjectPromptToActiveTab}
        onTriggerPwaInstall={handleTriggerPwaInstall}
      />

      {accountModalOpen && (
        <AccountFormModal
          existingAccounts={accounts}
          projectCapsules={sharedCortex.projectCapsules}
          editingAccount={editingAccount}
          onClose={() => {
            setAccountModalOpen(false);
            setEditingAccount(null);
          }}
          onSubmitAccount={handleSubmitAccountForm}
        />
      )}
    </div>
  );
}

function SidebarNavButton({
  collapsed,
  active,
  label,
  counter,
  icon,
  onClick,
}: {
  collapsed: boolean;
  active: boolean;
  label: string;
  counter: string;
  icon: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={`${label} (${counter})`}
      className={`w-full flex items-center ${
        collapsed ? "justify-center p-2.5" : "justify-between px-3 py-2"
      } text-xs font-medium rounded-2xl transition-all whitespace-nowrap ${
        active
          ? "liquid-segmented-pill font-semibold text-zinc-100"
          : "text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/50"
      }`}
    >
      <span className="inline-flex items-center gap-2.5">
        <span className={active ? "text-indigo-400" : ""}>{icon}</span>
        {!collapsed && <span>{label}</span>}
      </span>
      {!collapsed && (
        <span
          className={`text-[11px] font-mono tabular-nums ${
            active ? "text-indigo-400 font-semibold" : "text-zinc-500"
          }`}
        >
          {counter}
        </span>
      )}
    </button>
  );
}
