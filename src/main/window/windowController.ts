import {
  app,
  BrowserWindow,
  Menu,
  nativeTheme,
  screen,
  type MenuItemConstructorOptions,
  type Session,
} from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { IPC_CHANNELS } from '@shared/ipc';
import type { ResolvedTheme, ShortcutCommand, WindowMeta } from '@shared/types';
import { TabManager } from '../tabs/tabManager';
import type { HistoryStore } from '../storage/historyStore';
import type { SettingsStore } from '../storage/settingsStore';

export interface WindowControllerOptions {
  session: Session;
  isPrivate: boolean;
  initialUrl?: string;
  initialUrls?: string[];
  settingsStore: SettingsStore;
  historyStore: HistoryStore;
  initialVaultBlocked: boolean;
  onTabsChanged?: (urls: string[]) => void;
  onOpenNewWindow: () => void;
  onOpenPrivateWindow: () => void;
  onLockVault: () => void;
  onClosed: (controller: WindowController) => void;
}

export class WindowController {
  readonly win: BrowserWindow;
  readonly tabManager: TabManager;
  readonly isPrivate: boolean;
  readonly session: Session;

  constructor(options: WindowControllerOptions) {
    this.isPrivate = options.isPrivate;
    this.session = options.session;

    const settings = options.settingsStore.getAll();
    const isDark =
      settings.theme === 'dark' ||
      (settings.theme === 'system' && nativeTheme.shouldUseDarkColors);

    const preloadPath = path.resolve(__dirname, '../preload/index.cjs');
    const iconFile = process.platform === 'win32' ? 'scry.ico' : 'scry.png';
    const iconCandidates = [
      path.join(process.resourcesPath, 'app.asar.unpacked', 'assets', iconFile),
      path.join(app.getAppPath(), 'assets', iconFile),
    ];
    const windowIcon = iconCandidates.find((p) => fs.existsSync(p));

    // Fit the screen the app launches on (with a comfortable 88% centered restore size)
    const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const workArea = display.workArea;
    const restoreWidth = Math.min(workArea.width, Math.max(960, Math.round(workArea.width * 0.88)));
    const restoreHeight = Math.min(
      workArea.height,
      Math.max(640, Math.round(workArea.height * 0.88))
    );
    const restoreX = workArea.x + Math.round((workArea.width - restoreWidth) / 2);
    const restoreY = workArea.y + Math.round((workArea.height - restoreHeight) / 2);

    this.win = new BrowserWindow({
      title: 'SCRY',
      x: restoreX,
      y: restoreY,
      width: restoreWidth,
      height: restoreHeight,
      minWidth: 820,
      minHeight: 560,
      frame: false,
      icon: windowIcon,
      ...(process.platform === 'darwin' ? { titleBarStyle: 'hiddenInset' as const } : {}),
      backgroundColor: isDark ? '#0F1115' : '#F4F5F7',
      show: false,
      webPreferences: {
        preload: preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        devTools: !app.isPackaged,
        allowRunningInsecureContent: false,
        navigateOnDragDrop: false,
      },
    });

    if (app.isPackaged) {
      this.win.webContents.on('devtools-opened', () => {
        this.win.webContents.closeDevTools();
      });
    }

    this.tabManager = new TabManager(
      this.win,
      options.session,
      options.isPrivate,
      options.settingsStore,
      options.historyStore,
      {
        onTabsUpdated: (snapshot) => {
          this.send(IPC_CHANNELS.TABS_UPDATED, snapshot);
          if (!options.isPrivate && options.onTabsChanged) {
            options.onTabsChanged(snapshot.tabs.map((t) => t.url));
          }
        },
        onFindResult: (result) => {
          this.send(IPC_CHANNELS.TABS_FIND_RESULT, result);
        },
        onShortcutCommand: (cmd: ShortcutCommand) => {
          this.send(IPC_CHANNELS.SHORTCUT_COMMAND, cmd);
        },
        onOpenNewWindow: options.onOpenNewWindow,
        onOpenPrivateWindow: options.onOpenPrivateWindow,
        onLockVault: options.onLockVault,
      }
    );

    this.tabManager.setVaultBlocked(options.initialVaultBlocked);
    this.tabManager.setThemeBackground(isDark);
    this.setupChromeGuards();
    this.setupWindowEvents(options.onClosed);

    // Initial tab(s)
    if (options.initialUrls && options.initialUrls.length > 0) {
      options.initialUrls.forEach((url, idx) => {
        this.tabManager.createTab({ url, active: idx === 0 });
      });
    } else {
      this.tabManager.createTab({ url: options.initialUrl, active: true });
    }

    this.loadChromeUI();
  }

