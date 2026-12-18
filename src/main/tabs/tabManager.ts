import {
  clipboard,
  Menu,
  WebContentsView,
  type BrowserWindow,
  type Event,
  type Input,
  type MenuItemConstructorOptions,
  type Session,
} from 'electron';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import {
  INTERNAL_URLS,
  MAX_BLOCKED_DOMAINS_PER_TAB,
  MAX_CLOSED_TABS,
  SEARCH_ENGINES,
  ZOOM_MAX,
  ZOOM_MIN,
  ZOOM_STEP,
} from '@shared/constants';
import type {
  ActionResult,
  FindInPageResult,
  SecurityState,
  ShortcutCommand,
  TabState,
  TabsSnapshot,
  ViewportBounds,
} from '@shared/types';
import {
  getHostnameSafe,
  getInternalPageTitle,
  isBlockedScheme,
  isSafeNavigableUrl,
  parseInternalUrl,
  resolveOmniboxInput,
} from '@shared/urlParser';
import type { HistoryStore } from '../storage/historyStore';
import type { SettingsStore } from '../storage/settingsStore';
import type { RequestOwnerContext } from '../privacy/adBlocker';
import { COSMETIC_AD_CSS } from '../privacy/blocklist';

type VirtualHistoryEntry =
  | { kind: 'internal'; url: string }
  | { kind: 'web'; webIndex: number };

interface ManagedTab {
  id: string;
  view: WebContentsView | null;
  state: TabState;
  virtualHistory: VirtualHistoryEntry[];
  virtualCursor: number;
  pendingVirtualSync: boolean;
  blockedDomainSet: Set<string>;
}

interface ClosedTabRecord {
  url: string;
  title: string;
  pinned: boolean;
}

export interface TabManagerCallbacks {
  onTabsUpdated: (snapshot: TabsSnapshot) => void;
  onFindResult: (result: FindInPageResult) => void;
  onShortcutCommand: (cmd: ShortcutCommand) => void;
  onOpenPrivateWindow: () => void;
  onOpenNewWindow: () => void;
  onLockVault: () => void;
}

export class TabManager {
  private tabs: ManagedTab[] = [];
  private activeTabId: string | null = null;
  private attachedView: WebContentsView | null = null;
  private webContentsMap = new Map<number, ManagedTab>();
  private closedTabs: ClosedTabRecord[] = [];
  private viewportBounds: ViewportBounds = { x: 0, y: 84, width: 1200, height: 700 };
  private viewportVisible = true;
  private vaultBlocked = false;
  private backgroundHex = '#0F1115';
  private destroyed = false;

  constructor(
    private readonly win: BrowserWindow,
    private readonly session: Session,
    private readonly isPrivate: boolean,
    private readonly settingsStore: SettingsStore,
    private readonly historyStore: HistoryStore,
    private readonly callbacks: TabManagerCallbacks
  ) {}

  setThemeBackground(isDark: boolean): void {
    this.backgroundHex = isDark ? '#0F1115' : '#FFFFFF';
    for (const tab of this.tabs) {
      if (tab.view && !tab.view.webContents.isDestroyed()) {
        tab.view.setBackgroundColor(this.backgroundHex);
      }
    }
  }

  getSnapshot(): TabsSnapshot {
    return {
      tabs: this.tabs.map((t) => ({
        ...t.state,
        blockedDomains: [...t.state.blockedDomains],
        loadError: t.state.loadError ? { ...t.state.loadError } : null,
      })),
      activeTabId: this.activeTabId,
      canReopenClosedTab: this.closedTabs.length > 0,
    };
  }

  getTabById(tabId: string): TabState | null {
    const tab = this.tabs.find((t) => t.id === tabId);
    return tab ? { ...tab.state } : null;
  }

  resolveAdBlockOwner(webContentsId: number): RequestOwnerContext | null {
    const tab = this.webContentsMap.get(webContentsId);
    if (!tab) return null;
    return {
      pageHostname: getHostnameSafe(tab.state.url),
      onBlocked: (domain: string) => {
        tab.state.blockedCount += 1;
        if (!tab.blockedDomainSet.has(domain) && tab.blockedDomainSet.size < MAX_BLOCKED_DOMAINS_PER_TAB) {
          tab.blockedDomainSet.add(domain);
          tab.state.blockedDomains = Array.from(tab.blockedDomainSet);
        }
        this.emitSnapshot();
      },
    };
  }

  setViewportBounds(bounds: ViewportBounds): void {
    this.viewportBounds = {
      x: Math.max(0, Math.round(bounds.x)),
      y: Math.max(0, Math.round(bounds.y)),
      width: Math.max(0, Math.round(bounds.width)),
      height: Math.max(0, Math.round(bounds.height)),
    };
    this.syncActiveViewPresentation();
  }

  setViewportVisible(visible: boolean): void {
    this.viewportVisible = visible;
    this.syncActiveViewPresentation();
  }

