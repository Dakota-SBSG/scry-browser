import { create } from 'zustand';
import { DEFAULT_DEADMAN_DURATION_MS, DEFAULT_SETTINGS } from '@shared/constants';
import type {
  BookmarksState,
  BrowserSettings,
  DeadManSwitchStatus,
  DownloadItemInfo,
  FindInPageResult,
  HistoryEntry,
  PermissionPromptDecision,
  PermissionPromptRequest,
  SavePasswordPromptRequest,
  TabState,
  VaultStatus,
  VpnStatus,
  WindowMeta,
} from '@shared/types';

const DEFAULT_VAULT_STATUS: VaultStatus = {
  configured: false,
  setupRequired: false,
  setupDismissed: false,
  locked: false,
  unlockMode: 'passcode',
  autoLockMinutes: 15,
  lockOnUsbRemove: false,
  hasPasscode: false,
  usbKeys: [],
  connectedValidUsbKey: null,
  fidoSupported: true,
  fidoKeys: [],
  connectedFidoDevices: [],
  hasConnectedRegisteredFidoKey: false,
  failedAttempts: 0,
  lockedUntil: null,
  cipher: 'AES-256-GCM + ARX-512 + AES-256-GCM',
  kdf: 'scrypt + HKDF-SHA256',
  encryptedDataActive: false,
  hardening: {
    arxCascadeActive: true,
    ramKeyShieldActive: false,
    ramMaskRotations: 0,
    packagedBinary: false,
    bytecodeProtected: false,
  },
};

const DEFAULT_DEADMAN_STATUS: DeadManSwitchStatus = {
  enabled: false,
  durationMs: DEFAULT_DEADMAN_DURATION_MS,
  lastCheckInAt: null,
  expiresAt: null,
  remainingMs: null,
  checkInMode: 'activity',
  relaunchAfterNuke: true,
  backgroundWatchdog: false,
  watchdogSupported: false,
  triggered: false,
};

const DEFAULT_VPN_STATUS: VpnStatus = {
  mode: 'tor',
  state: 'disconnected',
  bootstrapProgress: 0,
  bootstrapSummary: null,
  exitCountry: 'auto',
  customProxy: null,
  exitIp: null,
  isTorVerified: false,
  socksPort: null,
  connectedAt: null,
  webrtcProtected: true,
  killSwitchEnabled: false,
  killSwitchBlocking: false,
  binaryAvailable: true,
  errorMessage: null,
};

export type ActiveSidePanel = 'none' | 'shield' | 'vpn' | 'downloads' | 'menu';

export type TabGroupColor = 'indigo' | 'emerald' | 'amber' | 'rose' | 'cyan' | 'violet';

export interface TabGroup {
  id: string;
  name: string;
  color: TabGroupColor;
  collapsed: boolean;
}

export interface ToastNotice {
  text: string;
  tone: 'info' | 'error';
}

interface BrowserStoreState {
  initialized: boolean;
  windowMeta: WindowMeta;
  tabs: TabState[];
  activeTabId: string | null;
  canReopenClosedTab: boolean;
  settings: BrowserSettings;
  bookmarks: BookmarksState;
  history: HistoryEntry[];
  downloads: DownloadItemInfo[];
  vault: VaultStatus;
  deadMan: DeadManSwitchStatus;
  vpn: VpnStatus;
  pendingRecoveryKey: string | null;

  // Ephemeral UI state
  activePanel: ActiveSidePanel;
  sidebarCollapsed: boolean;
  findBarOpen: boolean;
  findQuery: string;
  findMatchCase: boolean;
  findResult: FindInPageResult | null;
  omniboxFocusNonce: number;
  omniboxDropdownOpen: boolean;
  toast: ToastNotice | null;
  pendingPermission: PermissionPromptRequest | null;
  pendingSavePassword: SavePasswordPromptRequest | null;
  tabGroups: TabGroup[];
  tabGroupMap: Record<string, string>; // tabId -> groupId

