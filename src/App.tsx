/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from "react";
import {
  ArrowRightLeft,
  CheckCircle2,
  FileText,
  Globe,
  LayoutGrid,
  Menu,
  NotebookPen,
  PauseCircle,
  Plus,
  RotateCcw,
  Users,
  X,
} from "lucide-react";
import {
  INITIAL_BRIDGE_CHANNELS,
  INITIAL_MUSE_ACCOUNTS,
  INITIAL_OPERATOR_NOTES,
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
  createDefaultBrowserTab,
  goBackBrowserTab,
  goForwardBrowserTab,
  navigateBrowserTab,
  reloadBrowserTab,
  syncInternalTabNavigation,
} from "./utils/museBrowserLogic";
import type { NewNoteInput, OperatorNote } from "./utils/operatorNotesLogic";
import {
  addNoteChecklistItem,
  appendQuickTextToNote,
  createOperatorNote,
  removeNoteChecklistItem,
  toggleNoteChecklistItem,
  toggleNotePin,
  validateWorkspaceBackupPayload,
} from "./utils/operatorNotesLogic";
import { MuseBrowserView } from "./components/MuseBrowserView";
import { MultiSessionWorkspace } from "./components/MultiSessionWorkspace";
import { MuseChatBridgeView } from "./components/MuseChatBridgeView";
import { OperatorNotesView } from "./components/OperatorNotesView";
import { QuickScratchpadDrawer } from "./components/QuickScratchpadDrawer";
import { AccountManagerView } from "./components/AccountManagerView";
import { AccountFormModal } from "./components/AccountFormModal";
import { AccountAvatar } from "./components/AccountAvatar";

type ActiveSection = "browser" | "workspace" | "bridge" | "notes" | "accounts";

const STORAGE_KEY = "musehub_workspace_state_v4";
const LEGACY_STORAGE_KEY = "musehub_workspace_state_v3";

function buildInitialBrowserTabs(accounts: MuseAccount[]): BrowserTabState[] {
  return accounts
    .slice(0, 3)
    .map((acc) =>
      createDefaultBrowserTab(acc.id, acc.portalUrl || "https://muse.ai/")
    );
}

interface PersistedWorkspaceState {
  accounts: MuseAccount[];
  bridges: BridgeChannel[];
  layoutMode: WorkspaceLayoutMode;
  paneAccountIds: string[];
  browserTabs: BrowserTabState[];
  activeTabAccountId: string;
  operatorNotes: OperatorNote[];
}

function loadInitialState(): PersistedWorkspaceState {
  try {
    const raw =
      window.localStorage.getItem(STORAGE_KEY) ??
      window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedWorkspaceState>;
      if (Array.isArray(parsed.accounts) && Array.isArray(parsed.bridges)) {
        const tabs =
          Array.isArray(parsed.browserTabs) && parsed.browserTabs.length > 0
            ? parsed.browserTabs.map((t) => ({
                ...t,
                frameUrl: t.frameUrl || t.currentUrl || "https://muse.ai/",
                reloadNonce:
                  typeof t.reloadNonce === "number" ? t.reloadNonce : 0,
              }))
            : buildInitialBrowserTabs(parsed.accounts);
        const loadedNotes =
          Array.isArray(parsed.operatorNotes) && parsed.operatorNotes.length > 0
            ? parsed.operatorNotes
            : INITIAL_OPERATOR_NOTES;

        return {
          accounts: parsed.accounts,
          bridges: parsed.bridges,
          layoutMode:
            parsed.layoutMode === 1 ||
            parsed.layoutMode === 2 ||
            parsed.layoutMode === 4
              ? parsed.layoutMode
              : 2,
          paneAccountIds:
            Array.isArray(parsed.paneAccountIds) &&
            parsed.paneAccountIds.length > 0
              ? parsed.paneAccountIds
              : INITIAL_MUSE_ACCOUNTS.map((a) => a.id),
          browserTabs: tabs,
          activeTabAccountId:
            parsed.activeTabAccountId ||
            tabs[0]?.accountId ||
            parsed.accounts[0]?.id ||
            "",
          operatorNotes: loadedNotes,
        };
      }
    }
  } catch {
    // Fallback cleanly to deterministic seed data
  }

  const seedTabs = buildInitialBrowserTabs(INITIAL_MUSE_ACCOUNTS);
  return {
    accounts: INITIAL_MUSE_ACCOUNTS,
    bridges: INITIAL_BRIDGE_CHANNELS,
    layoutMode: 2,
    paneAccountIds: INITIAL_MUSE_ACCOUNTS.map((a) => a.id),
    browserTabs: seedTabs,
    activeTabAccountId: seedTabs[0]?.accountId ?? "",
    operatorNotes: INITIAL_OPERATOR_NOTES,
  };
}

