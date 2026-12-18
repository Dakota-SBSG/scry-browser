import type {
  ActionResult,
  BookmarkFolder,
  BookmarkItem,
  BookmarksState,
  BrowserSettings,
  ClearBrowsingDataOptions,
  CustomFilterList,
  CustomProxyConfig,
  DeadManSwitchConfigInput,
  DeadManSwitchStatus,
  DownloadItemInfo,
  FidoDeviceInfo,
  FilterListUpdateSummary,
  FindInPageResult,
  HistoryEntry,
  InstalledPlugin,
  PermissionPromptDecision,
  PermissionPromptRequest,
  QuickLink,
  SavePasswordPromptRequest,
  ShortcutCommand,
  TabsSnapshot,
  UpdateCheckResult,
  UsbDriveInfo,
  VaultFileCryptoResult,
  VaultCredential,
  VaultNote,
  VaultSetupInput,
  VaultSetupResult,
  VaultStatus,
  VaultUnlockInput,
  VaultUnlockMode,
  ViewportBounds,
  VpnExitCountry,
  VpnMode,
  VpnStatus,
  WindowMeta,
} from './types';

export const IPC_CHANNELS = {
  // Window
  WINDOW_GET_META: 'window:get-meta',
  WINDOW_MINIMIZE: 'window:minimize',
  WINDOW_MAXIMIZE_TOGGLE: 'window:maximize-toggle',
  WINDOW_CLOSE: 'window:close',
  WINDOW_NEW: 'window:new',
  WINDOW_NEW_PRIVATE: 'window:new-private',
  WINDOW_META_CHANGED: 'window:meta-changed',
  WINDOW_SHOW_TAB_CONTEXT_MENU: 'window:show-tab-context-menu',

  // Viewport
  VIEWPORT_SET_BOUNDS: 'viewport:set-bounds',
  VIEWPORT_SET_VISIBLE: 'viewport:set-visible',

  // Tabs
  TABS_GET_SNAPSHOT: 'tabs:get-snapshot',
  TABS_CREATE: 'tabs:create',
  TABS_CLOSE: 'tabs:close',
  TABS_SELECT: 'tabs:select',
  TABS_DUPLICATE: 'tabs:duplicate',
  TABS_TOGGLE_PIN: 'tabs:toggle-pin',
  TABS_TOGGLE_MUTE: 'tabs:toggle-mute',
  TABS_REORDER: 'tabs:reorder',
  TABS_REOPEN_CLOSED: 'tabs:reopen-closed',
  TABS_NAVIGATE: 'tabs:navigate',
  TABS_GO_BACK: 'tabs:go-back',
  TABS_GO_FORWARD: 'tabs:go-forward',
  TABS_RELOAD_OR_STOP: 'tabs:reload-or-stop',
  TABS_GO_HOME: 'tabs:go-home',
  TABS_SET_ZOOM: 'tabs:set-zoom',
  TABS_ZOOM_DELTA: 'tabs:zoom-delta',
  TABS_RESET_ZOOM: 'tabs:reset-zoom',
  TABS_TOGGLE_DEVTOOLS: 'tabs:toggle-devtools',
  TABS_FIND_IN_PAGE: 'tabs:find-in-page',
  TABS_STOP_FIND: 'tabs:stop-find',
  TABS_UPDATED: 'tabs:updated',
  TABS_FIND_RESULT: 'tabs:find-result',

  // Shortcuts pushed from Main -> Renderer
  SHORTCUT_COMMAND: 'shortcut:command',

  // History
  HISTORY_LIST: 'history:list',
  HISTORY_SEARCH: 'history:search',
  HISTORY_DELETE: 'history:delete',
  HISTORY_CLEAR: 'history:clear',
  HISTORY_UPDATED: 'history:updated',

  // Bookmarks
  BOOKMARKS_GET: 'bookmarks:get',
  BOOKMARKS_ADD: 'bookmarks:add',
  BOOKMARKS_UPDATE: 'bookmarks:update',
  BOOKMARKS_REMOVE: 'bookmarks:remove',
  BOOKMARKS_REMOVE_BY_URL: 'bookmarks:remove-by-url',
  BOOKMARKS_CREATE_FOLDER: 'bookmarks:create-folder',
  BOOKMARKS_RENAME_FOLDER: 'bookmarks:rename-folder',
  BOOKMARKS_DELETE_FOLDER: 'bookmarks:delete-folder',
  BOOKMARKS_SAVE_QUICK_LINKS: 'bookmarks:save-quick-links',
  BOOKMARKS_IMPORT_HTML: 'bookmarks:import-html',
  BOOKMARKS_EXPORT_HTML: 'bookmarks:export-html',
  BOOKMARKS_UPDATED: 'bookmarks:updated',

  // Settings & Privacy
  SETTINGS_GET: 'settings:get',
  SETTINGS_UPDATE: 'settings:update',
  SETTINGS_UPDATED: 'settings:updated',
  // Privacy & Data
  PRIVACY_TOGGLE_SITE_ALLOWLIST: 'privacy:toggle-site-allowlist',
  PRIVACY_CLEAR_DATA: 'privacy:clear-data',
  PRIVACY_SCORCHED_EARTH: 'privacy:scorched-earth',

  // Built-in Free VPN (Tor)
  VPN_GET_STATUS: 'vpn:get-status',
  VPN_CONNECT: 'vpn:connect',
  VPN_DISCONNECT: 'vpn:disconnect',
  VPN_NEW_IDENTITY: 'vpn:new-identity',
  VPN_SET_EXIT_COUNTRY: 'vpn:set-exit-country',
  VPN_SET_KILL_SWITCH: 'vpn:set-kill-switch',
  VPN_SET_MODE: 'vpn:set-mode',
  VPN_SET_CUSTOM_PROXY: 'vpn:set-custom-proxy',
  VPN_STATUS_UPDATED: 'vpn:status-updated',

  // Custom Plugins (Extensions)
  PLUGINS_LIST: 'plugins:list',
  PLUGINS_INSTALL_FOLDER: 'plugins:install-folder',
  PLUGINS_INSTALL_ZIP: 'plugins:install-zip',
  PLUGINS_TOGGLE: 'plugins:toggle',
  PLUGINS_REMOVE: 'plugins:remove',
  PLUGINS_UPDATED: 'plugins:updated',

  // Custom Tracker / Ad Filter Lists & Updater
  FILTERS_LIST: 'filters:list',
  FILTERS_ADD_URL: 'filters:add-url',
  FILTERS_UPLOAD_FILE: 'filters:upload-file',
  FILTERS_TOGGLE: 'filters:toggle',
  FILTERS_REMOVE: 'filters:remove',
  FILTERS_UPDATE_ALL: 'filters:update-all',
  FILTERS_UPDATED: 'filters:updated',

  // Per-Site Permission Prompts
  PERMISSION_PROMPT_REQUEST: 'permission:prompt-request',
  PERMISSION_PROMPT_RESPOND: 'permission:prompt-respond',

  // Save Password Prompt
  PASSWORD_SAVE_PROMPT: 'password:save-prompt',
  PASSWORD_SAVE_RESPOND: 'password:save-respond',
  WEBTAB_LOGIN_SUBMITTED: 'webtab:login-submitted',
  WEBTAB_GET_PRIVACY_FLAGS: 'webtab:get-privacy-flags',
  WEBTAB_GET_MATCHING_LOGINS: 'webtab:get-matching-logins',
  WEBTAB_AUTOFILL_LOGIN: 'webtab:autofill-login',

  // Opt-in Release Update Checker
  UPDATER_CHECK: 'updater:check',

  // Downloads
  DOWNLOADS_LIST: 'downloads:list',
  DOWNLOADS_PAUSE: 'downloads:pause',
  DOWNLOADS_RESUME: 'downloads:resume',
  DOWNLOADS_CANCEL: 'downloads:cancel',
  DOWNLOADS_OPEN: 'downloads:open',
  DOWNLOADS_SHOW_IN_FOLDER: 'downloads:show-in-folder',
  DOWNLOADS_CLEAR_COMPLETED: 'downloads:clear-completed',
  DOWNLOADS_UPDATED: 'downloads:updated',

  // Encryption Suite (Vault)
  VAULT_GET_STATUS: 'vault:get-status',
  VAULT_STATUS_UPDATED: 'vault:status-updated',
  VAULT_LIST_DRIVES: 'vault:list-drives',
  VAULT_PICK_KEY_DIRECTORY: 'vault:pick-key-directory',
  VAULT_SETUP: 'vault:setup',
  VAULT_DISMISS_SETUP: 'vault:dismiss-setup',
  VAULT_UNLOCK: 'vault:unlock',
  VAULT_LOCK: 'vault:lock',
  VAULT_CHANGE_PASSCODE: 'vault:change-passcode',
  VAULT_UPDATE_CONFIG: 'vault:update-config',
  VAULT_PROVISION_USB_KEY: 'vault:provision-usb-key',
  VAULT_REVOKE_USB_KEY: 'vault:revoke-usb-key',
  VAULT_LIST_FIDO_DEVICES: 'vault:list-fido-devices',
  VAULT_PROVISION_FIDO_KEY: 'vault:provision-fido-key',
  VAULT_REVOKE_FIDO_KEY: 'vault:revoke-fido-key',
  VAULT_DISABLE: 'vault:disable',
  VAULT_NOTES_LIST: 'vault:notes-list',
  VAULT_NOTES_SAVE: 'vault:notes-save',
  VAULT_NOTES_DELETE: 'vault:notes-delete',
  VAULT_PASSWORDS_LIST: 'vault:passwords-list',
  VAULT_PASSWORDS_SAVE: 'vault:passwords-save',
  VAULT_PASSWORDS_DELETE: 'vault:passwords-delete',
  VAULT_PASSWORDS_AUTOFILL: 'vault:passwords-autofill',
  VAULT_PASSWORDS_FOR_HOST: 'vault:passwords-for-host',
  VAULT_VERIFY_ACCESS: 'vault:verify-access',
  VAULT_ENCRYPT_FILE: 'vault:encrypt-file',
  VAULT_DECRYPT_FILE: 'vault:decrypt-file',
  VAULT_REPORT_ACTIVITY: 'vault:report-activity',

  // Dead Man's Switch
  DEADMAN_GET_STATUS: 'deadman:get-status',
  DEADMAN_CONFIGURE: 'deadman:configure',
  DEADMAN_CHECK_IN: 'deadman:check-in',
  DEADMAN_DISABLE: 'deadman:disable',
  DEADMAN_UPDATED: 'deadman:updated',
} as const;