  // Actions
  initialize: () => () => void;
  respondToPermission: (decision: PermissionPromptDecision) => Promise<void>;
  respondToSavePassword: (save: boolean) => Promise<void>;
  createTabGroup: (name: string, color: TabGroupColor) => string;
  toggleTabGroupCollapsed: (groupId: string) => void;
  deleteTabGroup: (groupId: string) => void;
  assignTabToGroup: (tabId: string, groupId: string | null) => void;
  setActivePanel: (panel: ActiveSidePanel) => void;
  togglePanel: (panel: Exclude<ActiveSidePanel, 'none'>) => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  toggleSidebarCollapsed: () => void;
  openFindBar: () => void;
  closeFindBar: () => void;
  setFindQuery: (query: string) => void;
  setFindMatchCase: (matchCase: boolean) => void;
  setOmniboxDropdownOpen: (open: boolean) => void;
  triggerOmniboxFocus: () => void;
  showToast: (text: string, tone?: 'info' | 'error') => void;
  clearToast: () => void;
  setPendingRecoveryKey: (key: string | null) => void;
  updateSettings: (patch: Partial<BrowserSettings>) => Promise<void>;
  navigateActive: (input: string) => Promise<void>;
}

let toastTimer: number | null = null;

export const useBrowserStore = create<BrowserStoreState>((set, get) => ({
  initialized: false,
  windowMeta: {
    windowId: 0,
    isPrivate: false,
    isMaximized: false,
    isFullScreen: false,
    platform: 'win32',
    nativeTheme: 'dark',
  },
  tabs: [],
  activeTabId: null,
  canReopenClosedTab: false,
  settings: DEFAULT_SETTINGS,
  bookmarks: { folders: [], items: [], quickLinks: [] },
  history: [],
  downloads: [],
  vault: DEFAULT_VAULT_STATUS,
  deadMan: DEFAULT_DEADMAN_STATUS,
  vpn: DEFAULT_VPN_STATUS,
  pendingRecoveryKey: null,

  activePanel: 'none',
  sidebarCollapsed: false,
  findBarOpen: false,
  findQuery: '',
  findMatchCase: false,
  findResult: null,
  omniboxFocusNonce: 0,
  omniboxDropdownOpen: false,
  toast: null,
  pendingPermission: null,
  pendingSavePassword: null,
  tabGroups: [],
  tabGroupMap: {},

  initialize: () => {
    const api = window.browserAPI;
    let active = true;

    void Promise.all([
      api.window.getMeta(),
      api.tabs.getSnapshot(),
      api.settings.get(),
      api.bookmarks.getAll(),
      api.history.list(300),
      api.downloads.list(),
      api.vault.getStatus(),
      api.deadMan.getStatus(),
      api.vpn.getStatus(),
    ]).then(([windowMeta, tabSnap, settings, bookmarks, history, downloads, vault, deadMan, vpn]) => {
      if (!active) return;
      set({
        initialized: true,
        windowMeta,
        tabs: tabSnap.tabs,
        activeTabId: tabSnap.activeTabId,
        canReopenClosedTab: tabSnap.canReopenClosedTab,
        settings,
        bookmarks,
        history,
        downloads,
        vault,
        deadMan,
        vpn,
      });
    });

    const unsubs = [
      api.window.onMetaChanged((windowMeta) => set({ windowMeta })),
      api.vault.onStatusUpdated((vault) => set({ vault })),
      api.deadMan.onStatusUpdated((deadMan) => set({ deadMan })),
      api.vpn.onStatusUpdated((vpn) => set({ vpn })),
      api.permissions.onPromptRequest((req) => set({ pendingPermission: req })),
      api.vault.onSavePasswordPrompt((req) => set({ pendingSavePassword: req })),
      api.tabs.onUpdated((snapshot) =>
        set((state) => {
          const tabChanged = state.activeTabId !== snapshot.activeTabId;
          return {
            tabs: snapshot.tabs,
            activeTabId: snapshot.activeTabId,
            canReopenClosedTab: snapshot.canReopenClosedTab,
            ...(tabChanged ? { findResult: null } : {}),
          };
        })
      ),
      api.tabs.onFindResult((result) => set({ findResult: result })),
      api.settings.onUpdated((settings) => set({ settings })),
      api.bookmarks.onUpdated((bookmarks) => set({ bookmarks })),
      api.history.onUpdated((history) => set({ history })),
      api.downloads.onUpdated((downloads) =>
        set((state) => {
          const hasNewActive =
            downloads.length > state.downloads.length &&
            downloads[0]?.state === 'progressing';
          return {
            downloads,
            ...(hasNewActive ? { activePanel: 'downloads' } : {}),
          };
        })
      ),
      api.shortcuts.onCommand((cmd) => {
        if (cmd === 'focus-omnibox') {
          set((s) => ({ omniboxFocusNonce: s.omniboxFocusNonce + 1 }));
        } else if (cmd === 'open-find') {
          get().openFindBar();
        } else if (cmd === 'close-overlays') {
          if (get().findBarOpen) {
            get().closeFindBar();
          } else if (get().omniboxDropdownOpen) {
            set({ omniboxDropdownOpen: false });
          } else if (get().activePanel !== 'none') {
            set({ activePanel: 'none' });
          }
        } else if (cmd === 'toggle-sidebar') {
          const currentMode = get().settings.layoutMode;
          if (currentMode === 'horizontal') {
            void get().updateSettings({ layoutMode: 'vertical' });
            set({ sidebarCollapsed: false });
          } else {
            get().toggleSidebarCollapsed();
          }
        }
      }),
    ];

    return () => {
      active = false;
      for (const unsub of unsubs) unsub();
    };
  },

  setActivePanel: (panel) => set({ activePanel: panel }),

  togglePanel: (panel) =>
    set((state) => ({
      activePanel: state.activePanel === panel ? 'none' : panel,
    })),

  setSidebarCollapsed: (collapsed) => set({ sidebarCollapsed: collapsed }),

  toggleSidebarCollapsed: () =>
    set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),

  openFindBar: () => set({ findBarOpen: true }),

  closeFindBar: () => {
    void window.browserAPI.tabs.stopFindInPage();
    set({ findBarOpen: false, findResult: null });
  },

  setFindQuery: (findQuery) => set({ findQuery }),

  setFindMatchCase: (findMatchCase) => set({ findMatchCase }),

  setOmniboxDropdownOpen: (omniboxDropdownOpen) => set({ omniboxDropdownOpen }),

  triggerOmniboxFocus: () =>
    set((state) => ({ omniboxFocusNonce: state.omniboxFocusNonce + 1 })),

  showToast: (text, tone = 'info') => {
    if (toastTimer !== null) {
      window.clearTimeout(toastTimer);
    }
    set({ toast: { text, tone } });
    toastTimer = window.setTimeout(() => {
      set({ toast: null });
      toastTimer = null;
    }, 3500);
  },

  clearToast: () => {
    if (toastTimer !== null) {
      window.clearTimeout(toastTimer);
      toastTimer = null;
    }
    set({ toast: null });
  },

  respondToPermission: async (decision) => {
    const current = get().pendingPermission;
    if (!current) return;
    set({ pendingPermission: null });
    await window.browserAPI.permissions.respond(current.id, decision);
  },

  respondToSavePassword: async (save) => {
    const current = get().pendingSavePassword;
    if (!current) return;
    set({ pendingSavePassword: null });
    const res = await window.browserAPI.vault.respondSavePassword(current.id, save);
    if (save) {
      if (res.ok) get().showToast(`Saved login for ${current.site} in ARX-512 Vault.`);
      else get().showToast(res.error ?? 'Could not save password.', 'error');
    }
  },

  createTabGroup: (name, color) => {
    const id = `grp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const trimmed = name.trim() || 'Workspace';
    set((s) => ({
      tabGroups: [...s.tabGroups, { id, name: trimmed, color, collapsed: false }],
    }));
    return id;
  },

  toggleTabGroupCollapsed: (groupId) =>
    set((s) => ({
      tabGroups: s.tabGroups.map((g) =>
        g.id === groupId ? { ...g, collapsed: !g.collapsed } : g
      ),
    })),

  deleteTabGroup: (groupId) =>
    set((s) => {
      const nextMap = { ...s.tabGroupMap };
      for (const [tid, gid] of Object.entries(nextMap)) {
        if (gid === groupId) delete nextMap[tid];
      }
      return {
        tabGroups: s.tabGroups.filter((g) => g.id !== groupId),
        tabGroupMap: nextMap,
      };
    }),

  assignTabToGroup: (tabId, groupId) =>
    set((s) => {
      const nextMap = { ...s.tabGroupMap };
      if (groupId) nextMap[tabId] = groupId;
      else delete nextMap[tabId];
      return { tabGroupMap: nextMap };
    }),

  setPendingRecoveryKey: (pendingRecoveryKey) => set({ pendingRecoveryKey }),

  updateSettings: async (patch) => {
    const updated = await window.browserAPI.settings.update(patch);
    set({ settings: updated });
  },

  navigateActive: async (input) => {
    const result = await window.browserAPI.tabs.navigate(input);
    if (!result.ok && result.error) {
      get().showToast(result.error, 'error');
    }
  },
}));

export function selectActiveTab(state: BrowserStoreState): TabState | null {
  if (!state.activeTabId) return null;
  return state.tabs.find((t) => t.id === state.activeTabId) ?? null;
}