  setVaultBlocked(blocked: boolean): void {
    this.vaultBlocked = blocked;
    this.syncActiveViewPresentation();
  }

  createTab(options?: { url?: string; active?: boolean; pinned?: boolean }): ActionResult<string> {
    const rawUrl = options?.url?.trim() || INTERNAL_URLS.newtab;
    const active = options?.active ?? true;
    const pinned = options?.pinned ?? false;

    const internalPage = parseInternalUrl(rawUrl);
    if (!internalPage && !isSafeNavigableUrl(rawUrl)) {
      return { ok: false, error: 'Unsupported or blocked URL scheme.' };
    }

    const id = randomUUID();
    const initialUrl = internalPage ? INTERNAL_URLS[internalPage] : rawUrl;

    const state: TabState = {
      id,
      title: internalPage ? getInternalPageTitle(internalPage) : initialUrl,
      url: initialUrl,
      favicon: null,
      isLoading: !internalPage,
      canGoBack: false,
      canGoForward: false,
      pinned,
      isAudible: false,
      isMuted: false,
      zoomFactor: this.getDefaultZoomFactor(),
      securityState: internalPage ? 'internal' : this.deriveSecurityState(initialUrl, null),
      certErrorMessage: null,
      blockedCount: 0,
      blockedDomains: [],
      isInternal: internalPage !== null,
      internalPage,
      loadError: null,
    };

    const tab: ManagedTab = {
      id,
      view: null,
      state,
      virtualHistory: internalPage ? [{ kind: 'internal', url: initialUrl }] : [],
      virtualCursor: internalPage ? 0 : -1,
      pendingVirtualSync: false,
      blockedDomainSet: new Set<string>(),
    };

    if (pinned) {
      const insertAt = this.tabs.filter((t) => t.state.pinned).length;
      this.tabs.splice(insertAt, 0, tab);
    } else {
      this.tabs.push(tab);
    }

    if (active || !this.activeTabId) {
      this.activeTabId = id;
    }

    if (!internalPage) {
      this.loadExternalUrl(tab, initialUrl, true);
    } else {
      this.syncActiveViewPresentation();
    }

    this.emitSnapshot();
    return { ok: true, data: id };
  }

  selectTab(tabId: string): void {
    const target = this.tabs.find((t) => t.id === tabId);
    if (!target) return;
    if (this.activeTabId === tabId) return;

    this.stopFindInPage();
    this.activeTabId = tabId;
    this.syncActiveViewPresentation();
    this.emitSnapshot();
  }

  selectNextTab(step = 1): void {
    if (this.tabs.length <= 1 || !this.activeTabId) return;
    const idx = this.tabs.findIndex((t) => t.id === this.activeTabId);
    if (idx === -1) return;
    const nextIdx = (idx + step + this.tabs.length) % this.tabs.length;
    this.selectTab(this.tabs[nextIdx].id);
  }

  selectTabByNumber(num: number): void {
    if (this.tabs.length === 0) return;
    if (num === 9) {
      this.selectTab(this.tabs[this.tabs.length - 1].id);
      return;
    }
    const index = num - 1;
    if (index >= 0 && index < this.tabs.length) {
      this.selectTab(this.tabs[index].id);
    }
  }

  closeTab(tabId: string): void {
    const idx = this.tabs.findIndex((t) => t.id === tabId);
    if (idx === -1) return;

    const [removed] = this.tabs.splice(idx, 1);

    // Save to reopen stack if it wasn't just an empty new tab
    if (removed.state.url !== INTERNAL_URLS.newtab) {
      this.closedTabs.unshift({
        url: removed.state.url,
        title: removed.state.title,
        pinned: removed.state.pinned,
      });
      if (this.closedTabs.length > MAX_CLOSED_TABS) {
        this.closedTabs.length = MAX_CLOSED_TABS;
      }
    }

    this.destroyTabView(removed);

    if (this.tabs.length === 0) {
      this.activeTabId = null;
      this.createTab({ url: INTERNAL_URLS.newtab, active: true });
      return;
    }

    if (this.activeTabId === tabId) {
      const nextIdx = Math.min(idx, this.tabs.length - 1);
      this.activeTabId = this.tabs[nextIdx].id;
    }

    this.syncActiveViewPresentation();
    this.emitSnapshot();
  }

  closeOtherTabs(keepTabId: string): void {
    const toClose = this.tabs.filter((t) => t.id !== keepTabId && !t.state.pinned);
    for (const tab of toClose) {
      this.closeTab(tab.id);
    }
    this.selectTab(keepTabId);
  }

  closeTabsToRight(tabId: string): void {
    const idx = this.tabs.findIndex((t) => t.id === tabId);
    if (idx === -1) return;
    const toClose = this.tabs.slice(idx + 1).filter((t) => !t.state.pinned);
    for (const tab of toClose) {
      this.closeTab(tab.id);
    }
  }

