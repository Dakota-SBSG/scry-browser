import { app, ipcMain, net as electronNet } from 'electron';
import { IPC_CHANNELS } from '@shared/ipc';
import { ZOOM_MAX, ZOOM_MIN } from '@shared/constants';
import { executeScorchedEarth } from '../security/scorchedEarth';
import type { WindowManager } from '../window/windowManager';
import {
  asBoolean,
  asBoundedNumber,
  asClearBrowsingDataOptions,
  asDeadManSwitchConfig,
  asHostname,
  asInteger,
  asNonEmptyString,
  asOptionalString,
  asQuickLinks,
  asString,
  asStringArray,
  asVaultUnlockMode,
  asViewportBounds,
} from './validators';

export function registerIpcHandlers(windowManager: WindowManager): void {
  // ---- Window Controls ----
  ipcMain.handle(IPC_CHANNELS.WINDOW_GET_META, (event) => {
    const ctrl = windowManager.getControllerBySender(event.sender);
    if (!ctrl) throw new Error('Unknown window');
    return ctrl.getMeta();
  });

  ipcMain.handle(IPC_CHANNELS.WINDOW_MINIMIZE, (event) => {
    const ctrl = windowManager.getControllerBySender(event.sender);
    ctrl?.win.minimize();
  });

  ipcMain.handle(IPC_CHANNELS.WINDOW_MAXIMIZE_TOGGLE, (event) => {
    const ctrl = windowManager.getControllerBySender(event.sender);
    if (!ctrl) return;
    if (ctrl.win.isMaximized()) {
      ctrl.win.unmaximize();
    } else {
      ctrl.win.maximize();
    }
  });

  ipcMain.handle(IPC_CHANNELS.WINDOW_CLOSE, (event) => {
    const ctrl = windowManager.getControllerBySender(event.sender);
    ctrl?.win.close();
  });

  ipcMain.handle(IPC_CHANNELS.WINDOW_NEW, () => {
    windowManager.createWindow({ isPrivate: false });
  });

  ipcMain.handle(IPC_CHANNELS.WINDOW_NEW_PRIVATE, () => {
    windowManager.createWindow({ isPrivate: true });
  });

  ipcMain.handle(IPC_CHANNELS.WINDOW_SHOW_TAB_CONTEXT_MENU, (event, rawTabId: unknown) => {
    const ctrl = windowManager.getControllerBySender(event.sender);
    const tabId = asNonEmptyString(rawTabId, 128);
    if (!ctrl || !tabId) return;
    ctrl.showTabContextMenu(tabId);
  });

  // ---- Viewport Bounds ----
  ipcMain.handle(IPC_CHANNELS.VIEWPORT_SET_BOUNDS, (event, rawBounds: unknown) => {
    const ctrl = windowManager.getControllerBySender(event.sender);
    const bounds = asViewportBounds(rawBounds);
    if (!ctrl || !bounds) return;
    ctrl.tabManager.setViewportBounds(bounds);
  });

  ipcMain.handle(IPC_CHANNELS.VIEWPORT_SET_VISIBLE, (event, rawVisible: unknown) => {
    const ctrl = windowManager.getControllerBySender(event.sender);
    if (!ctrl || typeof rawVisible !== 'boolean') return;
    ctrl.tabManager.setViewportVisible(rawVisible);
  });

  // ---- Tabs ----
  ipcMain.handle(IPC_CHANNELS.TABS_GET_SNAPSHOT, (event) => {
    const ctrl = windowManager.getControllerBySender(event.sender);
    if (!ctrl) return { tabs: [], activeTabId: null, canReopenClosedTab: false };
    return ctrl.tabManager.getSnapshot();
  });

  ipcMain.handle(IPC_CHANNELS.TABS_CREATE, (event, rawOptions: unknown) => {
    const ctrl = windowManager.getControllerBySender(event.sender);
    if (!ctrl) return { ok: false, error: 'Window unavailable.' };
    const opts =
      rawOptions && typeof rawOptions === 'object' ? (rawOptions as Record<string, unknown>) : {};
    return ctrl.tabManager.createTab({
      url: asOptionalString(opts.url, 4096),
      active: asBoolean(opts.active, true),
    });
  });

  ipcMain.handle(IPC_CHANNELS.TABS_CLOSE, (event, rawTabId: unknown) => {
    const ctrl = windowManager.getControllerBySender(event.sender);
    const tabId = asNonEmptyString(rawTabId, 128);
    if (!ctrl || !tabId) return;
    ctrl.tabManager.closeTab(tabId);
  });

  ipcMain.handle(IPC_CHANNELS.TABS_SELECT, (event, rawTabId: unknown) => {
    const ctrl = windowManager.getControllerBySender(event.sender);
    const tabId = asNonEmptyString(rawTabId, 128);
    if (!ctrl || !tabId) return;
    ctrl.tabManager.selectTab(tabId);
  });

  ipcMain.handle(IPC_CHANNELS.TABS_DUPLICATE, (event, rawTabId: unknown) => {
    const ctrl = windowManager.getControllerBySender(event.sender);
    const tabId = asNonEmptyString(rawTabId, 128);
    if (!ctrl || !tabId) return { ok: false, error: 'Invalid tab ID.' };
    return ctrl.tabManager.duplicateTab(tabId);
  });

  ipcMain.handle(IPC_CHANNELS.TABS_TOGGLE_PIN, (event, rawTabId: unknown) => {
    const ctrl = windowManager.getControllerBySender(event.sender);
    const tabId = asNonEmptyString(rawTabId, 128);
    if (!ctrl || !tabId) return;
    ctrl.tabManager.togglePinTab(tabId);
  });

  ipcMain.handle(IPC_CHANNELS.TABS_TOGGLE_MUTE, (event, rawTabId: unknown) => {
    const ctrl = windowManager.getControllerBySender(event.sender);
    const tabId = asNonEmptyString(rawTabId, 128);
    if (!ctrl || !tabId) return;
    ctrl.tabManager.toggleMuteTab(tabId);
  });

  ipcMain.handle(IPC_CHANNELS.TABS_REORDER, (event, rawFrom: unknown, rawTo: unknown) => {
    const ctrl = windowManager.getControllerBySender(event.sender);
    const fromIndex = asInteger(rawFrom, 0, 1000);
    const toIndex = asInteger(rawTo, 0, 1000);
    if (!ctrl || fromIndex === null || toIndex === null) return;
    ctrl.tabManager.reorderTabs(fromIndex, toIndex);
  });

  ipcMain.handle(IPC_CHANNELS.TABS_REOPEN_CLOSED, (event) => {
    const ctrl = windowManager.getControllerBySender(event.sender);
    ctrl?.tabManager.reopenClosedTab();
  });

  ipcMain.handle(IPC_CHANNELS.TABS_NAVIGATE, (event, rawInput: unknown, rawTabId: unknown) => {
    const ctrl = windowManager.getControllerBySender(event.sender);
    const input = asString(rawInput, 4096);
    if (!ctrl || input === null) return { ok: false, error: 'Invalid navigation input.' };
    return ctrl.tabManager.navigate(input, asOptionalString(rawTabId, 128));
  });

  ipcMain.handle(IPC_CHANNELS.TABS_GO_BACK, (event, rawTabId: unknown) => {
    const ctrl = windowManager.getControllerBySender(event.sender);
    ctrl?.tabManager.goBack(asOptionalString(rawTabId, 128));
  });

  ipcMain.handle(IPC_CHANNELS.TABS_GO_FORWARD, (event, rawTabId: unknown) => {
    const ctrl = windowManager.getControllerBySender(event.sender);
    ctrl?.tabManager.goForward(asOptionalString(rawTabId, 128));
  });

  ipcMain.handle(IPC_CHANNELS.TABS_RELOAD_OR_STOP, (event, rawTabId: unknown) => {
    const ctrl = windowManager.getControllerBySender(event.sender);
    ctrl?.tabManager.reloadOrStop(asOptionalString(rawTabId, 128));
  });

  ipcMain.handle(IPC_CHANNELS.TABS_GO_HOME, (event, rawTabId: unknown) => {
    const ctrl = windowManager.getControllerBySender(event.sender);
    ctrl?.tabManager.goHome(asOptionalString(rawTabId, 128));
  });

  ipcMain.handle(IPC_CHANNELS.TABS_SET_ZOOM, (event, rawFactor: unknown, rawTabId: unknown) => {
    const ctrl = windowManager.getControllerBySender(event.sender);
    const factor = asBoundedNumber(rawFactor, ZOOM_MIN, ZOOM_MAX);
    if (!ctrl || factor === null) return;
    ctrl.tabManager.setZoom(factor, asOptionalString(rawTabId, 128));
  });

  ipcMain.handle(IPC_CHANNELS.TABS_ZOOM_DELTA, (event, rawDelta: unknown, rawTabId: unknown) => {
    const ctrl = windowManager.getControllerBySender(event.sender);
    const delta = asBoundedNumber(rawDelta, -1, 1);
    if (!ctrl || delta === null) return;
    ctrl.tabManager.zoomDelta(delta, asOptionalString(rawTabId, 128));
  });

  ipcMain.handle(IPC_CHANNELS.TABS_RESET_ZOOM, (event, rawTabId: unknown) => {
    const ctrl = windowManager.getControllerBySender(event.sender);
    ctrl?.tabManager.resetZoom(asOptionalString(rawTabId, 128));
  });

  ipcMain.handle(IPC_CHANNELS.TABS_TOGGLE_DEVTOOLS, (event, rawTabId: unknown) => {
    const ctrl = windowManager.getControllerBySender(event.sender);
    ctrl?.tabManager.toggleDevTools(asOptionalString(rawTabId, 128));
  });

  ipcMain.handle(
    IPC_CHANNELS.TABS_FIND_IN_PAGE,
    (event, rawText: unknown, rawOptions: unknown) => {
      const ctrl = windowManager.getControllerBySender(event.sender);
      const text = asString(rawText, 512);
      if (!ctrl || text === null) return;
      const opts =
        rawOptions && typeof rawOptions === 'object' ? (rawOptions as Record<string, unknown>) : {};
      ctrl.tabManager.findInPage(text, {
        forward: asBoolean(opts.forward, true),
        newSession: asBoolean(opts.newSession, true),
        matchCase: asBoolean(opts.matchCase, false),
      });
    }
  );

  ipcMain.handle(IPC_CHANNELS.TABS_STOP_FIND, (event) => {
    const ctrl = windowManager.getControllerBySender(event.sender);
    ctrl?.tabManager.stopFindInPage();
  });

  // ---- History ----
  ipcMain.handle(IPC_CHANNELS.HISTORY_LIST, (_event, rawLimit: unknown) => {
    const limit = asInteger(rawLimit, 1, 2000) ?? 300;
    return windowManager.historyStore.list(limit);
  });

  ipcMain.handle(IPC_CHANNELS.HISTORY_SEARCH, (_event, rawQuery: unknown, rawLimit: unknown) => {
    const query = asString(rawQuery, 512) ?? '';
    const limit = asInteger(rawLimit, 1, 500) ?? 100;
    return windowManager.historyStore.search(query, limit);
  });

  ipcMain.handle(IPC_CHANNELS.HISTORY_DELETE, (_event, rawIds: unknown) => {
    const ids = asStringArray(rawIds, 1000, 128);
    if (!ids) return;
    windowManager.historyStore.deleteEntries(ids);
  });

  ipcMain.handle(IPC_CHANNELS.HISTORY_CLEAR, () => {
    windowManager.historyStore.clearAll();
  });

  // ---- Bookmarks ----
  ipcMain.handle(IPC_CHANNELS.BOOKMARKS_GET, () => {
    return windowManager.bookmarkStore.getAll();
  });

  ipcMain.handle(IPC_CHANNELS.BOOKMARKS_ADD, (_event, rawInput: unknown) => {
    if (!rawInput || typeof rawInput !== 'object') {
      return { ok: false, error: 'Invalid bookmark payload.' };
    }
    const record = rawInput as Record<string, unknown>;
    const title = asNonEmptyString(record.title, 256);
    const url = asNonEmptyString(record.url, 4096);
    if (!title || !url) {
      return { ok: false, error: 'Title and URL are required.' };
    }
    return windowManager.bookmarkStore.add({
      title,
      url,
      folderId: asOptionalString(record.folderId, 128),
      favicon: asOptionalString(record.favicon, 4096) ?? null,
    });
  });

  ipcMain.handle(IPC_CHANNELS.BOOKMARKS_UPDATE, (_event, rawInput: unknown) => {
    if (!rawInput || typeof rawInput !== 'object') {
      return { ok: false, error: 'Invalid bookmark payload.' };
    }
    const record = rawInput as Record<string, unknown>;
    const id = asNonEmptyString(record.id, 128);
    if (!id) return { ok: false, error: 'Bookmark ID is required.' };
    return windowManager.bookmarkStore.update({
      id,
      title: asOptionalString(record.title, 256),
      url: asOptionalString(record.url, 4096),
      folderId: asOptionalString(record.folderId, 128),
    });
  });

  ipcMain.handle(IPC_CHANNELS.BOOKMARKS_REMOVE, (_event, rawId: unknown) => {
    const id = asNonEmptyString(rawId, 128);
    if (!id) return;
    windowManager.bookmarkStore.remove(id);
  });

  ipcMain.handle(IPC_CHANNELS.BOOKMARKS_REMOVE_BY_URL, (_event, rawUrl: unknown) => {
    const url = asNonEmptyString(rawUrl, 4096);
    if (!url) return;
    windowManager.bookmarkStore.removeByUrl(url);
  });

  ipcMain.handle(
    IPC_CHANNELS.BOOKMARKS_CREATE_FOLDER,
    (_event, rawName: unknown, rawParentId: unknown) => {
      const name = asNonEmptyString(rawName, 128);
      if (!name) return { ok: false, error: 'Folder name is required.' };
      return windowManager.bookmarkStore.createFolder(
        name,
        asOptionalString(rawParentId, 128) ?? null
      );
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.BOOKMARKS_RENAME_FOLDER,
    (_event, rawId: unknown, rawName: unknown) => {
      const id = asNonEmptyString(rawId, 128);
      const name = asNonEmptyString(rawName, 128);
      if (!id || !name) return { ok: false, error: 'Folder ID and name are required.' };
      return windowManager.bookmarkStore.renameFolder(id, name);
    }
  );

  ipcMain.handle(IPC_CHANNELS.BOOKMARKS_DELETE_FOLDER, (_event, rawId: unknown) => {
    const id = asNonEmptyString(rawId, 128);
    if (!id) return;
    windowManager.bookmarkStore.deleteFolder(id);
  });

  ipcMain.handle(IPC_CHANNELS.BOOKMARKS_SAVE_QUICK_LINKS, (_event, rawLinks: unknown) => {
    const links = asQuickLinks(rawLinks);
    if (!links) return;
    windowManager.bookmarkStore.saveQuickLinks(links);
  });

  ipcMain.handle(IPC_CHANNELS.BOOKMARKS_IMPORT_HTML, (event) => {
    const ctrl = windowManager.getControllerBySender(event.sender);
    return windowManager.bookmarkStore.importFromHtmlDialog(ctrl?.win ?? null);
  });

  ipcMain.handle(IPC_CHANNELS.BOOKMARKS_EXPORT_HTML, (event) => {
    const ctrl = windowManager.getControllerBySender(event.sender);
    return windowManager.bookmarkStore.exportToHtmlDialog(ctrl?.win ?? null);
  });

  // ---- Settings & Privacy ----
  ipcMain.handle(IPC_CHANNELS.SETTINGS_GET, () => {
    return windowManager.settingsStore.getAll();
  });

  ipcMain.handle(IPC_CHANNELS.SETTINGS_UPDATE, (_event, rawPatch: unknown) => {
    return windowManager.settingsStore.update(rawPatch);
  });

  ipcMain.handle(IPC_CHANNELS.PRIVACY_TOGGLE_SITE_ALLOWLIST, (_event, rawHost: unknown) => {
    const host = asHostname(rawHost);
    if (!host) return windowManager.settingsStore.getAll();
    return windowManager.settingsStore.toggleSiteAllowlist(host);
  });

  ipcMain.handle(IPC_CHANNELS.PRIVACY_CLEAR_DATA, async (_event, rawOptions: unknown) => {
    const options = asClearBrowsingDataOptions(rawOptions);
    if (!options) return { ok: false, error: 'Invalid clear data options.' };
    try {
      await windowManager.clearBrowsingData(options);
      return { ok: true };
    } catch {
      return { ok: false, error: 'Failed to clear selected browsing data.' };
    }
  });

  ipcMain.handle(IPC_CHANNELS.PRIVACY_SCORCHED_EARTH, async (_event, rawInput: unknown) => {
    if (!rawInput || typeof rawInput !== 'object') {
      return { ok: false, error: 'Explicit confirmation is required for Scorched Earth.' };
    }
    const r = rawInput as Record<string, unknown>;
    if (r.confirmed !== true) {
      return { ok: false, error: 'Scorched Earth was not confirmed.' };
    }
    const relaunch = typeof r.relaunch === 'boolean' ? r.relaunch : true;
    return executeScorchedEarth({
      vaultManager: windowManager.vaultManager,
      closeAllWindows: () => windowManager.closeAllWindows(),
      relaunch,
    });
  });

  // ---- Downloads ----
  ipcMain.handle(IPC_CHANNELS.DOWNLOADS_LIST, () => {
    return windowManager.downloadManager.list();
  });

  ipcMain.handle(IPC_CHANNELS.DOWNLOADS_PAUSE, (_event, rawId: unknown) => {
    const id = asNonEmptyString(rawId, 128);
    if (id) windowManager.downloadManager.pause(id);
  });

  ipcMain.handle(IPC_CHANNELS.DOWNLOADS_RESUME, (_event, rawId: unknown) => {
    const id = asNonEmptyString(rawId, 128);
    if (id) windowManager.downloadManager.resume(id);
  });

  ipcMain.handle(IPC_CHANNELS.DOWNLOADS_CANCEL, (_event, rawId: unknown) => {
    const id = asNonEmptyString(rawId, 128);
    if (id) windowManager.downloadManager.cancel(id);
  });

  ipcMain.handle(IPC_CHANNELS.DOWNLOADS_OPEN, async (_event, rawId: unknown) => {
    const id = asNonEmptyString(rawId, 128);
    if (id) await windowManager.downloadManager.openFile(id);
  });

  ipcMain.handle(IPC_CHANNELS.DOWNLOADS_SHOW_IN_FOLDER, (_event, rawId: unknown) => {
    const id = asNonEmptyString(rawId, 128);
    if (id) windowManager.downloadManager.showInFolder(id);
  });

  ipcMain.handle(IPC_CHANNELS.DOWNLOADS_CLEAR_COMPLETED, () => {
    windowManager.downloadManager.clearCompleted();
  });

  // ---- Encryption Suite (Vault) ----
  ipcMain.handle(IPC_CHANNELS.VAULT_GET_STATUS, () => {
    return windowManager.vaultManager.getStatus();
  });

  ipcMain.handle(IPC_CHANNELS.VAULT_LIST_DRIVES, () => {
    return windowManager.vaultManager.listDrives();
  });

  ipcMain.handle(IPC_CHANNELS.VAULT_PICK_KEY_DIRECTORY, (event) => {
    const ctrl = windowManager.getControllerBySender(event.sender);
    return windowManager.vaultManager.pickKeyDirectory(ctrl?.win ?? null);
  });

  ipcMain.handle(IPC_CHANNELS.VAULT_SETUP, (event, rawInput: unknown) => {
    if (!rawInput || typeof rawInput !== 'object') {
      return { ok: false, error: 'Invalid setup payload.' };
    }
    const ctrl = windowManager.getControllerBySender(event.sender);
    const r = rawInput as Record<string, unknown>;
    const unlockMode = asVaultUnlockMode(r.unlockMode);
    if (!unlockMode) {
      return { ok: false, error: 'Invalid unlock mode selected.' };
    }
    const keyKind = r.keyKind === 'fido2' ? 'fido2' : r.keyKind === 'usb-drive' ? 'usb-drive' : undefined;
    const rawFidoDev =
      r.fidoDevice && typeof r.fidoDevice === 'object'
        ? (r.fidoDevice as Record<string, unknown>)
        : null;
    const fidoDevice = rawFidoDev
      ? {
          name: asNonEmptyString(rawFidoDev.name, 128) ?? 'FIDO2 Security Key',
          vendorId: asNonEmptyString(rawFidoDev.vendorId, 16) ?? 'FIDO',
          productId: asNonEmptyString(rawFidoDev.productId, 16) ?? '0000',
        }
      : undefined;

    return windowManager.vaultManager.setup(
      {
        unlockMode,
        keyKind,
        passcode: asOptionalString(r.passcode, 256),
        usbDrivePath: asOptionalString(r.usbDrivePath, 1024),
        usbLabel: asOptionalString(r.usbLabel, 128),
        fidoLabel: asOptionalString(r.fidoLabel, 128),
        fidoDevice,
        autoLockMinutes: asInteger(r.autoLockMinutes, 0, 240) ?? 15,
        lockOnUsbRemove: asBoolean(r.lockOnUsbRemove, false),
      },
      ctrl?.win ?? null
    );
  });

  ipcMain.handle(IPC_CHANNELS.VAULT_DISMISS_SETUP, () => {
    return windowManager.vaultManager.dismissSetup();
  });

  ipcMain.handle(IPC_CHANNELS.VAULT_UNLOCK, (event, rawInput: unknown) => {
    const ctrl = windowManager.getControllerBySender(event.sender);
    const r =
      rawInput && typeof rawInput === 'object' ? (rawInput as Record<string, unknown>) : {};
    return windowManager.vaultManager.unlock(
      {
        passcode: asOptionalString(r.passcode, 256),
        usbPath: asOptionalString(r.usbPath, 1024),
        useFido2: asBoolean(r.useFido2, false),
        recoveryKey: asOptionalString(r.recoveryKey, 128),
      },
      ctrl?.win ?? null
    );
  });

  ipcMain.handle(IPC_CHANNELS.VAULT_LOCK, () => {
    return windowManager.vaultManager.lock(true);
  });

  ipcMain.handle(IPC_CHANNELS.VAULT_CHANGE_PASSCODE, (event, rawInput: unknown) => {
    if (!rawInput || typeof rawInput !== 'object') {
      return { ok: false, error: 'Invalid passcode payload.' };
    }
    const ctrl = windowManager.getControllerBySender(event.sender);
    const r = rawInput as Record<string, unknown>;
    const newPasscode = asString(r.newPasscode, 256);
    if (!newPasscode) return { ok: false, error: 'New passcode is required.' };
    return windowManager.vaultManager.changePasscode(
      {
        currentPasscode: asOptionalString(r.currentPasscode, 256),
        newPasscode,
      },
      ctrl?.win ?? null
    );
  });

  ipcMain.handle(IPC_CHANNELS.VAULT_UPDATE_CONFIG, (event, rawInput: unknown) => {
    if (!rawInput || typeof rawInput !== 'object') {
      return { ok: false, error: 'Invalid vault config payload.' };
    }
    const ctrl = windowManager.getControllerBySender(event.sender);
    const r = rawInput as Record<string, unknown>;
    return windowManager.vaultManager.updateConfig(
      {
        unlockMode: r.unlockMode !== undefined ? (asVaultUnlockMode(r.unlockMode) ?? undefined) : undefined,
        autoLockMinutes:
          r.autoLockMinutes !== undefined
            ? (asInteger(r.autoLockMinutes, 0, 240) ?? undefined)
            : undefined,
        lockOnUsbRemove:
          typeof r.lockOnUsbRemove === 'boolean' ? r.lockOnUsbRemove : undefined,
        passcodeFor2fa: asOptionalString(r.passcodeFor2fa, 256),
      },
      ctrl?.win ?? null
    );
  });

  ipcMain.handle(IPC_CHANNELS.VAULT_PROVISION_USB_KEY, (_event, rawInput: unknown) => {
    if (!rawInput || typeof rawInput !== 'object') {
      return { ok: false, error: 'Invalid USB key payload.' };
    }
    const r = rawInput as Record<string, unknown>;
    const drivePath = asNonEmptyString(r.drivePath, 1024);
    if (!drivePath) return { ok: false, error: 'Drive path is required.' };
    return windowManager.vaultManager.provisionUsbKey({
      drivePath,
      label: asNonEmptyString(r.label, 128) ?? 'USB Key',
      passcodeFor2fa: asOptionalString(r.passcodeFor2fa, 256),
    });
  });

  ipcMain.handle(IPC_CHANNELS.VAULT_REVOKE_USB_KEY, (_event, rawKeyId: unknown) => {
    const keyId = asNonEmptyString(rawKeyId, 128);
    if (!keyId) return { ok: false, error: 'Key ID is required.' };
    return windowManager.vaultManager.revokeUsbKey(keyId);
  });

  ipcMain.handle(IPC_CHANNELS.VAULT_LIST_FIDO_DEVICES, () => {
    return windowManager.vaultManager.listFidoDevices();
  });

  ipcMain.handle(IPC_CHANNELS.VAULT_PROVISION_FIDO_KEY, (event, rawInput: unknown) => {
    if (!rawInput || typeof rawInput !== 'object') {
      return { ok: false, error: 'Invalid FIDO2 key payload.' };
    }
    const ctrl = windowManager.getControllerBySender(event.sender);
    const r = rawInput as Record<string, unknown>;
    return windowManager.vaultManager.provisionFidoKey(ctrl?.win ?? null, {
      label: asNonEmptyString(r.label, 128) ?? 'FIDO2 Security Key',
      deviceName: asOptionalString(r.deviceName, 128),
      vendorId: asOptionalString(r.vendorId, 16),
      productId: asOptionalString(r.productId, 16),
      passcodeFor2fa: asOptionalString(r.passcodeFor2fa, 256),
    });
  });

  ipcMain.handle(IPC_CHANNELS.VAULT_REVOKE_FIDO_KEY, (_event, rawKeyId: unknown) => {
    const keyId = asNonEmptyString(rawKeyId, 128);
    if (!keyId) return { ok: false, error: 'Key ID is required.' };
    return windowManager.vaultManager.revokeFidoKey(keyId);
  });

  ipcMain.handle(IPC_CHANNELS.VAULT_DISABLE, (_event, rawInput: unknown) => {
    const r =
      rawInput && typeof rawInput === 'object' ? (rawInput as Record<string, unknown>) : {};
    return windowManager.vaultManager.disableVault({
      passcode: asOptionalString(r.passcode, 256),
      recoveryKey: asOptionalString(r.recoveryKey, 128),
    });
  });

  ipcMain.handle(IPC_CHANNELS.VAULT_NOTES_LIST, () => {
    return windowManager.vaultManager.listNotes();
  });

  ipcMain.handle(IPC_CHANNELS.VAULT_NOTES_SAVE, (_event, rawInput: unknown) => {
    if (!rawInput || typeof rawInput !== 'object') {
      return { ok: false, error: 'Invalid note payload.' };
    }
    const r = rawInput as Record<string, unknown>;
    const title = asString(r.title, 200) ?? '';
    const body = asString(r.body, 50_000) ?? '';
    return windowManager.vaultManager.saveNote({
      id: asOptionalString(r.id, 128),
      title,
      body,
    });
  });

  ipcMain.handle(IPC_CHANNELS.VAULT_NOTES_DELETE, (_event, rawId: unknown) => {
    const id = asNonEmptyString(rawId, 128);
    if (id) windowManager.vaultManager.deleteNote(id);
  });

  // ---- Encrypted Password Manager ----
  ipcMain.handle(IPC_CHANNELS.VAULT_PASSWORDS_LIST, () => {
    return windowManager.vaultManager.listPasswords();
  });

  ipcMain.handle(IPC_CHANNELS.VAULT_PASSWORDS_FOR_HOST, (_event, rawHost: unknown) => {
    const host = asNonEmptyString(rawHost, 255);
    if (!host) return [];
    return windowManager.vaultManager.listPasswordsForHost(host);
  });

  ipcMain.handle(IPC_CHANNELS.VAULT_PASSWORDS_SAVE, (_event, rawInput: unknown) => {
    if (!rawInput || typeof rawInput !== 'object') {
      return { ok: false, error: 'Invalid password payload.' };
    }
    const r = rawInput as Record<string, unknown>;
    return windowManager.vaultManager.savePassword({
      id: asOptionalString(r.id, 128),
      site: asString(r.site, 200) ?? '',
      url: asOptionalString(r.url, 1024),
      username: asString(r.username, 320) ?? '',
      password: asString(r.password, 1024) ?? '',
      notes: asOptionalString(r.notes, 2000),
    });
  });

  ipcMain.handle(IPC_CHANNELS.VAULT_PASSWORDS_DELETE, (_event, rawId: unknown) => {
    const id = asNonEmptyString(rawId, 128);
    if (id) windowManager.vaultManager.deletePassword(id);
  });

  ipcMain.handle(IPC_CHANNELS.VAULT_PASSWORDS_AUTOFILL, async (event, rawId: unknown) => {
    const id = asNonEmptyString(rawId, 128);
    if (!id) return { ok: false, error: 'Invalid credential ID.' };
    const cred = windowManager.vaultManager.getPasswordById(id);
    if (!cred) return { ok: false, error: 'Credential not found or vault is locked.' };
    const ctrl = windowManager.getControllerBySender(event.sender);
    if (!ctrl) return { ok: false, error: 'No active window.' };
    return ctrl.tabManager.autofillCredentials(cred.username, cred.password);
  });

  ipcMain.handle(IPC_CHANNELS.VAULT_VERIFY_ACCESS, (event, rawInput: unknown) => {
    const ctrl = windowManager.getControllerBySender(event.sender);
    const r =
      rawInput && typeof rawInput === 'object' ? (rawInput as Record<string, unknown>) : {};
    return windowManager.vaultManager.verifyAccess(
      {
        passcode: asOptionalString(r.passcode, 256),
        usbPath: asOptionalString(r.usbPath, 1024),
        useFido2: asBoolean(r.useFido2, false),
        recoveryKey: asOptionalString(r.recoveryKey, 128),
      },
      ctrl?.win ?? null
    );
  });

  ipcMain.handle(IPC_CHANNELS.VAULT_ENCRYPT_FILE, (event, rawOptions: unknown) => {
    const ctrl = windowManager.getControllerBySender(event.sender);
    const r =
      rawOptions && typeof rawOptions === 'object' ? (rawOptions as Record<string, unknown>) : {};
    return windowManager.vaultManager.encryptFileWithDialog(
      ctrl?.win ?? null,
      asOptionalString(r.customPassphrase, 256)
    );
  });

  ipcMain.handle(IPC_CHANNELS.VAULT_DECRYPT_FILE, (event, rawOptions: unknown) => {
    const ctrl = windowManager.getControllerBySender(event.sender);
    const r =
      rawOptions && typeof rawOptions === 'object' ? (rawOptions as Record<string, unknown>) : {};
    return windowManager.vaultManager.decryptFileWithDialog(
      ctrl?.win ?? null,
      asOptionalString(r.customPassphrase, 256)
    );
  });

  ipcMain.handle(IPC_CHANNELS.VAULT_REPORT_ACTIVITY, () => {
    windowManager.vaultManager.reportActivity();
    windowManager.deadManSwitch.recordActivity(windowManager.vaultManager.isLocked());
  });

  // ---- Dead Man's Switch ----
  ipcMain.handle(IPC_CHANNELS.DEADMAN_GET_STATUS, () => {
    return windowManager.deadManSwitch.getStatus();
  });

  ipcMain.handle(IPC_CHANNELS.DEADMAN_CONFIGURE, (_event, rawInput: unknown) => {
    const parsed = asDeadManSwitchConfig(rawInput);
    if (!parsed) {
      return {
        ok: false,
        error: "Invalid Dead Man's Switch configuration (duration must be 10s – 10 years).",
      };
    }
    return windowManager.deadManSwitch.configure(parsed, windowManager.vaultManager.isLocked());
  });

  ipcMain.handle(IPC_CHANNELS.DEADMAN_CHECK_IN, () => {
    return windowManager.deadManSwitch.checkIn(windowManager.vaultManager.isLocked());
  });

  ipcMain.handle(IPC_CHANNELS.DEADMAN_DISABLE, () => {
    return windowManager.deadManSwitch.disable(windowManager.vaultManager.isLocked());
  });

  // ---- Built-in Free VPN (Tor Privacy Network) ----
  ipcMain.handle(IPC_CHANNELS.VPN_GET_STATUS, () => {
    return windowManager.vpnManager.getStatus();
  });

  ipcMain.handle(IPC_CHANNELS.VPN_CONNECT, (_event, rawCountry: unknown) => {
    const country = typeof rawCountry === 'string' ? rawCountry : undefined;
    return windowManager.vpnManager.connect(country as never);
  });

  ipcMain.handle(IPC_CHANNELS.VPN_DISCONNECT, () => {
    return windowManager.vpnManager.disconnect();
  });

  ipcMain.handle(IPC_CHANNELS.VPN_NEW_IDENTITY, () => {
    return windowManager.vpnManager.newIdentity();
  });

  ipcMain.handle(IPC_CHANNELS.VPN_SET_EXIT_COUNTRY, (_event, rawCountry: unknown) => {
    if (typeof rawCountry !== 'string') {
      return { ok: false, error: 'Invalid exit country.' };
    }
    return windowManager.vpnManager.setExitCountry(rawCountry as never);
  });

  ipcMain.handle(IPC_CHANNELS.VPN_SET_KILL_SWITCH, (_event, rawEnabled: unknown) => {
    return windowManager.vpnManager.setKillSwitch(Boolean(rawEnabled));
  });

  ipcMain.handle(IPC_CHANNELS.VPN_SET_MODE, (_event, rawMode: unknown) => {
    return windowManager.vpnManager.setMode(rawMode as never);
  });

  ipcMain.handle(IPC_CHANNELS.VPN_SET_CUSTOM_PROXY, (_event, rawConfig: unknown) => {
    if (!rawConfig || typeof rawConfig !== 'object') {
      return { ok: false, error: 'Invalid proxy configuration.' };
    }
    return windowManager.vpnManager.setCustomProxy(rawConfig as never);
  });

  // ---- Custom Plugins (Extensions) ----
  ipcMain.handle(IPC_CHANNELS.PLUGINS_LIST, () => {
    return windowManager.pluginManager.list();
  });

  ipcMain.handle(IPC_CHANNELS.PLUGINS_INSTALL_FOLDER, (event) => {
    const ctrl = windowManager.getControllerBySender(event.sender);
    return windowManager.pluginManager.installFromFolder(ctrl?.win ?? null);
  });

  ipcMain.handle(IPC_CHANNELS.PLUGINS_INSTALL_ZIP, (event) => {
    const ctrl = windowManager.getControllerBySender(event.sender);
    return windowManager.pluginManager.installFromZip(ctrl?.win ?? null);
  });

  ipcMain.handle(IPC_CHANNELS.PLUGINS_TOGGLE, (_event, rawId: unknown, rawEnabled: unknown) => {
    const id = asNonEmptyString(rawId, 64);
    if (!id) return { ok: false, error: 'Invalid plugin ID.' };
    return windowManager.pluginManager.toggle(id, Boolean(rawEnabled));
  });

  ipcMain.handle(IPC_CHANNELS.PLUGINS_REMOVE, (_event, rawId: unknown) => {
    const id = asNonEmptyString(rawId, 64);
    if (!id) return { ok: false, error: 'Invalid plugin ID.' };
    return windowManager.pluginManager.remove(id);
  });

  // ---- Custom Tracker / Ad Filter Lists & Auto-Updater ----
  ipcMain.handle(IPC_CHANNELS.FILTERS_LIST, () => {
    return windowManager.filterListManager.list();
  });

  ipcMain.handle(IPC_CHANNELS.FILTERS_ADD_URL, (_event, rawInput: unknown) => {
    if (!rawInput || typeof rawInput !== 'object') {
      return { ok: false, error: 'Invalid filter list input.' };
    }
    const r = rawInput as Record<string, unknown>;
    return windowManager.filterListManager.addUrl({
      name: asOptionalString(r.name, 128) ?? '',
      url: asOptionalString(r.url, 2048) ?? '',
    });
  });

  ipcMain.handle(IPC_CHANNELS.FILTERS_UPLOAD_FILE, (event) => {
    const ctrl = windowManager.getControllerBySender(event.sender);
    return windowManager.filterListManager.uploadFile(ctrl?.win ?? null);
  });

  ipcMain.handle(IPC_CHANNELS.FILTERS_TOGGLE, (_event, rawId: unknown, rawEnabled: unknown) => {
    const id = asNonEmptyString(rawId, 64);
    if (!id) return { ok: false, error: 'Invalid filter list ID.' };
    return windowManager.filterListManager.toggle(id, Boolean(rawEnabled));
  });

  ipcMain.handle(IPC_CHANNELS.FILTERS_REMOVE, (_event, rawId: unknown) => {
    const id = asNonEmptyString(rawId, 64);
    if (!id) return { ok: false, error: 'Invalid filter list ID.' };
    return windowManager.filterListManager.remove(id);
  });

  ipcMain.handle(IPC_CHANNELS.FILTERS_UPDATE_ALL, () => {
    return windowManager.filterListManager.updateAll();
  });

  // ---- Per-Site Permission Prompts ----
  ipcMain.handle(
    IPC_CHANNELS.PERMISSION_PROMPT_RESPOND,
    (_event, rawId: unknown, rawDecision: unknown) => {
      const id = asNonEmptyString(rawId, 64);
      const valid =
        rawDecision === 'allow-once' ||
        rawDecision === 'allow-always' ||
        rawDecision === 'deny-once' ||
        rawDecision === 'deny-always'
          ? rawDecision
          : 'deny-once';
      if (id) {
        windowManager.respondToPermissionPrompt(id, valid);
      }
    }
  );

  // ---- Save Password Prompt & WebTab Privacy Flags ----
  ipcMain.on(IPC_CHANNELS.WEBTAB_GET_PRIVACY_FLAGS, (event) => {
    const s = windowManager.settingsStore.getAll();
    event.returnValue = {
      blockWebAuthnPrompts: s.blockWebAuthnPrompts,
    };
  });

  ipcMain.handle(IPC_CHANNELS.WEBTAB_GET_MATCHING_LOGINS, (event) => {
    if (!windowManager.vaultManager.isUnlockedEncrypted()) return [];
    let host = '';
    try {
      host = new URL(event.sender.getURL()).hostname;
    } catch {
      return [];
    }
    if (!host) return [];
    return windowManager.vaultManager.listPasswordsForHost(host);
  });

  ipcMain.handle(IPC_CHANNELS.WEBTAB_AUTOFILL_LOGIN, async (event, rawId: unknown) => {
    const id = asNonEmptyString(rawId, 128);
    if (!id) return { ok: false, error: 'Invalid credential ID.' };
    const cred = windowManager.vaultManager.getPasswordById(id);
    if (!cred) return { ok: false, error: 'Credential not found or vault is locked.' };
    // Verify the requesting tab's host still matches the credential
    let host = '';
    try {
      host = new URL(event.sender.getURL()).hostname;
    } catch {
      return { ok: false, error: 'Invalid page URL.' };
    }
    const allowed = windowManager.vaultManager
      .listPasswordsForHost(host)
      .some((m) => m.id === id);
    if (!allowed) return { ok: false, error: 'Credential does not match this site.' };
    return {
      ok: true,
      data: { username: cred.username, password: cred.password },
    };
  });

  ipcMain.on(IPC_CHANNELS.WEBTAB_LOGIN_SUBMITTED, (event, rawPayload: unknown) => {
    if (!rawPayload || typeof rawPayload !== 'object') return;
    const r = rawPayload as Record<string, unknown>;
    const site = asNonEmptyString(r.site, 200);
    const url = asNonEmptyString(r.url, 1024);
    const username = asNonEmptyString(r.username, 320);
    const password = asNonEmptyString(r.password, 1024);
    if (site && url && username && password) {
      windowManager.handleWebTabLoginSubmitted(event.sender.id, {
        site,
        url,
        username,
        password,
      });
    }
  });

  ipcMain.handle(
    IPC_CHANNELS.PASSWORD_SAVE_RESPOND,
    (_event, rawId: unknown, rawSave: unknown) => {
      const id = asNonEmptyString(rawId, 64);
      if (!id) return { ok: false, error: 'Invalid prompt ID.' };
      return windowManager.respondToSavePasswordPrompt(id, Boolean(rawSave));
    }
  );

  // ---- Opt-in GitHub Releases Update Checker ----
  ipcMain.handle(IPC_CHANNELS.UPDATER_CHECK, async (_event, rawRepo: unknown) => {
    const repo = asNonEmptyString(rawRepo, 160);
    if (!repo || !/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(repo)) {
      return { ok: false, error: 'Enter a valid GitHub repository (owner/repo).' };
    }
    const currentVersion = app.getVersion();
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10_000);
      const res = await electronNet.fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
        signal: controller.signal,
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': `SCRY/${currentVersion}`,
        },
      });
      clearTimeout(timer);
      if (res.status === 404) {
        return { ok: false, error: 'No published GitHub Releases found for this repository yet.' };
      }
      if (!res.ok) {
        return { ok: false, error: `GitHub API returned HTTP ${res.status}.` };
      }
      const data = (await res.json()) as {
        tag_name?: string;
        html_url?: string;
        published_at?: string;
        assets?: Array<{ name?: string; browser_download_url?: string }>;
      };
      const latestVersion = (data.tag_name ?? currentVersion).replace(/^v/i, '');
      const cmp = (a: string, b: string) => {
        const pa = a.split('.').map((n) => Number.parseInt(n, 10) || 0);
        const pb = b.split('.').map((n) => Number.parseInt(n, 10) || 0);
        for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
          if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
        }
        return 0;
      };
      const exeAsset = (data.assets ?? []).find((a) =>
        (a.name ?? '').toLowerCase().endsWith('.exe')
      );
      return {
        ok: true,
        data: {
          currentVersion,
          latestVersion,
          updateAvailable: cmp(latestVersion, currentVersion) > 0,
          releaseUrl: data.html_url ?? `https://github.com/${repo}/releases`,
          downloadUrl: exeAsset?.browser_download_url ?? null,
          publishedAt: data.published_at ?? null,
        },
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to check for updates.',
      };
    }
  });
}
