import { app, nativeTheme, session, type WebContents } from 'electron';
import { randomUUID } from 'node:crypto';
import { DOH_PROVIDERS } from '@shared/constants';
import { IPC_CHANNELS } from '@shared/ipc';
import type {
  BrowserSettings,
  ClearBrowsingDataOptions,
  PermissionPromptDecision,
} from '@shared/types';
import { DownloadManager } from '../downloads/downloadManager';
import { PluginManager } from '../plugins/pluginManager';
import { AdBlocker, setCustomBlockedDomains } from '../privacy/adBlocker';
import { FilterListManager } from '../privacy/filterListManager';
import { VpnManager } from '../privacy/vpnManager';
import {
  applyScryIdentityToSession,
  buildScryIdentity,
  type ScryBrowserIdentity,
} from '../privacy/browserIdentity';
import { DeadManSwitchManager } from '../security/deadManSwitch';
import { executeScorchedEarth } from '../security/scorchedEarth';
import { VaultManager } from '../security/vaultManager';
import { BookmarkStore } from '../storage/bookmarkStore';
import { HistoryStore } from '../storage/historyStore';
import { SessionStore } from '../storage/sessionStore';
import { SettingsStore } from '../storage/settingsStore';
import { WindowController } from './windowController';

export class WindowManager {
  readonly settingsStore: SettingsStore;
  readonly historyStore: HistoryStore;
  readonly bookmarkStore: BookmarkStore;
  readonly sessionStore: SessionStore;
  readonly adBlocker: AdBlocker;
  readonly filterListManager: FilterListManager;
  readonly pluginManager: PluginManager;
  readonly vpnManager: VpnManager;
  readonly downloadManager: DownloadManager;
  readonly vaultManager: VaultManager;
  readonly deadManSwitch: DeadManSwitchManager;
  readonly browserIdentity: ScryBrowserIdentity;