  duplicateTab(tabId: string): ActionResult<string> {
    const source = this.tabs.find((t) => t.id === tabId);
    if (!source) return { ok: false, error: 'Tab not found.' };
    return this.createTab({ url: source.state.url, active: true });
  }

  togglePinTab(tabId: string): void {
    const idx = this.tabs.findIndex((t) => t.id === tabId);
    if (idx === -1) return;

    const [tab] = this.tabs.splice(idx, 1);
    tab.state.pinned = !tab.state.pinned;

    const pinnedCount = this.tabs.filter((t) => t.state.pinned).length;
    this.tabs.splice(pinnedCount, 0, tab);

    this.emitSnapshot();
  }

  toggleMuteTab(tabId: string): void {
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab) return;
    const nextMuted = !tab.state.isMuted;
    tab.state.isMuted = nextMuted;
    if (tab.view && !tab.view.webContents.isDestroyed()) {
      tab.view.webContents.setAudioMuted(nextMuted);
    }
    this.emitSnapshot();
  }

  reorderTabs(fromIndex: number, toIndex: number): void {
    if (
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= this.tabs.length ||
      toIndex >= this.tabs.length ||
      fromIndex === toIndex
    ) {
      return;
    }

    const moving = this.tabs[fromIndex];
    const pinnedCount = this.tabs.filter((t) => t.state.pinned).length;

    // Keep pinned tabs strictly in the pinned prefix and unpinned tabs after it
    let clampedTo = toIndex;
    if (moving.state.pinned) {
      clampedTo = Math.min(toIndex, Math.max(0, pinnedCount - 1));
    } else {
      clampedTo = Math.max(toIndex, pinnedCount);
    }

    if (clampedTo === fromIndex) return;

    const [item] = this.tabs.splice(fromIndex, 1);
    this.tabs.splice(clampedTo, 0, item);
    this.emitSnapshot();
  }

  reopenClosedTab(): void {
    const record = this.closedTabs.shift();
    if (!record) return;
    this.createTab({ url: record.url, active: true, pinned: record.pinned });
  }

  navigate(rawInput: string, tabId?: string): ActionResult {
    const tab = this.resolveTab(tabId);
    if (!tab) return { ok: false, error: 'No active tab available.' };

    const settings = this.settingsStore.getAll();
    const resolved = resolveOmniboxInput(rawInput, settings.searchEngine);
    if (!resolved.ok) {
      return { ok: false, error: resolved.reason };
    }

    const internalPage = parseInternalUrl(resolved.url);
    if (internalPage) {
      this.navigateToInternalPage(tab, INTERNAL_URLS[internalPage], true);
      return { ok: true };
    }

    this.loadExternalUrl(tab, resolved.url, true);
    return { ok: true };
  }

  goHome(tabId?: string): void {
    const settings = this.settingsStore.getAll();
    const home = isSafeNavigableUrl(settings.homepageUrl)
      ? settings.homepageUrl
      : INTERNAL_URLS.newtab;
    this.navigate(home, tabId);
  }

  goBack(tabId?: string): void {
    const tab = this.resolveTab(tabId);
    if (!tab || tab.virtualCursor <= 0) return;

    const targetIndex = tab.virtualCursor - 1;
    this.travelToVirtualIndex(tab, targetIndex);
  }

  goForward(tabId?: string): void {
    const tab = this.resolveTab(tabId);
    if (!tab || tab.virtualCursor >= tab.virtualHistory.length - 1) return;

    const targetIndex = tab.virtualCursor + 1;
    this.travelToVirtualIndex(tab, targetIndex);
  }

  reloadOrStop(tabId?: string): void {
    const tab = this.resolveTab(tabId);
    if (!tab || tab.state.isInternal || !tab.view || tab.view.webContents.isDestroyed()) return;

    if (tab.state.isLoading) {
      tab.view.webContents.stop();
      tab.state.isLoading = false;
      this.emitSnapshot();
    } else {
      tab.state.loadError = null;
      tab.view.webContents.reload();
    }
  }

  setZoom(factor: number, tabId?: string): void {
    const tab = this.resolveTab(tabId);
    if (!tab) return;
    const clamped = Math.round(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, factor)) * 100) / 100;
    tab.state.zoomFactor = clamped;
    if (tab.view && !tab.view.webContents.isDestroyed()) {
      tab.view.webContents.setZoomFactor(clamped);
    }
    this.emitSnapshot();
  }

  zoomDelta(delta: number, tabId?: string): void {
    const tab = this.resolveTab(tabId);
    if (!tab) return;
    this.setZoom(tab.state.zoomFactor + delta, tab.id);
  }

  private getDefaultZoomFactor(): number {
    const pct = this.settingsStore.getAll().defaultZoomPercent;
    const clamped = Math.min(200, Math.max(50, Number.isFinite(pct) ? pct : 100));
    return Math.round(clamped) / 100;
  }

  resetZoom(tabId?: string): void {
    this.setZoom(this.getDefaultZoomFactor(), tabId);
  }

  toggleDevTools(tabId?: string): void {
    const tab = this.resolveTab(tabId);
    if (!tab || tab.state.isInternal || !tab.view || tab.view.webContents.isDestroyed()) return;

    const wc = tab.view.webContents;
    if (wc.isDevToolsOpened()) {
      wc.closeDevTools();
    } else {
      wc.openDevTools({ mode: 'detach' });
    }
  }

  findInPage(
    text: string,
    options?: { forward?: boolean; newSession?: boolean; matchCase?: boolean }
  ): void {
    const tab = this.resolveTab();
    if (!tab || tab.state.isInternal || !tab.view || tab.view.webContents.isDestroyed()) {
      this.callbacks.onFindResult({
        tabId: tab?.id ?? '',
        activeMatchOrdinal: 0,
        matches: 0,
        finalUpdate: true,
      });
      return;
    }

    const query = text.trim();
    if (!query) {
      tab.view.webContents.stopFindInPage('clearSelection');
      this.callbacks.onFindResult({
        tabId: tab.id,
        activeMatchOrdinal: 0,
        matches: 0,
        finalUpdate: true,
      });
      return;
    }

    // Electron's FindInPageOptions.findNext=true begins a new finding session; false steps through matches.
    tab.view.webContents.findInPage(query, {
      forward: options?.forward ?? true,
      findNext: options?.newSession ?? true,
      matchCase: options?.matchCase ?? false,
    });
  }

  stopFindInPage(): void {
    const tab = this.resolveTab();
    if (tab && tab.view && !tab.view.webContents.isDestroyed()) {
      tab.view.webContents.stopFindInPage('clearSelection');
    }
  }

  handleKeyboardShortcut(event: Event, input: Input): boolean {
    if (input.type !== 'keyDown') return false;
    if (this.vaultBlocked) return false;

    const isMac = process.platform === 'darwin';
    const mod = isMac ? input.meta : input.control;
    const key = input.key.toLowerCase();

    // Ctrl/Cmd + Shift + L -> Lock Encryption Vault immediately
    if (mod && input.shift && key === 'l') {
      event.preventDefault();
      this.callbacks.onLockVault();
      return true;
    }

    // F12 or Ctrl/Cmd+Shift+I -> DevTools for active tab
    if (input.key === 'F12' || (mod && input.shift && key === 'i')) {
      event.preventDefault();
      this.toggleDevTools();
      return true;
    }

    // F5 -> Reload
    if (input.key === 'F5') {
      event.preventDefault();
      this.reloadOrStop();
      return true;
    }

    // Alt+Left / Alt+Right (or Cmd+[/] on macOS) -> Back / Forward
    if ((!isMac && input.alt && input.key === 'ArrowLeft') || (isMac && input.meta && key === '[')) {
      event.preventDefault();
      this.goBack();
      return true;
    }
    if ((!isMac && input.alt && input.key === 'ArrowRight') || (isMac && input.meta && key === ']')) {
      event.preventDefault();
      this.goForward();
      return true;
    }

    if (input.key === 'Escape') {
      this.callbacks.onShortcutCommand('close-overlays');
      return false;
    }

    if (!mod) return false;

    // Ctrl/Cmd + Tab / Shift+Tab -> Cycle tabs
    if (input.key === 'Tab') {
      event.preventDefault();
      this.selectNextTab(input.shift ? -1 : 1);
      return true;
    }

    // Ctrl/Cmd + 1..9 -> Switch tab by index
    if (!input.shift && !input.alt && /^[1-9]$/.test(input.key)) {
      event.preventDefault();
      this.selectTabByNumber(Number(input.key));
      return true;
    }

    // Ctrl/Cmd + Shift + T -> Reopen closed tab
    if (input.shift && key === 't') {
      event.preventDefault();
      this.reopenClosedTab();
      return true;
    }

    // Ctrl/Cmd + Shift + N -> Private Window
    if (input.shift && key === 'n') {
      event.preventDefault();
      this.callbacks.onOpenPrivateWindow();
      return true;
    }

    // Ctrl/Cmd + N -> New Regular Window
    if (!input.shift && key === 'n') {
      event.preventDefault();
      this.callbacks.onOpenNewWindow();
      return true;
    }

    // Ctrl/Cmd + T -> New Tab
    if (!input.shift && key === 't') {
      event.preventDefault();
      this.createTab({ url: INTERNAL_URLS.newtab, active: true });
      this.focusChromeForCommand('focus-omnibox');
      return true;
    }

    // Ctrl/Cmd + W -> Close Tab
    if (!input.shift && key === 'w') {
      event.preventDefault();
      if (this.activeTabId) {
        this.closeTab(this.activeTabId);
      }
      return true;
    }

    // Ctrl/Cmd + L -> Focus Omnibox
    if (!input.shift && key === 'l') {
      event.preventDefault();
      this.focusChromeForCommand('focus-omnibox');
      return true;
    }

    // Ctrl/Cmd + F -> Find in Page
    if (!input.shift && key === 'f') {
      event.preventDefault();
      this.focusChromeForCommand('open-find');
      return true;
    }

    // Ctrl/Cmd + R -> Reload
    if (!input.shift && key === 'r') {
      event.preventDefault();
      this.reloadOrStop();
      return true;
    }

    // Ctrl/Cmd + B -> Toggle Sidebar
    if (!input.shift && key === 'b') {
      event.preventDefault();
      this.callbacks.onShortcutCommand('toggle-sidebar');
      return true;
    }

    // Zoom controls: Ctrl/Cmd +, -, 0
    if (key === '=' || key === '+') {
      event.preventDefault();
      this.zoomDelta(ZOOM_STEP);
      return true;
    }
    if (key === '-' || key === '_') {
      event.preventDefault();
      this.zoomDelta(-ZOOM_STEP);
      return true;
    }
    if (key === '0') {
      event.preventDefault();
      this.resetZoom();
      return true;
    }

    return false;
  }

  destroyAll(): void {
    this.destroyed = true;
    if (this.attachedView) {
      try {
        if (!this.win.isDestroyed()) {
          this.win.contentView.removeChildView(this.attachedView);
        }
      } catch {
        // Window already torn down
      }
      this.attachedView = null;
    }

    for (const tab of this.tabs) {
      this.destroyTabView(tab);
    }
    this.tabs = [];
    this.webContentsMap.clear();
  }

  private focusChromeForCommand(cmd: ShortcutCommand): void {
    if (!this.win.isDestroyed() && !this.win.webContents.isDestroyed()) {
      this.win.webContents.focus();
    }
    this.callbacks.onShortcutCommand(cmd);
  }

  private resolveTab(tabId?: string): ManagedTab | null {
    const targetId = tabId ?? this.activeTabId;
    if (!targetId) return null;
    return this.tabs.find((t) => t.id === targetId) ?? null;
  }

  private navigateToInternalPage(tab: ManagedTab, internalUrl: string, pushHistory: boolean): void {
    const page = parseInternalUrl(internalUrl) ?? 'newtab';
    tab.state.isInternal = true;
    tab.state.internalPage = page;
    tab.state.url = INTERNAL_URLS[page];
    tab.state.title = getInternalPageTitle(page);
    tab.state.favicon = null;
    tab.state.isLoading = false;
    tab.state.securityState = 'internal';
    tab.state.certErrorMessage = null;
    tab.state.loadError = null;
    tab.state.blockedCount = 0;
    tab.state.blockedDomains = [];
    tab.blockedDomainSet.clear();

    if (pushHistory) {
      const current = tab.virtualHistory[tab.virtualCursor];
      if (!current || current.kind !== 'internal' || current.url !== tab.state.url) {
        tab.virtualHistory = tab.virtualHistory.slice(0, tab.virtualCursor + 1);
        tab.virtualHistory.push({ kind: 'internal', url: tab.state.url });
        tab.virtualCursor = tab.virtualHistory.length - 1;
      }
    }

    this.updateNavCapabilities(tab);
    this.syncActiveViewPresentation();
    this.emitSnapshot();
  }

  private loadExternalUrl(tab: ManagedTab, url: string, resetBlockStats: boolean): void {
    const view = this.ensureTabView(tab);

    tab.state.isInternal = false;
    tab.state.internalPage = null;
    tab.state.url = url;
    tab.state.isLoading = true;
    tab.state.loadError = null;
    tab.state.certErrorMessage = null;
    tab.state.securityState = this.deriveSecurityState(url, null);

    if (resetBlockStats) {
      tab.state.blockedCount = 0;
      tab.state.blockedDomains = [];
      tab.blockedDomainSet.clear();
    }

    this.syncActiveViewPresentation();
    this.emitSnapshot();

    void view.webContents.loadURL(url).catch((err: unknown) => {
      // Ignore ERR_ABORTED which occurs normally during rapid navigations
      const code = typeof err === 'object' && err !== null && 'errno' in err ? Number((err as { errno: unknown }).errno) : 0;
      if (code === -3) return;
    });
  }

  private travelToVirtualIndex(tab: ManagedTab, targetIndex: number): void {
    const entry = tab.virtualHistory[targetIndex];
    if (!entry) return;

    tab.virtualCursor = targetIndex;
    if (entry.kind === 'internal') {
      this.navigateToInternalPage(tab, entry.url, false);
      return;
    }

    const view = this.ensureTabView(tab);
    tab.state.isInternal = false;
    tab.state.internalPage = null;
    tab.state.loadError = null;
    this.syncActiveViewPresentation();

    const navHistory = view.webContents.navigationHistory;
    if (navHistory.getActiveIndex() !== entry.webIndex) {
      tab.pendingVirtualSync = true;
      navHistory.goToIndex(entry.webIndex);
    } else {
      const currentUrl = view.webContents.getURL();
      if (currentUrl) {
        tab.state.url = currentUrl;
        tab.state.title = view.webContents.getTitle() || currentUrl;
        tab.state.securityState = this.deriveSecurityState(currentUrl, tab.state.certErrorMessage);
      }
    }

    this.updateNavCapabilities(tab);
    this.emitSnapshot();
  }

  private ensureTabView(tab: ManagedTab): WebContentsView {
    if (tab.view && !tab.view.webContents.isDestroyed()) {
      return tab.view;
    }

    const webTabPreload = path.resolve(__dirname, '../preload/webTab.cjs');
    const view = new WebContentsView({
      webPreferences: {
        session: this.session,
        preload: webTabPreload,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        allowRunningInsecureContent: false,
        navigateOnDragDrop: false,
        spellcheck: true,
      },
    });

    view.setBackgroundColor(this.backgroundHex);
    tab.view = view;

    const wc = view.webContents;
    wc.setUserAgent(this.session.getUserAgent());
    this.webContentsMap.set(wc.id, tab);

    // Security: Intercept window.open / target="_blank" and open cleanly in a managed tab
    wc.setWindowOpenHandler(({ url, disposition }) => {
      if (isSafeNavigableUrl(url)) {
        const openInBackground = disposition === 'background-tab';
        this.createTab({ url, active: !openInBackground });
      }
      return { action: 'deny' };
    });

    // Security: Block file:// and disallowed protocol navigations from web content
    wc.on('will-navigate', (event, navUrl) => {
      if (isBlockedScheme(navUrl) || !isSafeNavigableUrl(navUrl)) {
        event.preventDefault();
      }
    });

    wc.on('will-redirect', (event, redirectUrl) => {
      if (isBlockedScheme(redirectUrl) || !isSafeNavigableUrl(redirectUrl)) {
        event.preventDefault();
      }
    });

    // Keyboard shortcuts while web content has OS focus
    wc.on('before-input-event', (event, input) => {
      this.handleKeyboardShortcut(event, input);
    });

    // Cosmetic ad blocking: collapse ad slots & sponsored widgets when Shield is active
    wc.on('dom-ready', () => {
      if (tab.state.isInternal) return;
      const settings = this.settingsStore.getAll();
      if (!settings.adBlockerEnabled) return;
      const host = getHostnameSafe(wc.getURL());
      if (host && settings.adBlockerAllowlist.includes(host)) return;
      void wc.insertCSS(COSMETIC_AD_CSS).catch(() => {});
    });

    wc.on('did-start-loading', () => {
      if (tab.state.isInternal) return;
      tab.state.isLoading = true;
      this.emitSnapshot();
    });

    wc.on('did-stop-loading', () => {
      if (tab.state.isInternal) return;
      tab.state.isLoading = false;
      this.updateNavCapabilities(tab);
      this.emitSnapshot();
    });

    wc.on('did-start-navigation', (_event, url, isInPlace, isMainFrame) => {
      if (!isMainFrame || tab.state.isInternal) return;
      if (!isInPlace) {
        tab.state.blockedCount = 0;
        tab.state.blockedDomains = [];
        tab.blockedDomainSet.clear();
        tab.state.certErrorMessage = null;
        tab.state.loadError = null;
      }
      if (isSafeNavigableUrl(url)) {
        tab.state.url = url;
        tab.state.securityState = this.deriveSecurityState(url, tab.state.certErrorMessage);
      }
      this.emitSnapshot();
    });

    wc.on('did-navigate', (_event, url) => {
      if (tab.state.isInternal) return;
      tab.state.url = url;
      tab.state.securityState = this.deriveSecurityState(url, tab.state.certErrorMessage);
      tab.state.zoomFactor = Math.round(wc.getZoomFactor() * 100) / 100;

      const webIndex = wc.navigationHistory.getActiveIndex();
      if (tab.pendingVirtualSync) {
        tab.pendingVirtualSync = false;
      } else {
        const currentEntry = tab.virtualHistory[tab.virtualCursor];
        if (!currentEntry || currentEntry.kind !== 'web' || currentEntry.webIndex !== webIndex) {
          tab.virtualHistory = tab.virtualHistory.slice(0, tab.virtualCursor + 1);
          tab.virtualHistory.push({ kind: 'web', webIndex });
          tab.virtualCursor = tab.virtualHistory.length - 1;
        }
      }

      if (!this.isPrivate) {
        this.historyStore.recordVisit({
          url,
          title: wc.getTitle() || url,
          favicon: tab.state.favicon,
        });
      }

      this.updateNavCapabilities(tab);
      this.emitSnapshot();
    });

    wc.on('did-navigate-in-page', (_event, url, isMainFrame) => {
      if (!isMainFrame || tab.state.isInternal) return;
      tab.state.url = url;
      tab.state.securityState = this.deriveSecurityState(url, tab.state.certErrorMessage);
      const webIndex = wc.navigationHistory.getActiveIndex();
      const currentEntry = tab.virtualHistory[tab.virtualCursor];
      if (!currentEntry || currentEntry.kind !== 'web' || currentEntry.webIndex !== webIndex) {
        tab.virtualHistory = tab.virtualHistory.slice(0, tab.virtualCursor + 1);
        tab.virtualHistory.push({ kind: 'web', webIndex });
        tab.virtualCursor = tab.virtualHistory.length - 1;
      }
      this.updateNavCapabilities(tab);
      this.emitSnapshot();
    });

    wc.on('page-title-updated', (_event, title) => {
      if (tab.state.isInternal) return;
      tab.state.title = title || tab.state.url;
      if (!this.isPrivate && tab.state.url) {
        this.historyStore.updateLatestMetadata(tab.state.url, { title: tab.state.title });
      }
      this.emitSnapshot();
    });

    wc.on('page-favicon-updated', (_event, favicons) => {
      if (tab.state.isInternal) return;
      const favicon = favicons[0] ?? null;
      tab.state.favicon = favicon;
      if (!this.isPrivate && tab.state.url && favicon) {
        this.historyStore.updateLatestMetadata(tab.state.url, { favicon });
      }
      this.emitSnapshot();
    });

    wc.on('media-started-playing', () => {
      tab.state.isAudible = true;
      this.emitSnapshot();
    });

    wc.on('media-paused', () => {
      tab.state.isAudible = wc.isCurrentlyAudible();
      this.emitSnapshot();
    });

    wc.on('audio-state-changed', (event) => {
      tab.state.isAudible = event.audible;
      this.emitSnapshot();
    });

    wc.on('certificate-error', (event, _url, error, _cert, callback) => {
      // Fail-closed TLS validation; surface warning in omnibox security state
      event.preventDefault();
      tab.state.certErrorMessage = error || 'Invalid TLS certificate';
      tab.state.securityState = 'cert-error';
      callback(false);
      this.emitSnapshot();
    });

    wc.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
      if (!isMainFrame || errorCode === -3) return;
      tab.state.isLoading = false;
      tab.state.loadError = {
        code: errorCode,
        description: errorDescription,
        validatedURL,
      };
      this.emitSnapshot();
    });

    wc.on('found-in-page', (_event, result) => {
      this.callbacks.onFindResult({
        tabId: tab.id,
        activeMatchOrdinal: result.activeMatchOrdinal,
        matches: result.matches,
        finalUpdate: result.finalUpdate,
      });
    });

    wc.on('context-menu', (_event, params) => {
      const template: MenuItemConstructorOptions[] = [];

      if (params.linkURL && isSafeNavigableUrl(params.linkURL)) {
        template.push(
          {
            label: 'Open link in new tab',
            click: () => this.createTab({ url: params.linkURL, active: false }),
          },
          {
            label: 'Copy link address',
            click: () => clipboard.writeText(params.linkURL),
          },
          { type: 'separator' }
        );
      }

      if (params.mediaType === 'image' && params.srcURL) {
        template.push(
          {
            label: 'Open image in new tab',
            click: () => {
              if (isSafeNavigableUrl(params.srcURL)) {
                this.createTab({ url: params.srcURL, active: true });
              }
            },
          },
          {
            label: 'Save image as...',
            click: () => wc.downloadURL(params.srcURL),
          },
          {
            label: 'Copy image address',
            click: () => clipboard.writeText(params.srcURL),
          },
          { type: 'separator' }
        );
      }

      const sel = params.selectionText?.trim();
      if (sel) {
        const engine =
          SEARCH_ENGINES[this.settingsStore.getAll().searchEngine] ?? SEARCH_ENGINES.duckduckgo;
        const preview = sel.length > 32 ? `${sel.slice(0, 32)}…` : sel;
        template.push(
          { role: 'copy' },
          {
            label: `Search ${engine.name} for "${preview}"`,
            click: () => {
              const url = engine.searchUrlTemplate.replace('%s', encodeURIComponent(sel));
              this.createTab({ url, active: true });
            },
          },
          { type: 'separator' }
        );
      }

      if (params.isEditable) {
        template.push(
          { role: 'cut' },
          { role: 'copy' },
          { role: 'paste' },
          { role: 'selectAll' },
          { type: 'separator' }
        );
      }

      template.push(
        {
          label: 'Back',
          enabled: tab.state.canGoBack,
          click: () => this.goBack(tab.id),
        },
        {
          label: 'Forward',
          enabled: tab.state.canGoForward,
          click: () => this.goForward(tab.id),
        },
        {
          label: 'Reload',
          click: () => this.reloadOrStop(tab.id),
        },
        { type: 'separator' },
        {
          label: 'Inspect Element',
          click: () => wc.inspectElement(params.x, params.y),
        }
      );

      Menu.buildFromTemplate(template).popup({ window: this.win });
    });

    wc.setAudioMuted(tab.state.isMuted);
    wc.setZoomFactor(tab.state.zoomFactor);

    return view;
  }

  private destroyTabView(tab: ManagedTab): void {
    if (!tab.view) return;
    const view = tab.view;
    tab.view = null;

    if (this.attachedView === view) {
      try {
        if (!this.win.isDestroyed()) {
          this.win.contentView.removeChildView(view);
        }
      } catch {
        // Ignore if window already closed
      }
      this.attachedView = null;
    }

    if (!view.webContents.isDestroyed()) {
      this.webContentsMap.delete(view.webContents.id);
      try {
        view.webContents.close({ waitForBeforeUnload: false });
      } catch {
        // Ignore teardown race
      }
    }
  }

  private syncActiveViewPresentation(): void {
    if (this.destroyed || this.win.isDestroyed()) return;

    const activeTab = this.resolveTab();
    const shouldShowView =
      !this.vaultBlocked &&
      this.viewportVisible &&
      activeTab !== null &&
      !activeTab.state.isInternal &&
      activeTab.view !== null &&
      !activeTab.view.webContents.isDestroyed() &&
      this.viewportBounds.width > 0 &&
      this.viewportBounds.height > 0;

    const desiredView = shouldShowView ? activeTab.view : null;

    if (this.attachedView && this.attachedView !== desiredView) {
      try {
        this.win.contentView.removeChildView(this.attachedView);
      } catch {
        // Ignore detach race
      }
      this.attachedView = null;
    }

    if (desiredView) {
      if (this.attachedView !== desiredView) {
        this.win.contentView.addChildView(desiredView);
        this.attachedView = desiredView;
      }
      desiredView.setBounds(this.viewportBounds);
      desiredView.setVisible(true);
    }
  }

  private updateNavCapabilities(tab: ManagedTab): void {
    tab.state.canGoBack = tab.virtualCursor > 0;
    tab.state.canGoForward = tab.virtualCursor < tab.virtualHistory.length - 1;
  }

  private deriveSecurityState(url: string, certError: string | null): SecurityState {
    if (parseInternalUrl(url)) return 'internal';
    if (certError) return 'cert-error';
    try {
      const parsed = new URL(url);
      return parsed.protocol === 'https:' ? 'secure' : 'insecure';
    } catch {
      return 'insecure';
    }
  }

  async autofillCredentials(
    username: string,
    password: string
  ): Promise<{ ok: boolean; error?: string }> {
    const target =
      this.tabs.find((t) => t.state.id === this.activeTabId && !t.state.isInternal && t.view) ??
      this.tabs.find((t) => !t.state.isInternal && t.view);
    if (!target || !target.view || target.view.webContents.isDestroyed()) {
      return { ok: false, error: 'Open a website login page in a tab first to autofill.' };
    }
    const payload = JSON.stringify({ username, password });
    try {
      const filled = await target.view.webContents.executeJavaScript(`(() => {
        const creds = ${payload};
        const setVal = (el, val) => {
          const proto = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value');
          if (proto && proto.set) proto.set.call(el, val);
          else el.value = val;
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
        };
        const isVisible = (el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
        };
        const inputs = Array.from(document.querySelectorAll('input')).filter(isVisible);
        const passInput = inputs.find((i) => i.type === 'password');
        let userInput = null;
        if (passInput) {
          const idx = inputs.indexOf(passInput);
          for (let j = idx - 1; j >= 0; j--) {
            const t = (inputs[j].type || 'text').toLowerCase();
            if (t === 'email' || t === 'text' || t === 'tel') {
              userInput = inputs[j];
              break;
            }
          }
          setVal(passInput, creds.password);
        } else {
          userInput = inputs.find((i) => {
            const t = (i.type || 'text').toLowerCase();
            return t === 'email' || (t === 'text' && /user|email|login/i.test(i.name + i.id + i.autocomplete));
          });
        }
        if (userInput) setVal(userInput, creds.username);
        return Boolean(passInput || userInput);
      })()`, true);
      if (!filled) {
        return { ok: false, error: 'No visible login fields found on the open web tab.' };
      }
      return { ok: true };
    } catch {
      return { ok: false, error: 'Could not autofill the active page.' };
    }
  }

  private emitSnapshot(): void {
    if (this.destroyed) return;
    this.callbacks.onTabsUpdated(this.getSnapshot());
  }
}