function getInitialSectionFromUrl(): ActiveSection {
  try {
    const params = new URLSearchParams(window.location.search);
    const v = params.get("view");
    if (
      v === "browser" ||
      v === "bridge" ||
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
  const [activeSection, setActiveSection] = useState<ActiveSection>(() =>
    getInitialSectionFromUrl()
  );
  const [accounts, setAccounts] = useState<MuseAccount[]>(initial.accounts);
  const [bridges, setBridges] = useState<BridgeChannel[]>(initial.bridges);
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

  // Standalone Personal Notes & Idea Board (100% isolated from Muse AI context)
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
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  // Account Modal state
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<MuseAccount | null>(null);

  // Async states per isolated account container & bridge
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

  useEffect(() => {
    try {
      const payload: PersistedWorkspaceState = {
        accounts,
        bridges,
        layoutMode,
        paneAccountIds,
        browserTabs,
        activeTabAccountId,
        operatorNotes,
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
    operatorNotes,
  ]);

  const nowTime = () => formatTimeShort(new Date().toISOString());

  // --- Isolated Session AI Call (Includes CSRF Header Verification) ---
  const requestIsolatedAccountReply = async (
    targetAccount: MuseAccount,
    currentHistory: SessionMessage[],
    promptText: string
  ) => {
    setLoadingByAccount((prev) => ({ ...prev, [targetAccount.id]: true }));
    setErrorByAccount((prev) => ({ ...prev, [targetAccount.id]: null }));

    try {
      const response = await fetch("/api/muse/session-reply", {
        method: "POST",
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
            memoryContext: targetAccount.memoryContext,
          },
          history: currentHistory.map((m) => ({
            senderLabel: m.senderLabel,
            role: m.senderRole,
            content: m.content,
          })),
          prompt: promptText,
        }),
      });

      const data = (await response.json()) as {
        reply?: string;
        error?: string;
      };

      if (!response.ok || !data.reply) {
        throw new Error(
          data.error || "Gagal mendapatkan balasan dari sesi akun Muse AI."
        );
      }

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
      const msg =
        err instanceof Error
          ? err.message
          : "Terjadi kesalahan saat menghubungi server AI.";
      setErrorByAccount((prev) => ({ ...prev, [targetAccount.id]: msg }));
    } finally {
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

    if (autoReply && toAcc.status === "active") {
      await requestIsolatedAccountReply(
        toAcc,
        nextTargetMessages,
        `Tanggapi kiriman dari ${fromAcc.name} (${fromAcc.handle}) berikut sesuai keahlian Anda:\n${noteText}`
      );
    }
  };

  // --- Muse Chat Bridge Execution ---
  const executeSingleBridgeTurn = async (
    bridge: BridgeChannel,
    speakerAccount: MuseAccount,
    nextPartnerHandle: string | undefined,
    currentMessages: BridgeMessage[],
    customInstruction?: string
  ): Promise<BridgeMessage | null> => {
    setActiveRelayStepLabel(
      `${speakerAccount.name} (${speakerAccount.handle}) sedang menanggapi di jembatan...`
    );

    const partnerAccounts = bridge.participantIds
      .map((id) => accounts.find((a) => a.id === id))
      .filter((a): a is MuseAccount => Boolean(a));

    const response = await fetch("/api/muse/bridge-turn", {
      method: "POST",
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
          memoryContext: speakerAccount.memoryContext,
        },
        partnerAccounts: partnerAccounts.map((p) => ({
          id: p.id,
          name: p.name,
          handle: p.handle,
          role: p.role,
          systemPrompt: p.systemPrompt,
          memoryContext: p.memoryContext,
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

    const data = (await response.json()) as { reply?: string; error?: string };
    if (!response.ok || !data.reply) {
      throw new Error(
        data.error ||
          `Gagal memproses giliran jembatan untuk ${speakerAccount.name}.`
      );
    }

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
    }

    return newBridgeMsg;
  };

  const handleSendBridgeOperatorPrompt = async (
    bridgeId: string,
    prompt: string,
    mode: "relay_all" | "single_target",
    targetAccountId?: string
  ) => {
    const bridge = bridges.find((b) => b.id === bridgeId);
    if (!bridge) return;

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

    let runningThread = [...bridge.messages, operatorMsg];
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
        for (let i = 0; i < relayQueue.length; i++) {
          const speaker = relayQueue[i];
          const nextPartner =
            relayQueue[(i + 1) % relayQueue.length]?.handle;
          const created = await executeSingleBridgeTurn(
            bridge,
            speaker,
            relayQueue.length > 1 ? nextPartner : undefined,
            runningThread,
            i === 0
              ? prompt
              : `Tanggapi masukan dari ${relayQueue[i - 1].name} (${relayQueue[i - 1].handle}) dan lengkapi dari sudut pandang peran Anda.`
          );
          if (created) {
            runningThread = [...runningThread, created];
          }
        }
      }
    } catch (err) {
      setBridgeError(
        err instanceof Error
          ? err.message
          : "Gagal menjalankan komunikasi Muse Chat Bridge."
      );
    } finally {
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
      setBridgeError(
        err instanceof Error
          ? err.message
          : "Gagal memicu respons akun di Muse Chat Bridge."
      );
    } finally {
      setActiveRelayStepLabel(null);
    }
  };

  const handleTriggerFullRelay = async (bridgeId: string) => {
    const bridge = bridges.find((b) => b.id === bridgeId);
    if (!bridge) return;

    setBridgeError(null);
    let runningThread = [...bridge.messages];
    try {
      const relayQueue = getNextRelayAccounts(bridge, accounts, 3);
      for (let i = 0; i < relayQueue.length; i++) {
        const speaker = relayQueue[i];
        const nextPartner = relayQueue[(i + 1) % relayQueue.length]?.handle;
        const created = await executeSingleBridgeTurn(
          bridge,
          speaker,
          relayQueue.length > 1 ? nextPartner : undefined,
          runningThread
        );
        if (created) {
          runningThread = [...runningThread, created];
        }
      }
    } catch (err) {
      setBridgeError(
        err instanceof Error
          ? err.message
          : "Gagal menjalankan relay otomatis antar akun."
      );
    } finally {
      setActiveRelayStepLabel(null);
    }
  };

  // --- Account CRUD Handlers (Collision-Free Container Allocation) ---
  const handleSubmitAccountForm = (
    input: NewAccountInput,
    editingId?: string
  ) => {
    const cleanHandle = normalizeHandle(input.handle);
    const ts = nowTime();
    const cleanPortalUrl = input.portalUrl?.trim() || "https://muse.ai/";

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
        status: "active",
        systemPrompt: input.systemPrompt.trim(),
        memoryContext: input.memoryContext?.trim() ?? "",
        quickPrompts: [
          `Perkenalkan fokus kerja ${cleanHandle}`,
          "Susun ringkasan prioritas hari ini",
        ],
        lastActiveAt: ts,
        messages: [
          {
            id: `m-init-${Date.now()}`,
            senderRole: "assistant",
            senderLabel: input.name.trim(),
            content: `Kontainer sesi ${uniqueContainerId} untuk ${input.name.trim()} (${cleanHandle}) telah aktif dan siap digunakan di ${cleanPortalUrl}.`,
            timestamp: ts,
          },
        ],
      };

      setAccounts((prev) => [...prev, newAcc]);
      setPaneAccountIds((prev) => [...prev, newAcc.id]);
      setBrowserTabs((prev) => [
        ...prev,
        createDefaultBrowserTab(newAcc.id, cleanPortalUrl),
      ]);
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
              lastActiveAt: nowTime(),
            }
          : acc
      )
    );
  };

  const handleDeleteAccount = (accountId: string) => {
    const targetAcc = accounts.find((a) => a.id === accountId);
    if (targetAcc?.containerId) {
      fetch("/api/muse/clear-container-cookies", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "MuseHub",
        },
        body: JSON.stringify({ containerId: targetAcc.containerId }),
      }).catch(() => {
        // Best-effort cleanup of server-side container cookie jar
      });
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

  const handleOpenAccountInWorkspace = (accountId: string) => {
    const targetAcc = accounts.find((a) => a.id === accountId);
    if (activeSection === "browser") {
      setBrowserTabs((prev) => {
        if (prev.some((t) => t.accountId === accountId)) return prev;
        return [
          ...prev,
          createDefaultBrowserTab(
            accountId,
            targetAcc?.portalUrl || "https://muse.ai/"
          ),
        ];
      });
      setActiveTabAccountId(accountId);
      setMobileDrawerOpen(false);
      return;
    }

    setPaneAccountIds((prev) => {
      const without = prev.filter((id) => id !== accountId);
      return [accountId, ...without];
    });
    setActiveSection("workspace");
    setMobileDrawerOpen(false);
  };

  // --- Multi-Tab Web Browser Handlers ---
  const handleOpenBrowserTab = (accountId: string) => {
    const targetAcc = accounts.find((a) => a.id === accountId);
    setBrowserTabs((prev) => {
      if (prev.some((t) => t.accountId === accountId)) return prev;
      return [
        ...prev,
        createDefaultBrowserTab(
          accountId,
          targetAcc?.portalUrl || "https://muse.ai/"
        ),
      ];
    });
    setActiveTabAccountId(accountId);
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
    const validationCheck = navigateBrowserTab(existing, rawUrl);
    if (validationCheck.error) {
      return validationCheck.error;
    }
    setBrowserTabs((prev) =>
      prev.map((t) =>
        t.accountId === accountId ? navigateBrowserTab(t, rawUrl).tab : t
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

  // --- Standalone Personal Notes Handlers (Isolated from Muse AI Context) ---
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

  // --- Workspace Backup Export & Validated Import ---
  const handleExportWorkspaceJson = () => {
    const snapshot: PersistedWorkspaceState = {
      accounts,
      bridges,
      layoutMode,
      paneAccountIds,
      browserTabs,
      activeTabAccountId,
      operatorNotes,
    };
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], {
      type: "application/json;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "cadangan-musehub-studio.json";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleImportWorkspaceJson = (rawJsonText: string): string | undefined => {
    try {
      const parsed = JSON.parse(rawJsonText) as unknown;
      const check = validateWorkspaceBackupPayload(parsed);
      if (!check.valid) {
        return check.error;
      }
      const validData = parsed as Partial<PersistedWorkspaceState>;
      const nextAccounts = validData.accounts ?? INITIAL_MUSE_ACCOUNTS;
      const nextBridges = validData.bridges ?? [];
      const nextNotes = validData.operatorNotes ?? operatorNotes;
      const nextTabs = buildInitialBrowserTabs(nextAccounts);

      setAccounts(nextAccounts);
      setBridges(nextBridges);
      setOperatorNotes(nextNotes);
      setSelectedNoteId(nextNotes[0]?.id ?? "");
      setPaneAccountIds(nextAccounts.map((a) => a.id));
      setBrowserTabs(nextTabs);
      setActiveTabAccountId(nextTabs[0]?.accountId ?? "");
      return undefined;
    } catch {
      return "Format file JSON tidak dapat dibaca.";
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
    const remaining = bridges.filter((b) => b.id !== bridgeId);
    setBridges(remaining);
    if (selectedBridgeId === bridgeId) {
      setSelectedBridgeId(remaining[0]?.id ?? "");
    }
  };

  const handleResetDemoData = () => {
    const seedTabs = buildInitialBrowserTabs(INITIAL_MUSE_ACCOUNTS);
    setAccounts(INITIAL_MUSE_ACCOUNTS);
    setBridges(INITIAL_BRIDGE_CHANNELS);
    setLayoutMode(2);
    setPaneAccountIds(INITIAL_MUSE_ACCOUNTS.map((a) => a.id));
    setBrowserTabs(seedTabs);
    setActiveTabAccountId(seedTabs[0]?.accountId ?? "");
    setSelectedBridgeId(INITIAL_BRIDGE_CHANNELS[0].id);
    setOperatorNotes(INITIAL_OPERATOR_NOTES);
    setSelectedNoteId(INITIAL_OPERATOR_NOTES[0].id);
    setMobileDrawerOpen(false);
  };

  const sectionLabel =
    activeSection === "browser"
      ? "Multi-Tab Web (muse.ai)"
      : activeSection === "workspace"
        ? "Ruang Kerja Multi-Sesi"
        : activeSection === "bridge"
          ? "Muse Chat Bridge"
          : activeSection === "notes"
            ? "Catatan & Ide Pribadi"
            : "Manajer Kontainer Akun";

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white border-r border-slate-200">
      {/* Brand Wordmark */}
      <div className="h-14 px-5 border-b border-slate-200 flex items-center justify-between">
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            setActiveSection("browser");
            setMobileDrawerOpen(false);
          }}
          className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          MuseHub Studio
        </a>
        <button
          type="button"
          onClick={() => setMobileDrawerOpen(false)}
          aria-label="Tutup navigasi samping"
          className="lg:hidden p-1.5 text-slate-500 hover:text-slate-900 rounded-lg"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Primary Workspace Views */}
      <nav aria-label="Menu utama MuseHub" className="p-3 space-y-1">
        <button
          type="button"
          onClick={() => {
            setActiveSection("browser");
            setMobileDrawerOpen(false);
          }}
          className={`w-full flex items-center justify-between px-3 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
            activeSection === "browser"
              ? "bg-slate-900 text-white"
              : "text-slate-700 hover:bg-slate-100"
          }`}
        >
          <span className="inline-flex items-center gap-2.5">
            <Globe className="w-4 h-4" />
            Browser Akun
          </span>
          <span
            className={`text-xs font-mono tabular-nums ${
              activeSection === "browser" ? "text-slate-300" : "text-slate-400"
            }`}
          >
            {browserTabs.length}T
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveSection("workspace");
            setMobileDrawerOpen(false);
          }}
          className={`w-full flex items-center justify-between px-3 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
            activeSection === "workspace"
              ? "bg-slate-900 text-white"
              : "text-slate-700 hover:bg-slate-100"
          }`}
        >
          <span className="inline-flex items-center gap-2.5">
            <LayoutGrid className="w-4 h-4" />
            Ruang Kerja Sesi
          </span>
          <span
            className={`text-xs font-mono tabular-nums ${
              activeSection === "workspace"
                ? "text-slate-300"
                : "text-slate-400"
            }`}
          >
            {layoutMode}P
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveSection("bridge");
            setMobileDrawerOpen(false);
          }}
          className={`w-full flex items-center justify-between px-3 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
            activeSection === "bridge"
              ? "bg-slate-900 text-white"
              : "text-slate-700 hover:bg-slate-100"
          }`}
        >
          <span className="inline-flex items-center gap-2.5">
            <ArrowRightLeft className="w-4 h-4" />
            Muse Chat Bridge
          </span>
          <span
            className={`text-xs font-mono tabular-nums ${
              activeSection === "bridge" ? "text-slate-300" : "text-slate-400"
            }`}
          >
            {bridges.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveSection("notes");
            setMobileDrawerOpen(false);
          }}
          className={`w-full flex items-center justify-between px-3 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
            activeSection === "notes"
              ? "bg-slate-900 text-white"
              : "text-slate-700 hover:bg-slate-100"
          }`}
        >
          <span className="inline-flex items-center gap-2.5">
            <FileText className="w-4 h-4" />
            Catatan & Ide
          </span>
          <span
            className={`text-xs font-mono tabular-nums ${
              activeSection === "notes" ? "text-slate-300" : "text-slate-400"
            }`}
          >
            {operatorNotes.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveSection("accounts");
            setMobileDrawerOpen(false);
          }}
          className={`w-full flex items-center justify-between px-3 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
            activeSection === "accounts"
              ? "bg-slate-900 text-white"
              : "text-slate-700 hover:bg-slate-100"
          }`}
        >
          <span className="inline-flex items-center gap-2.5">
            <Users className="w-4 h-4" />
            Manajer Akun
          </span>
          <span
            className={`text-xs font-mono tabular-nums ${
              activeSection === "accounts"
                ? "text-slate-300"
                : "text-slate-400"
            }`}
          >
            {accounts.length}
          </span>
        </button>
      </nav>

      {/* Quick Account Switcher List */}
      <div className="px-4 pt-4 pb-2 border-t border-slate-200 flex items-center justify-between">
        <span className="text-xs font-semibold text-slate-500">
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
          className="text-xs font-medium text-blue-600 hover:text-blue-700 whitespace-nowrap"
        >
          + Baru
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-3 pb-3 space-y-1">
        {accounts.map((acc) => {
          const isSelectedInCurrentView =
            activeSection === "browser"
              ? activeTabAccountId === acc.id
              : paneAccountIds.slice(0, layoutMode).includes(acc.id) &&
                activeSection === "workspace";

          return (
            <button
              key={acc.id}
              type="button"
              onClick={() => handleOpenAccountInWorkspace(acc.id)}
              className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left transition-colors ${
                isSelectedInCurrentView
                  ? "bg-blue-50/80 text-slate-900"
                  : "hover:bg-slate-100 text-slate-700"
              }`}
            >
              <AccountAvatar
                name={acc.name}
                avatarUrl={acc.avatarUrl}
                size="sm"
              />
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-slate-900 truncate">
                  {acc.name}
                </div>
                <div className="text-[11px] font-mono text-slate-500 truncate">
                  {acc.containerId} · {acc.handle}
                </div>
              </div>
              {acc.status === "active" ? (
                <CheckCircle2
                  aria-label="Aktif"
                  className="w-3.5 h-3.5 text-emerald-600 shrink-0"
                />
              ) : (
                <PauseCircle
                  aria-label="Dijeda"
                  className="w-3.5 h-3.5 text-amber-600 shrink-0"
                />
              )}
            </button>
          );
        })}
      </div>

      {/* Footer Actions: Quick Scratchpad Drawer Trigger + Reset */}
      <div className="p-3 border-t border-slate-200 space-y-1.5">
        <button
          type="button"
          onClick={() => {
            setScratchpadOpen(true);
            setMobileDrawerOpen(false);
          }}
          className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
        >
          <NotebookPen className="w-3.5 h-3.5" />
          Catatan Cepat ({operatorNotes.length})
        </button>

        <button
          type="button"
          onClick={handleResetDemoData}
          className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Pulihkan Data Awal
        </button>
      </div>
    </div>
  );

  return (
    <div id="top" className="min-h-screen flex bg-slate-50 text-slate-900">
      {/* Desktop Sidebar (256px) */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileDrawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileDrawerOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-72 max-w-[85vw] h-full">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* SaaS Top Bar Contract: Zone 1 Breadcrumb — Zone 2 (5 Single-Line Nav Links) — Zone 3 (1 Primary CTA) */}
        <header className="h-14 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-8 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label="Buka menu navigasi"
              className="lg:hidden p-1.5 text-slate-600 hover:text-slate-900 rounded-lg"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-sm font-medium text-slate-600 truncate">
              <span className="text-slate-400">MuseHub</span>
              <span className="mx-2 text-slate-300">/</span>
              <span className="font-semibold text-slate-900">
                {sectionLabel}
              </span>
            </div>
          </div>

          <nav
            aria-label="Pintasan tampilan ruang kerja"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600"
          >
            <button
              type="button"
              onClick={() => setActiveSection("browser")}
              className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 ${
                activeSection === "browser"
                  ? "text-slate-900 underline underline-offset-8 decoration-2 decoration-blue-600"
                  : ""
              }`}
            >
              Browser Akun
            </button>
            <button
              type="button"
              onClick={() => setActiveSection("workspace")}
              className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 ${
                activeSection === "workspace"
                  ? "text-slate-900 underline underline-offset-8 decoration-2 decoration-blue-600"
                  : ""
              }`}
            >
              Ruang Kerja
            </button>
            <button
              type="button"
              onClick={() => setActiveSection("bridge")}
              className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 ${
                activeSection === "bridge"
                  ? "text-slate-900 underline underline-offset-8 decoration-2 decoration-blue-600"
                  : ""
              }`}
            >
              Muse Chat
            </button>
            <button
              type="button"
              onClick={() => setActiveSection("notes")}
              className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 ${
                activeSection === "notes"
                  ? "text-slate-900 underline underline-offset-8 decoration-2 decoration-blue-600"
                  : ""
              }`}
            >
              Catatan Ide
            </button>
            <button
              type="button"
              onClick={() => setActiveSection("accounts")}
              className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 ${
                activeSection === "accounts"
                  ? "text-slate-900 underline underline-offset-8 decoration-2 decoration-blue-600"
                  : ""
              }`}
            >
              Manajer Akun
            </button>
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => {
                setEditingAccount(null);
                setAccountModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Tambah Akun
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
              loadingByAccount={loadingByAccount}
              onSelectTabAccount={(id) => setActiveTabAccountId(id)}
              onOpenAccountTab={handleOpenBrowserTab}
              onCloseAccountTab={handleCloseBrowserTab}
              onNavigateTab={handleNavigateBrowserTab}
              onReloadTab={(id) =>
                setBrowserTabs((prev) =>
                  prev.map((t) =>
                    t.accountId === id ? reloadBrowserTab(t) : t
                  )
                )
              }
              onBackTab={(id) =>
                setBrowserTabs((prev) =>
                  prev.map((t) =>
                    t.accountId === id ? goBackBrowserTab(t) : t
                  )
                )
              }
              onForwardTab={(id) =>
                setBrowserTabs((prev) =>
                  prev.map((t) =>
                    t.accountId === id ? goForwardBrowserTab(t) : t
                  )
                )
              }
              onSyncInternalTabUrl={handleSyncInternalTabUrl}
              onSendQuickNoteBetweenAccounts={
                handleSendQuickNoteBetweenAccounts
              }
              onOpenAddAccountModal={() => {
                setEditingAccount(null);
                setAccountModalOpen(true);
              }}
              onJumpToFullBridge={() => setActiveSection("bridge")}
            />
          )}

          {activeSection === "workspace" && (
            <MultiSessionWorkspace
              accounts={accounts}
              bridges={bridges}
              layoutMode={layoutMode}
              paneAccountIds={paneAccountIds}
              loadingByAccount={loadingByAccount}
              errorByAccount={errorByAccount}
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
              selectedBridgeId={selectedBridgeId}
              activeRelayStepLabel={activeRelayStepLabel}
              bridgeError={bridgeError}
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
              onDismissBridgeError={() => setBridgeError(null)}
            />
          )}

          {activeSection === "notes" && (
            <OperatorNotesView
              notes={operatorNotes}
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
              onExportWorkspaceJson={handleExportWorkspaceJson}
              onImportWorkspaceJson={handleImportWorkspaceJson}
            />
          )}

          {activeSection === "accounts" && (
            <AccountManagerView
              accounts={accounts}
              bridges={bridges}
              onOpenInWorkspace={handleOpenAccountInWorkspace}
              onOpenAddModal={() => {
                setEditingAccount(null);
                setAccountModalOpen(true);
              }}
              onOpenEditModal={(acc) => {
                setEditingAccount(acc);
                setAccountModalOpen(true);
              }}
              onToggleStatus={handleToggleAccountStatus}
              onDeleteAccount={handleDeleteAccount}
              onJumpToBridges={() => setActiveSection("bridge")}
            />
          )}
        </main>
      </div>

      {/* Global Slide-Over Scratchpad Drawer (Accessible from Any View) */}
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

      {accountModalOpen && (
        <AccountFormModal
          existingAccounts={accounts}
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
