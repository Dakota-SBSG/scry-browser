import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { IPC_CHANNELS, type BrowserAPI, type Unsubscribe } from '@shared/ipc';
import type {
  BookmarksState,
  BrowserSettings,
  DeadManSwitchStatus,
  DownloadItemInfo,
  FindInPageResult,
  HistoryEntry,
  ShortcutCommand,
  TabsSnapshot,
  VaultStatus,
  WindowMeta,
} from '@shared/types';

function subscribe<T>(channel: string, callback: (payload: T) => void): Unsubscribe {
  const listener = (_event: IpcRendererEvent, payload: T) => {
    callback(payload);
  };
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
}

const browserAPI: BrowserAPI = {
  window: {
    getMeta: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_GET_META),
    minimize: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_MINIMIZE),
    toggleMaximize: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_MAXIMIZE_TOGGLE),
    close: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_CLOSE),
    openNewWindow: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_NEW),
    openPrivateWindow: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_NEW_PRIVATE),
    showTabContextMenu: (tabId) =>
      ipcRenderer.invoke(IPC_CHANNELS.WINDOW_SHOW_TAB_CONTEXT_MENU, tabId),
    onMetaChanged: (cb) => subscribe<WindowMeta>(IPC_CHANNELS.WINDOW_META_CHANGED, cb),
  },
  viewport: {
    setBounds: (bounds) => ipcRenderer.invoke(IPC_CHANNELS.VIEWPORT_SET_BOUNDS, bounds),
    setVisible: (visible) => ipcRenderer.invoke(IPC_CHANNELS.VIEWPORT_SET_VISIBLE, visible),
  },
  tabs: {
    getSnapshot: () => ipcRenderer.invoke(IPC_CHANNELS.TABS_GET_SNAPSHOT),
    create: (options) => ipcRenderer.invoke(IPC_CHANNELS.TABS_CREATE, options),
    close: (tabId) => ipcRenderer.invoke(IPC_CHANNELS.TABS_CLOSE, tabId),
    select: (tabId) => ipcRenderer.invoke(IPC_CHANNELS.TABS_SELECT, tabId),
    duplicate: (tabId) => ipcRenderer.invoke(IPC_CHANNELS.TABS_DUPLICATE, tabId),
    togglePin: (tabId) => ipcRenderer.invoke(IPC_CHANNELS.TABS_TOGGLE_PIN, tabId),
    toggleMute: (tabId) => ipcRenderer.invoke(IPC_CHANNELS.TABS_TOGGLE_MUTE, tabId),
    reorder: (fromIndex, toIndex) =>
      ipcRenderer.invoke(IPC_CHANNELS.TABS_REORDER, fromIndex, toIndex),
    reopenClosed: () => ipcRenderer.invoke(IPC_CHANNELS.TABS_REOPEN_CLOSED),
    navigate: (input, tabId) => ipcRenderer.invoke(IPC_CHANNELS.TABS_NAVIGATE, input, tabId),
    goBack: (tabId) => ipcRenderer.invoke(IPC_CHANNELS.TABS_GO_BACK, tabId),
    goForward: (tabId) => ipcRenderer.invoke(IPC_CHANNELS.TABS_GO_FORWARD, tabId),
    reloadOrStop: (tabId) => ipcRenderer.invoke(IPC_CHANNELS.TABS_RELOAD_OR_STOP, tabId),
    goHome: (tabId) => ipcRenderer.invoke(IPC_CHANNELS.TABS_GO_HOME, tabId),
    setZoom: (factor, tabId) => ipcRenderer.invoke(IPC_CHANNELS.TABS_SET_ZOOM, factor, tabId),
    zoomDelta: (delta, tabId) => ipcRenderer.invoke(IPC_CHANNELS.TABS_ZOOM_DELTA, delta, tabId),
    resetZoom: (tabId) => ipcRenderer.invoke(IPC_CHANNELS.TABS_RESET_ZOOM, tabId),
    toggleDevTools: (tabId) => ipcRenderer.invoke(IPC_CHANNELS.TABS_TOGGLE_DEVTOOLS, tabId),
    findInPage: (text, options) =>
      ipcRenderer.invoke(IPC_CHANNELS.TABS_FIND_IN_PAGE, text, options),
    stopFindInPage: () => ipcRenderer.invoke(IPC_CHANNELS.TABS_STOP_FIND),
    onUpdated: (cb) => subscribe<TabsSnapshot>(IPC_CHANNELS.TABS_UPDATED, cb),
    onFindResult: (cb) => subscribe<FindInPageResult>(IPC_CHANNELS.TABS_FIND_RESULT, cb),
  },
  shortcuts: {
    onCommand: (cb) => subscribe<ShortcutCommand>(IPC_CHANNELS.SHORTCUT_COMMAND, cb),
  },
  history: {
    list: (limit) => ipcRenderer.invoke(IPC_CHANNELS.HISTORY_LIST, limit),
    search: (query, limit) => ipcRenderer.invoke(IPC_CHANNELS.HISTORY_SEARCH, query, limit),
    deleteEntries: (ids) => ipcRenderer.invoke(IPC_CHANNELS.HISTORY_DELETE, ids),
    clearAll: () => ipcRenderer.invoke(IPC_CHANNELS.HISTORY_CLEAR),
    onUpdated: (cb) => subscribe<HistoryEntry[]>(IPC_CHANNELS.HISTORY_UPDATED, cb),
  },
  bookmarks: {
    getAll: () => ipcRenderer.invoke(IPC_CHANNELS.BOOKMARKS_GET),
    add: (input) => ipcRenderer.invoke(IPC_CHANNELS.BOOKMARKS_ADD, input),
    update: (input) => ipcRenderer.invoke(IPC_CHANNELS.BOOKMARKS_UPDATE, input),
    remove: (id) => ipcRenderer.invoke(IPC_CHANNELS.BOOKMARKS_REMOVE, id),
    removeByUrl: (url) => ipcRenderer.invoke(IPC_CHANNELS.BOOKMARKS_REMOVE_BY_URL, url),
    createFolder: (name, parentId) =>
      ipcRenderer.invoke(IPC_CHANNELS.BOOKMARKS_CREATE_FOLDER, name, parentId),
    renameFolder: (id, name) => ipcRenderer.invoke(IPC_CHANNELS.BOOKMARKS_RENAME_FOLDER, id, name),
    deleteFolder: (id) => ipcRenderer.invoke(IPC_CHANNELS.BOOKMARKS_DELETE_FOLDER, id),
    saveQuickLinks: (links) => ipcRenderer.invoke(IPC_CHANNELS.BOOKMARKS_SAVE_QUICK_LINKS, links),
    importHtml: () => ipcRenderer.invoke(IPC_CHANNELS.BOOKMARKS_IMPORT_HTML),
    exportHtml: () => ipcRenderer.invoke(IPC_CHANNELS.BOOKMARKS_EXPORT_HTML),
    onUpdated: (cb) => subscribe<BookmarksState>(IPC_CHANNELS.BOOKMARKS_UPDATED, cb),
  },
  settings: {
    get: () => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_GET),
    update: (patch) => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_UPDATE, patch),
    onUpdated: (cb) => subscribe<BrowserSettings>(IPC_CHANNELS.SETTINGS_UPDATED, cb),
  },
  privacy: {
    toggleSiteAllowlist: (hostname) =>
      ipcRenderer.invoke(IPC_CHANNELS.PRIVACY_TOGGLE_SITE_ALLOWLIST, hostname),
    clearBrowsingData: (options) => ipcRenderer.invoke(IPC_CHANNELS.PRIVACY_CLEAR_DATA, options),
    scorchedEarth: (input) => ipcRenderer.invoke(IPC_CHANNELS.PRIVACY_SCORCHED_EARTH, input),
  },
  downloads: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.DOWNLOADS_LIST),
    pause: (id) => ipcRenderer.invoke(IPC_CHANNELS.DOWNLOADS_PAUSE, id),
    resume: (id) => ipcRenderer.invoke(IPC_CHANNELS.DOWNLOADS_RESUME, id),
    cancel: (id) => ipcRenderer.invoke(IPC_CHANNELS.DOWNLOADS_CANCEL, id),
    openFile: (id) => ipcRenderer.invoke(IPC_CHANNELS.DOWNLOADS_OPEN, id),
    showInFolder: (id) => ipcRenderer.invoke(IPC_CHANNELS.DOWNLOADS_SHOW_IN_FOLDER, id),
    clearCompleted: () => ipcRenderer.invoke(IPC_CHANNELS.DOWNLOADS_CLEAR_COMPLETED),
    onUpdated: (cb) => subscribe<DownloadItemInfo[]>(IPC_CHANNELS.DOWNLOADS_UPDATED, cb),
  },
  vault: {
    getStatus: () => ipcRenderer.invoke(IPC_CHANNELS.VAULT_GET_STATUS),
    onStatusUpdated: (cb) => subscribe<VaultStatus>(IPC_CHANNELS.VAULT_STATUS_UPDATED, cb),
    listDrives: () => ipcRenderer.invoke(IPC_CHANNELS.VAULT_LIST_DRIVES),
    pickKeyDirectory: () => ipcRenderer.invoke(IPC_CHANNELS.VAULT_PICK_KEY_DIRECTORY),
    setup: (input) => ipcRenderer.invoke(IPC_CHANNELS.VAULT_SETUP, input),
    dismissSetup: () => ipcRenderer.invoke(IPC_CHANNELS.VAULT_DISMISS_SETUP),
    unlock: (input) => ipcRenderer.invoke(IPC_CHANNELS.VAULT_UNLOCK, input),
    lock: () => ipcRenderer.invoke(IPC_CHANNELS.VAULT_LOCK),
    changePasscode: (input) => ipcRenderer.invoke(IPC_CHANNELS.VAULT_CHANGE_PASSCODE, input),
    updateConfig: (input) => ipcRenderer.invoke(IPC_CHANNELS.VAULT_UPDATE_CONFIG, input),
    provisionUsbKey: (input) => ipcRenderer.invoke(IPC_CHANNELS.VAULT_PROVISION_USB_KEY, input),
    revokeUsbKey: (keyId) => ipcRenderer.invoke(IPC_CHANNELS.VAULT_REVOKE_USB_KEY, keyId),
    listFidoDevices: () => ipcRenderer.invoke(IPC_CHANNELS.VAULT_LIST_FIDO_DEVICES),
    provisionFidoKey: (input) => ipcRenderer.invoke(IPC_CHANNELS.VAULT_PROVISION_FIDO_KEY, input),
    revokeFidoKey: (keyId) => ipcRenderer.invoke(IPC_CHANNELS.VAULT_REVOKE_FIDO_KEY, keyId),
    disable: (input) => ipcRenderer.invoke(IPC_CHANNELS.VAULT_DISABLE, input),
    listNotes: () => ipcRenderer.invoke(IPC_CHANNELS.VAULT_NOTES_LIST),
    saveNote: (input) => ipcRenderer.invoke(IPC_CHANNELS.VAULT_NOTES_SAVE, input),
    deleteNote: (id) => ipcRenderer.invoke(IPC_CHANNELS.VAULT_NOTES_DELETE, id),
    listPasswords: () => ipcRenderer.invoke(IPC_CHANNELS.VAULT_PASSWORDS_LIST),
    savePassword: (input) => ipcRenderer.invoke(IPC_CHANNELS.VAULT_PASSWORDS_SAVE, input),
    deletePassword: (id) => ipcRenderer.invoke(IPC_CHANNELS.VAULT_PASSWORDS_DELETE, id),
    autofillPassword: (id) => ipcRenderer.invoke(IPC_CHANNELS.VAULT_PASSWORDS_AUTOFILL, id),
    listPasswordsForHost: (hostname) =>
      ipcRenderer.invoke(IPC_CHANNELS.VAULT_PASSWORDS_FOR_HOST, hostname),
    verifyAccess: (input) => ipcRenderer.invoke(IPC_CHANNELS.VAULT_VERIFY_ACCESS, input),
    respondSavePassword: (id, save) =>
      ipcRenderer.invoke(IPC_CHANNELS.PASSWORD_SAVE_RESPOND, id, save),
    onSavePasswordPrompt: (cb) => subscribe(IPC_CHANNELS.PASSWORD_SAVE_PROMPT, cb),
    encryptFile: (options) => ipcRenderer.invoke(IPC_CHANNELS.VAULT_ENCRYPT_FILE, options),
    decryptFile: (options) => ipcRenderer.invoke(IPC_CHANNELS.VAULT_DECRYPT_FILE, options),
    reportActivity: () => ipcRenderer.invoke(IPC_CHANNELS.VAULT_REPORT_ACTIVITY),
  },
  deadMan: {
    getStatus: () => ipcRenderer.invoke(IPC_CHANNELS.DEADMAN_GET_STATUS),
    configure: (input) => ipcRenderer.invoke(IPC_CHANNELS.DEADMAN_CONFIGURE, input),
    checkIn: () => ipcRenderer.invoke(IPC_CHANNELS.DEADMAN_CHECK_IN),
    disable: () => ipcRenderer.invoke(IPC_CHANNELS.DEADMAN_DISABLE),
    onStatusUpdated: (cb) => subscribe<DeadManSwitchStatus>(IPC_CHANNELS.DEADMAN_UPDATED, cb),
  },
  vpn: {
    getStatus: () => ipcRenderer.invoke(IPC_CHANNELS.VPN_GET_STATUS),
    connect: (exitCountry) => ipcRenderer.invoke(IPC_CHANNELS.VPN_CONNECT, exitCountry),
    disconnect: () => ipcRenderer.invoke(IPC_CHANNELS.VPN_DISCONNECT),
    newIdentity: () => ipcRenderer.invoke(IPC_CHANNELS.VPN_NEW_IDENTITY),
    setExitCountry: (country) => ipcRenderer.invoke(IPC_CHANNELS.VPN_SET_EXIT_COUNTRY, country),
    setKillSwitch: (enabled) => ipcRenderer.invoke(IPC_CHANNELS.VPN_SET_KILL_SWITCH, enabled),
    setMode: (mode) => ipcRenderer.invoke(IPC_CHANNELS.VPN_SET_MODE, mode),
    setCustomProxy: (config) => ipcRenderer.invoke(IPC_CHANNELS.VPN_SET_CUSTOM_PROXY, config),
    onStatusUpdated: (cb) => subscribe(IPC_CHANNELS.VPN_STATUS_UPDATED, cb),
  },
  plugins: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.PLUGINS_LIST),
    installFolder: () => ipcRenderer.invoke(IPC_CHANNELS.PLUGINS_INSTALL_FOLDER),
    installZip: () => ipcRenderer.invoke(IPC_CHANNELS.PLUGINS_INSTALL_ZIP),
    toggle: (id, enabled) => ipcRenderer.invoke(IPC_CHANNELS.PLUGINS_TOGGLE, id, enabled),
    remove: (id) => ipcRenderer.invoke(IPC_CHANNELS.PLUGINS_REMOVE, id),
    onUpdated: (cb) => subscribe(IPC_CHANNELS.PLUGINS_UPDATED, cb),
  },
  filters: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.FILTERS_LIST),
    addUrl: (input) => ipcRenderer.invoke(IPC_CHANNELS.FILTERS_ADD_URL, input),
    uploadFile: () => ipcRenderer.invoke(IPC_CHANNELS.FILTERS_UPLOAD_FILE),
    toggle: (id, enabled) => ipcRenderer.invoke(IPC_CHANNELS.FILTERS_TOGGLE, id, enabled),
    remove: (id) => ipcRenderer.invoke(IPC_CHANNELS.FILTERS_REMOVE, id),
    updateAll: () => ipcRenderer.invoke(IPC_CHANNELS.FILTERS_UPDATE_ALL),
    onUpdated: (cb) => subscribe(IPC_CHANNELS.FILTERS_UPDATED, cb),
  },
  permissions: {
    respond: (id, decision) =>
      ipcRenderer.invoke(IPC_CHANNELS.PERMISSION_PROMPT_RESPOND, id, decision),
    onPromptRequest: (cb) => subscribe(IPC_CHANNELS.PERMISSION_PROMPT_REQUEST, cb),
  },
  updater: {
    check: (repo) => ipcRenderer.invoke(IPC_CHANNELS.UPDATER_CHECK, repo),
  },
};

contextBridge.exposeInMainWorld('browserAPI', browserAPI);