  getMeta(): WindowMeta {
    const resolvedTheme: ResolvedTheme = nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
    return {
      windowId: this.win.id,
      isPrivate: this.isPrivate,
      isMaximized: this.win.isMaximized(),
      isFullScreen: this.win.isFullScreen(),
      platform: process.platform,
      nativeTheme: resolvedTheme,
    };
  }

  send(channel: string, payload: unknown): void {
    if (this.win.isDestroyed() || this.win.webContents.isDestroyed()) return;
    this.win.webContents.send(channel, payload);
  }

  syncTheme(isDark: boolean): void {
    if (!this.win.isDestroyed()) {
      this.win.setBackgroundColor(isDark ? '#0F1115' : '#F4F5F7');
    }
    this.tabManager.setThemeBackground(isDark);
    this.emitMeta();
  }

  showTabContextMenu(tabId: string): void {
    const tab = this.tabManager.getTabById(tabId);
    if (!tab || this.win.isDestroyed()) return;

    const snapshot = this.tabManager.getSnapshot();
    const template: MenuItemConstructorOptions[] = [
      {
        label: 'Reload',
        enabled: !tab.isInternal,
        click: () => this.tabManager.reloadOrStop(tabId),
      },
      {
        label: 'Duplicate Tab',
        click: () => this.tabManager.duplicateTab(tabId),
      },
      {
        label: tab.pinned ? 'Unpin Tab' : 'Pin Tab',
        click: () => this.tabManager.togglePinTab(tabId),
      },
      {
        label: tab.isMuted ? 'Unmute Tab' : 'Mute Tab',
        click: () => this.tabManager.toggleMuteTab(tabId),
      },
      { type: 'separator' },
      {
        label: 'Inspect Element (DevTools)',
        enabled: !tab.isInternal,
        click: () => this.tabManager.toggleDevTools(tabId),
      },
      { type: 'separator' },
      {
        label: 'Reopen Closed Tab',
        enabled: snapshot.canReopenClosedTab,
        click: () => this.tabManager.reopenClosedTab(),
      },
      {
        label: 'Close Tab',
        click: () => this.tabManager.closeTab(tabId),
      },
      {
        label: 'Close Other Tabs',
        enabled: snapshot.tabs.length > 1,
        click: () => this.tabManager.closeOtherTabs(tabId),
      },
      {
        label: 'Close Tabs to the Right',
        click: () => this.tabManager.closeTabsToRight(tabId),
      },
    ];

    const menu = Menu.buildFromTemplate(template);
    menu.popup({ window: this.win });
  }

  private setupChromeGuards(): void {
    const wc = this.win.webContents;

    // Prevent the chrome window from ever being navigated away to untrusted content
    wc.on('will-navigate', (event, targetUrl) => {
      const devUrl = process.env.AETHER_DEV_URL;
      if (devUrl && targetUrl.startsWith(devUrl)) return;
      if (targetUrl.startsWith('file://') && targetUrl.includes('dist/renderer/index.html')) {
        return;
      }
      event.preventDefault();
    });

    wc.setWindowOpenHandler(() => ({ action: 'deny' }));

    // Intercept keyboard shortcuts when chrome UI has focus
    wc.on('before-input-event', (event, input) => {
      this.tabManager.handleKeyboardShortcut(event, input);
    });
  }

  private setupWindowEvents(onClosed: (controller: WindowController) => void): void {
    this.win.once('ready-to-show', () => {
      if (!this.win.isDestroyed()) {
        this.win.maximize();
        this.win.show();
        this.emitMeta();
      }
    });

    this.win.on('maximize', () => this.emitMeta());
    this.win.on('unmaximize', () => this.emitMeta());
    this.win.on('enter-full-screen', () => this.emitMeta());
    this.win.on('leave-full-screen', () => this.emitMeta());

    this.win.on('closed', () => {
      this.tabManager.destroyAll();
      onClosed(this);
    });
  }

  private emitMeta(): void {
    this.send(IPC_CHANNELS.WINDOW_META_CHANGED, this.getMeta());
  }

  private loadChromeUI(): void {
    const devUrl = process.env.AETHER_DEV_URL;
    if (devUrl) {
      void this.win.loadURL(devUrl);
      return;
    }
    const htmlPath = path.resolve(__dirname, '../renderer/index.html');
    void this.win.loadFile(htmlPath);
  }
}