export type Unsubscribe = () => void;

export interface BrowserAPI {
  window: {
    getMeta: () => Promise<WindowMeta>;
    minimize: () => Promise<void>;
    toggleMaximize: () => Promise<void>;
    close: () => Promise<void>;
    openNewWindow: () => Promise<void>;
    openPrivateWindow: () => Promise<void>;
    showTabContextMenu: (tabId: string) => Promise<void>;
    onMetaChanged: (cb: (meta: WindowMeta) => void) => Unsubscribe;
  };
  viewport: {
    setBounds: (bounds: ViewportBounds) => Promise<void>;
    setVisible: (visible: boolean) => Promise<void>;
  };
  tabs: {
    getSnapshot: () => Promise<TabsSnapshot>;
    create: (options?: { url?: string; active?: boolean }) => Promise<ActionResult<string>>;
    close: (tabId: string) => Promise<void>;
    select: (tabId: string) => Promise<void>;
    duplicate: (tabId: string) => Promise<ActionResult<string>>;
    togglePin: (tabId: string) => Promise<void>;
    toggleMute: (tabId: string) => Promise<void>;
    reorder: (fromIndex: number, toIndex: number) => Promise<void>;
    reopenClosed: () => Promise<void>;
    navigate: (input: string, tabId?: string) => Promise<ActionResult>;
    goBack: (tabId?: string) => Promise<void>;
    goForward: (tabId?: string) => Promise<void>;
    reloadOrStop: (tabId?: string) => Promise<void>;
    goHome: (tabId?: string) => Promise<void>;
    setZoom: (factor: number, tabId?: string) => Promise<void>;
    zoomDelta: (delta: number, tabId?: string) => Promise<void>;
    resetZoom: (tabId?: string) => Promise<void>;
    toggleDevTools: (tabId?: string) => Promise<void>;
    findInPage: (
      text: string,
      options?: { forward?: boolean; newSession?: boolean; matchCase?: boolean }
    ) => Promise<void>;
    stopFindInPage: () => Promise<void>;
    onUpdated: (cb: (snapshot: TabsSnapshot) => void) => Unsubscribe;
    onFindResult: (cb: (result: FindInPageResult) => void) => Unsubscribe;
  };
  shortcuts: {
    onCommand: (cb: (cmd: ShortcutCommand) => void) => Unsubscribe;
  };
  history: {
    list: (limit?: number) => Promise<HistoryEntry[]>;
    search: (query: string, limit?: number) => Promise<HistoryEntry[]>;
    deleteEntries: (ids: string[]) => Promise<void>;
    clearAll: () => Promise<void>;
    onUpdated: (cb: (entries: HistoryEntry[]) => void) => Unsubscribe;
  };
  bookmarks: {
    getAll: () => Promise<BookmarksState>;
    add: (input: {
      title: string;
      url: string;
      folderId?: string;
      favicon?: string | null;
    }) => Promise<ActionResult<BookmarkItem>>;
    update: (input: {
      id: string;
      title?: string;
      url?: string;
      folderId?: string;
    }) => Promise<ActionResult<BookmarkItem>>;
    remove: (id: string) => Promise<void>;
    removeByUrl: (url: string) => Promise<void>;
    createFolder: (name: string, parentId?: string | null) => Promise<ActionResult<BookmarkFolder>>;
    renameFolder: (id: string, name: string) => Promise<ActionResult<BookmarkFolder>>;
    deleteFolder: (id: string) => Promise<void>;
    saveQuickLinks: (links: QuickLink[]) => Promise<void>;
    importHtml: () => Promise<ActionResult<{ imported: number; skipped: number }>>;
    exportHtml: () => Promise<ActionResult<{ count: number; path: string }>>;
    onUpdated: (cb: (state: BookmarksState) => void) => Unsubscribe;
  };
  settings: {
    get: () => Promise<BrowserSettings>;
    update: (patch: Partial<BrowserSettings>) => Promise<BrowserSettings>;
    onUpdated: (cb: (settings: BrowserSettings) => void) => Unsubscribe;
  };
  privacy: {
    toggleSiteAllowlist: (hostname: string) => Promise<BrowserSettings>;
    clearBrowsingData: (options: ClearBrowsingDataOptions) => Promise<ActionResult>;
    scorchedEarth: (input: { confirmed: boolean; relaunch?: boolean }) => Promise<ActionResult>;
  };
  downloads: {
    list: () => Promise<DownloadItemInfo[]>;
    pause: (id: string) => Promise<void>;
    resume: (id: string) => Promise<void>;
    cancel: (id: string) => Promise<void>;
    openFile: (id: string) => Promise<void>;
    showInFolder: (id: string) => Promise<void>;
    clearCompleted: () => Promise<void>;
    onUpdated: (cb: (items: DownloadItemInfo[]) => void) => Unsubscribe;
  };
  vault: {
    getStatus: () => Promise<VaultStatus>;
    onStatusUpdated: (cb: (status: VaultStatus) => void) => Unsubscribe;
    listDrives: () => Promise<UsbDriveInfo[]>;
    pickKeyDirectory: () => Promise<ActionResult<UsbDriveInfo>>;
    setup: (input: VaultSetupInput) => Promise<ActionResult<VaultSetupResult>>;
    dismissSetup: () => Promise<VaultStatus>;
    unlock: (input: VaultUnlockInput) => Promise<ActionResult<VaultStatus>>;
    lock: () => Promise<VaultStatus>;
    changePasscode: (input: {
      currentPasscode?: string;
      newPasscode: string;
    }) => Promise<ActionResult<VaultStatus>>;
    updateConfig: (input: {
      unlockMode?: VaultUnlockMode;
      autoLockMinutes?: number;
      lockOnUsbRemove?: boolean;
      passcodeFor2fa?: string;
    }) => Promise<ActionResult<VaultStatus>>;
    provisionUsbKey: (input: {
      drivePath: string;
      label: string;
      passcodeFor2fa?: string;
    }) => Promise<ActionResult<VaultStatus>>;
    revokeUsbKey: (keyId: string) => Promise<ActionResult<VaultStatus>>;
    listFidoDevices: () => Promise<FidoDeviceInfo[]>;
    provisionFidoKey: (input: {
      label: string;
      deviceName?: string;
      vendorId?: string;
      productId?: string;
      passcodeFor2fa?: string;
    }) => Promise<ActionResult<VaultStatus>>;
    revokeFidoKey: (keyId: string) => Promise<ActionResult<VaultStatus>>;
    disable: (input: { passcode?: string; recoveryKey?: string }) => Promise<ActionResult<VaultStatus>>;
    listNotes: () => Promise<VaultNote[]>;
    saveNote: (input: { id?: string; title: string; body: string }) => Promise<ActionResult<VaultNote>>;
    deleteNote: (id: string) => Promise<void>;
    listPasswords: () => Promise<VaultCredential[]>;
    savePassword: (input: {
      id?: string;
      site: string;
      url?: string;
      username: string;
      password: string;
      notes?: string;
    }) => Promise<ActionResult<VaultCredential>>;
    deletePassword: (id: string) => Promise<void>;
    autofillPassword: (id: string) => Promise<ActionResult<void>>;
    listPasswordsForHost: (
      hostname: string
    ) => Promise<Array<{ id: string; site: string; url: string; username: string }>>;
    verifyAccess: (input: VaultUnlockInput) => Promise<ActionResult<boolean>>;
    respondSavePassword: (id: string, save: boolean) => Promise<ActionResult<void>>;
    onSavePasswordPrompt: (cb: (req: SavePasswordPromptRequest) => void) => Unsubscribe;
    encryptFile: (options?: { customPassphrase?: string }) => Promise<ActionResult<VaultFileCryptoResult>>;
    decryptFile: (options?: { customPassphrase?: string }) => Promise<ActionResult<VaultFileCryptoResult>>;
    reportActivity: () => Promise<void>;
  };
  deadMan: {
    getStatus: () => Promise<DeadManSwitchStatus>;
    configure: (input: DeadManSwitchConfigInput) => Promise<ActionResult<DeadManSwitchStatus>>;
    checkIn: () => Promise<ActionResult<DeadManSwitchStatus>>;
    disable: () => Promise<ActionResult<DeadManSwitchStatus>>;
    onStatusUpdated: (cb: (status: DeadManSwitchStatus) => void) => Unsubscribe;
  };
  vpn: {
    getStatus: () => Promise<VpnStatus>;
    connect: (exitCountry?: VpnExitCountry) => Promise<ActionResult<VpnStatus>>;
    disconnect: () => Promise<ActionResult<VpnStatus>>;
    newIdentity: () => Promise<ActionResult<VpnStatus>>;
    setExitCountry: (country: VpnExitCountry) => Promise<ActionResult<VpnStatus>>;
    setKillSwitch: (enabled: boolean) => Promise<ActionResult<VpnStatus>>;
    setMode: (mode: VpnMode) => Promise<ActionResult<VpnStatus>>;
    setCustomProxy: (config: CustomProxyConfig) => Promise<ActionResult<VpnStatus>>;
    onStatusUpdated: (cb: (status: VpnStatus) => void) => Unsubscribe;
  };
  plugins: {
    list: () => Promise<InstalledPlugin[]>;
    installFolder: () => Promise<ActionResult<InstalledPlugin>>;
    installZip: () => Promise<ActionResult<InstalledPlugin>>;
    toggle: (id: string, enabled: boolean) => Promise<ActionResult<InstalledPlugin[]>>;
    remove: (id: string) => Promise<ActionResult<InstalledPlugin[]>>;
    onUpdated: (cb: (plugins: InstalledPlugin[]) => void) => Unsubscribe;
  };
  filters: {
    list: () => Promise<CustomFilterList[]>;
    addUrl: (input: { name: string; url: string }) => Promise<ActionResult<CustomFilterList>>;
    uploadFile: () => Promise<ActionResult<CustomFilterList>>;
    toggle: (id: string, enabled: boolean) => Promise<ActionResult<CustomFilterList[]>>;
    remove: (id: string) => Promise<ActionResult<CustomFilterList[]>>;
    updateAll: () => Promise<ActionResult<FilterListUpdateSummary>>;
    onUpdated: (cb: (lists: CustomFilterList[]) => void) => Unsubscribe;
  };
  permissions: {
    respond: (id: string, decision: PermissionPromptDecision) => Promise<void>;
    onPromptRequest: (cb: (req: PermissionPromptRequest) => void) => Unsubscribe;
  };
  updater: {
    check: (repo: string) => Promise<ActionResult<UpdateCheckResult>>;
  };
}

declare global {
  interface Window {
    browserAPI: BrowserAPI;
  }
}