  private controllers = new Set<WindowController>();
  private pendingPermissions = new Map<
    string,
    {
      origin: string;
      permission: string;
      callback: (allowed: boolean) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  private pendingPasswordSaves = new Map<
    string,
    { site: string; url: string; username: string; password: string; timer: ReturnType<typeof setTimeout> }
  >();

  constructor() {
    this.browserIdentity = buildScryIdentity(
      app.userAgentFallback,
      app.getVersion(),
      process.versions.chrome
    );
    app.userAgentFallback = this.browserIdentity.userAgent;

    this.settingsStore = new SettingsStore();
    this.historyStore = new HistoryStore();
    this.bookmarkStore = new BookmarkStore();
    this.sessionStore = new SessionStore();
    this.adBlocker = new AdBlocker(this.settingsStore);
    this.filterListManager = new FilterListManager();
    this.pluginManager = new PluginManager();
    this.vpnManager = new VpnManager();
    this.downloadManager = new DownloadManager();
    this.vaultManager = new VaultManager();
    this.deadManSwitch = new DeadManSwitchManager();

    this.historyStore.attachVault(this.vaultManager);
    this.bookmarkStore.attachVault(this.vaultManager);
    this.vaultManager.setStorageMigrationHooks({
      onEnableVault: () => {
        this.historyStore.migrateToEncrypted();
        this.bookmarkStore.migrateToEncrypted();
      },
      onDisableVault: () => {
        this.historyStore.migrateToPlaintext();
        this.bookmarkStore.migrateToPlaintext();
      },
    });

    this.vaultManager.setAttemptWipeHook(() => {
      const s = this.settingsStore.getAll();
      return {
        enabled: s.attemptWipeEnabled,
        maxAttempts: s.attemptWipeMaxAttempts,
        onTriggerWipe: () => {
          this.vpnManager.destroy();
          void executeScorchedEarth({
            vaultManager: this.vaultManager,
            closeAllWindows: () => this.closeAllWindows(),
            relaunch: true,
          });
        },
      };
    });

    this.attachSessionServices(session.defaultSession);
    const initialSettings = this.settingsStore.getAll();
    this.applyNativeTheme(initialSettings);
    this.applyWindowsLoginSetting(initialSettings);
    this.applyDohSetting(initialSettings);

    this.vaultManager.subscribeStatus((status) => {
      const blocked = status.locked || status.setupRequired;
      for (const ctrl of this.controllers) {
        ctrl.tabManager.setVaultBlocked(blocked);
        ctrl.send(IPC_CHANNELS.VAULT_STATUS_UPDATED, status);
      }
    });

    this.vaultManager.subscribeLockState((locked) => {
      if (!locked) {
        this.deadManSwitch.onVaultUnlocked();
      }
    });

    this.deadManSwitch.subscribe((status) => {
      for (const ctrl of this.controllers) {
        ctrl.send(IPC_CHANNELS.DEADMAN_UPDATED, status);
      }
    });

    this.vpnManager.onStatusChange((status) => {
      for (const ctrl of this.controllers) {
        ctrl.send(IPC_CHANNELS.VPN_STATUS_UPDATED, status);
      }
    });

    this.pluginManager.subscribe((plugins) => {
      for (const ctrl of this.controllers) {
        ctrl.send(IPC_CHANNELS.PLUGINS_UPDATED, plugins);
      }
    });

    this.filterListManager.subscribeLists((lists) => {
      for (const ctrl of this.controllers) {
        ctrl.send(IPC_CHANNELS.FILTERS_UPDATED, lists);
      }
    });

    this.filterListManager.subscribeDomains((domains) => {
      setCustomBlockedDomains(domains);
    });

    this.filterListManager.start();
    void this.pluginManager.loadEnabledPlugins();

    this.settingsStore.subscribe((settings) => {
      this.applyNativeTheme(settings);
      this.applyWindowsLoginSetting(settings);
      this.applyDohSetting(settings);
      const isDark = this.isDarkActive(settings);
      for (const ctrl of this.controllers) {
        ctrl.syncTheme(isDark);
        ctrl.send(IPC_CHANNELS.SETTINGS_UPDATED, settings);
      }
    });

    this.historyStore.subscribe((entries) => {
      for (const ctrl of this.controllers) {
        ctrl.send(IPC_CHANNELS.HISTORY_UPDATED, entries);
      }
    });

    this.bookmarkStore.subscribe((state) => {
      for (const ctrl of this.controllers) {
        ctrl.send(IPC_CHANNELS.BOOKMARKS_UPDATED, state);
      }
    });

    this.downloadManager.subscribe((items) => {
      for (const ctrl of this.controllers) {
        ctrl.send(IPC_CHANNELS.DOWNLOADS_UPDATED, items);
      }
    });

    nativeTheme.on('updated', () => {
      const isDark = this.isDarkActive(this.settingsStore.getAll());
      for (const ctrl of this.controllers) {
        ctrl.syncTheme(isDark);
      }
    });
  }

  createWindow(options?: { isPrivate?: boolean; initialUrl?: string }): WindowController {
    const isPrivate = options?.isPrivate ?? false;
    // In Electron, omitting the 'persist:' prefix creates a purely in-memory session partition
    const targetSession = isPrivate
      ? session.fromPartition(`scry-private-${randomUUID()}`, { cache: false })
      : session.defaultSession;

    if (isPrivate) {
      this.attachSessionServices(targetSession);
    }

    let initialUrls: string[] | undefined;
    if (!isPrivate && !options?.initialUrl && this.controllers.size === 0) {
      const settings = this.settingsStore.getAll();
      if (settings.startupBehavior === 'continue') {
        const saved = this.sessionStore.getUrls();
        if (saved.length > 0) initialUrls = saved;
      } else if (settings.startupBehavior === 'specific') {
        if (settings.startupUrls.length > 0) initialUrls = settings.startupUrls;
      }
    }

    const vaultStatus = this.vaultManager.getStatus();
    const controller = new WindowController({
      session: targetSession,
      isPrivate,
      initialUrl: options?.initialUrl,
      initialUrls,
      settingsStore: this.settingsStore,
      historyStore: this.historyStore,
      initialVaultBlocked: vaultStatus.locked || vaultStatus.setupRequired,
      onTabsChanged: (urls) => {
        if (!isPrivate) {
          this.sessionStore.saveUrls(urls);
        }
      },
      onOpenNewWindow: () => {
        this.createWindow({ isPrivate: false });
      },
      onOpenPrivateWindow: () => {
        this.createWindow({ isPrivate: true });
      },
      onLockVault: () => {
        if (this.vaultManager.isConfigured()) {
          this.vaultManager.lock(true);
        }
      },
      onClosed: (closedCtrl) => {
        this.controllers.delete(closedCtrl);
        if (closedCtrl.isPrivate) {
          void closedCtrl.session.clearStorageData().catch(() => {});
          void closedCtrl.session.clearCache().catch(() => {});
        }
      },
    });

    this.controllers.add(controller);
    return controller;
  }

  getControllerBySender(sender: WebContents): WindowController | null {
    for (const ctrl of this.controllers) {
      if (!ctrl.win.isDestroyed() && ctrl.win.webContents.id === sender.id) {
        return ctrl;
      }
    }
    return null;
  }

  focusAnyWindow(): void {
    const first = this.controllers.values().next().value;
    if (!first || first.win.isDestroyed()) return;
    if (first.win.isMinimized()) first.win.restore();
    first.win.focus();
  }

  hasWindows(): boolean {
    return this.controllers.size > 0;
  }

  closeAllWindows(): void {
    for (const ctrl of Array.from(this.controllers)) {
      try {
        ctrl.tabManager.destroyAll();
        if (!ctrl.win.isDestroyed()) {
          ctrl.win.destroy();
        }
      } catch {
        // Ignore teardown race
      }
    }
    this.controllers.clear();
  }

  startDeadManSwitchMonitor(): boolean {
    return this.deadManSwitch.startMonitor(({ relaunchAfterNuke }) => {
      this.vpnManager.destroy();
      void executeScorchedEarth({
        vaultManager: this.vaultManager,
        closeAllWindows: () => this.closeAllWindows(),
        relaunch: relaunchAfterNuke,
      });
    });
  }

  dispose(): void {
    const settings = this.settingsStore.getAll();
    if (settings.clearOnExit) {
      this.historyStore.clearAll();
      this.sessionStore.clear();
      void session.defaultSession.clearCache().catch(() => {});
      void session.defaultSession
        .clearStorageData({
          storages: ['cookies', 'localstorage', 'indexdb', 'websql', 'serviceworkers', 'cachestorage'],
        })
        .catch(() => {});
    }
    this.filterListManager.dispose();
    this.vpnManager.destroy();
    this.deadManSwitch.dispose();
    this.vaultManager.dispose();
  }

  async clearBrowsingData(options: ClearBrowsingDataOptions): Promise<void> {
    const tasks: Promise<void>[] = [];

    if (options.cache) {
      tasks.push(session.defaultSession.clearCache());
    }
    if (options.cookies) {
      tasks.push(
        session.defaultSession.clearStorageData({
          storages: ['cookies', 'localstorage', 'indexdb', 'websql', 'serviceworkers', 'cachestorage'],
        })
      );
    }
    if (options.history) {
      this.historyStore.clearAll();
    }

    await Promise.all(tasks);
  }

  public handleWebTabLoginSubmitted(
    senderWcId: number,
    payload: { site: string; url: string; username: string; password: string }
  ): void {
    const settings = this.settingsStore.getAll();
    if (!settings.askToSavePasswords) return;
    if (!this.vaultManager.isUnlockedEncrypted()) return;

    let ownerCtrl: WindowController | null = null;
    for (const ctrl of this.controllers) {
      if (ctrl.tabManager.resolveAdBlockOwner(senderWcId)) {
        ownerCtrl = ctrl;
        break;
      }
    }
    if (!ownerCtrl || ownerCtrl.isPrivate || ownerCtrl.win.isDestroyed()) return;

    // Skip if exact credential is already saved
    const existing = this.vaultManager.listPasswords();
    if (
      existing.some(
        (c) =>
          c.site.toLowerCase() === payload.site.toLowerCase() &&
          c.username === payload.username &&
          c.password === payload.password
      )
    ) {
      return;
    }

    const id = randomUUID().slice(0, 12);
    const timer = setTimeout(() => {
      this.pendingPasswordSaves.delete(id);
    }, 60_000);
    this.pendingPasswordSaves.set(id, { ...payload, timer });
    ownerCtrl.send(IPC_CHANNELS.PASSWORD_SAVE_PROMPT, {
      id,
      site: payload.site,
      url: payload.url,
      username: payload.username,
    });
  }

  public respondToSavePasswordPrompt(id: string, save: boolean): { ok: boolean; error?: string } {
    const entry = this.pendingPasswordSaves.get(id);
    if (!entry) return { ok: false, error: 'Prompt expired.' };
    this.pendingPasswordSaves.delete(id);
    clearTimeout(entry.timer);
    if (!save) return { ok: true };
    const res = this.vaultManager.savePassword({
      site: entry.site,
      url: entry.url,
      username: entry.username,
      password: entry.password,
    });
    return res.ok ? { ok: true } : { ok: false, error: res.error };
  }

  public respondToPermissionPrompt(id: string, decision: PermissionPromptDecision): void {
    const entry = this.pendingPermissions.get(id);
    if (!entry) return;
    this.pendingPermissions.delete(id);
    clearTimeout(entry.timer);

    const allowed = decision === 'allow-once' || decision === 'allow-always';
    if (decision === 'allow-always' || decision === 'deny-always') {
      const current = this.settingsStore.getAll();
      const filtered = current.sitePermissions.filter(
        (r) => !(r.origin === entry.origin && r.permission === entry.permission)
      );
      filtered.push({
        origin: entry.origin,
        permission: entry.permission,
        decision: allowed ? 'allow' : 'deny',
      });
      this.settingsStore.update({ sitePermissions: filtered });
    }

    try {
      entry.callback(allowed);
    } catch {
      // Ignore closed WebContents
    }
  }

  private attachSessionServices(ses: Electron.Session): void {
    applyScryIdentityToSession(ses, this.browserIdentity);

    // Fail-closed permission handler with interactive per-site prompts for
    // Camera/Mic, Location, Notifications, Screen Share, and Clipboard Read.
    const ALLOWED_PERMISSIONS = new Set(['fullscreen', 'clipboard-sanitized-write']);
    const PROMPTABLE_LABELS: Record<string, string> = {
      media: 'Camera & Microphone',
      geolocation: 'Location',
      notifications: 'Notifications',
      'display-capture': 'Screen Share',
      'clipboard-read': 'Clipboard Read',
      midi: 'MIDI Devices',
    };

    ses.setPermissionRequestHandler((wc, permission, callback, details) => {
      if (ALLOWED_PERMISSIONS.has(permission)) {
        callback(true);
        return;
      }

      const label = PROMPTABLE_LABELS[permission];
      if (!label) {
        callback(false);
        return;
      }

      // Locate owning browser window for this WebContents
      let ownerCtrl: WindowController | null = null;
      for (const ctrl of this.controllers) {
        if (ctrl.tabManager.resolveAdBlockOwner(wc.id)) {
          ownerCtrl = ctrl;
          break;
        }
      }
      if (!ownerCtrl) {
        ownerCtrl = this.controllers.values().next().value ?? null;
      }
      if (!ownerCtrl || ownerCtrl.win.isDestroyed()) {
        callback(false);
        return;
      }

      let origin = 'This site';
      const rawUrl = details?.requestingUrl || wc.getURL();
      try {
        origin = new URL(rawUrl).hostname || rawUrl;
      } catch {
        origin = rawUrl || 'This site';
      }

      const settings = this.settingsStore.getAll();
      if (settings.permissionDefaultMode === 'block-all') {
        callback(false);
        return;
      }

      const savedRule = settings.sitePermissions.find(
        (r) => r.origin === origin && r.permission === permission
      );
      if (savedRule) {
        callback(savedRule.decision === 'allow');
        return;
      }

      const id = randomUUID().slice(0, 12);
      const timer = setTimeout(() => {
        const pending = this.pendingPermissions.get(id);
        if (pending) {
          this.pendingPermissions.delete(id);
          try {
            pending.callback(false);
          } catch {
            // Ignore
          }
        }
      }, 30_000);

      this.pendingPermissions.set(id, { origin, permission, callback, timer });
      ownerCtrl.send(IPC_CHANNELS.PERMISSION_PROMPT_REQUEST, {
        id,
        origin,
        permission,
        label,
      });
    });

    this.adBlocker.attachToSession(ses, {
      isChromeWebContents: (wcId) => {
        for (const ctrl of this.controllers) {
          if (!ctrl.win.isDestroyed() && ctrl.win.webContents.id === wcId) {
            return true;
          }
        }
        return false;
      },
      resolveOwnerTab: (wcId) => {
        for (const ctrl of this.controllers) {
          const owner = ctrl.tabManager.resolveAdBlockOwner(wcId);
          if (owner) return owner;
        }
        return null;
      },
    });

    this.downloadManager.attachToSession(ses);
    this.vpnManager.registerSession(ses);
  }

  private applyNativeTheme(settings: BrowserSettings): void {
    nativeTheme.themeSource = settings.theme;
  }

  private applyWindowsLoginSetting(settings: BrowserSettings): void {
    if (!app.isPackaged) return;
    try {
      app.setLoginItemSettings({
        openAtLogin: Boolean(settings.launchOnWindowsStartup),
        path: process.execPath,
      });
    } catch {
      // Ignore unsupported platform or policy restrictions
    }
  }

  private applyDohSetting(settings: BrowserSettings): void {
    const provider = DOH_PROVIDERS[settings.dohProvider] ?? DOH_PROVIDERS.quad9;
    try {
      if (provider.serverUrl) {
        app.configureHostResolver({
          secureDnsMode: 'secure',
          secureDnsServers: [provider.serverUrl],
        });
      } else {
        app.configureHostResolver({
          secureDnsMode: 'off',
        });
      }
    } catch {
      // Ignore if host resolver is not yet ready
    }
  }

  private isDarkActive(settings: BrowserSettings): boolean {
    if (settings.theme === 'dark') return true;
    if (settings.theme === 'light') return false;
    return nativeTheme.shouldUseDarkColors;
  }
}
