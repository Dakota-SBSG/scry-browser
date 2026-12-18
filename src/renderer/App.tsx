import React, { useCallback, useEffect, useRef } from 'react';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';
import { BookmarksBar } from './components/BookmarksBar';
import { DeadManWarningBanner } from './components/DeadManSwitchControl';
import { DownloadsPanel } from './components/DownloadsPanel';
import { FindBar } from './components/FindBar';
import { MenuPanel } from './components/MenuPanel';
import { ShieldPanel } from './components/ShieldPanel';
import { VpnPanel } from './components/VpnPanel';
import { TabBar } from './components/TabBar';
import { Toolbar } from './components/Toolbar';
import { VaultGate } from './components/VaultGate';
import { VerticalSidebar } from './components/VerticalSidebar';
import { BookmarksPage } from './pages/BookmarksPage';
import { HistoryPage } from './pages/HistoryPage';
import { NewTabPage } from './pages/NewTabPage';
import { SettingsPage } from './pages/SettingsPage';
import { VaultPage } from './pages/VaultPage';
import { selectActiveTab, useBrowserStore } from './store/useBrowserStore';

export const App: React.FC = () => {
  const initialized = useBrowserStore((s) => s.initialized);
  const initialize = useBrowserStore((s) => s.initialize);
  const windowMeta = useBrowserStore((s) => s.windowMeta);
  const settings = useBrowserStore((s) => s.settings);
  const vault = useBrowserStore((s) => s.vault);
  const deadMan = useBrowserStore((s) => s.deadMan);
  const pendingRecoveryKey = useBrowserStore((s) => s.pendingRecoveryKey);
  const activeTab = useBrowserStore(selectActiveTab);
  const activePanel = useBrowserStore((s) => s.activePanel);
  const sidebarCollapsed = useBrowserStore((s) => s.sidebarCollapsed);
  const findBarOpen = useBrowserStore((s) => s.findBarOpen);
  const omniboxDropdownOpen = useBrowserStore((s) => s.omniboxDropdownOpen);
  const toast = useBrowserStore((s) => s.toast);
  const clearToast = useBrowserStore((s) => s.clearToast);
  const pendingPermission = useBrowserStore((s) => s.pendingPermission);
  const respondToPermission = useBrowserStore((s) => s.respondToPermission);
  const pendingSavePassword = useBrowserStore((s) => s.pendingSavePassword);
  const respondToSavePassword = useBrowserStore((s) => s.respondToSavePassword);

  const viewportRef = useRef<HTMLDivElement>(null);

  // Hydrate initial Main Process state & subscribe to IPC push events
  useEffect(() => {
    const cleanup = initialize();
    return cleanup;
  }, [initialize]);

  // Synchronize root HTML theme classes (dark / light / system + private accent)
  useEffect(() => {
    const root = document.documentElement;
    const resolvedDark =
      settings.theme === 'dark' ||
      (settings.theme === 'system' && windowMeta.nativeTheme === 'dark');

    root.classList.toggle('dark', resolvedDark);
    root.classList.toggle('light', !resolvedDark);
    root.classList.toggle('aether-private', windowMeta.isPrivate);
  }, [settings.theme, windowMeta.nativeTheme, windowMeta.isPrivate]);

  // Report exact content viewport bounds to Main Process WebContentsView
  const syncViewportBounds = useCallback(() => {
    const el = viewportRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    void window.browserAPI.viewport.setBounds({
      x: Math.round(rect.left),
      y: Math.round(rect.top),
      width: Math.max(0, Math.round(rect.width)),
      height: Math.max(0, Math.round(rect.height)),
    });
  }, []);

  const showVaultGate =
    initialized && (vault.setupRequired || vault.locked || pendingRecoveryKey !== null);

  useEffect(() => {
    if (showVaultGate) return;
    const el = viewportRef.current;
    if (!el) return;

    syncViewportBounds();

    const observer = new ResizeObserver(() => {
      syncViewportBounds();
    });
    observer.observe(el);

    const onWindowResize = () => syncViewportBounds();
    window.addEventListener('resize', onWindowResize);

    return () => {
      observer.disconnect();
      window.removeEventListener('resize', onWindowResize);
    };
  }, [syncViewportBounds, showVaultGate]);

  // Report user activity (throttled) to reset idle auto-lock & activity-mode Dead Man's Switch
  useEffect(() => {
    const trackVault = vault.configured && !vault.locked;
    const trackDeadMan = deadMan.enabled && deadMan.checkInMode === 'activity' && !vault.locked;
    if (!trackVault && !trackDeadMan) return;
    let lastSent = 0;
    const throttleMs = trackDeadMan ? 5_000 : 30_000;
    const notify = () => {
      const now = Date.now();
      if (now - lastSent < throttleMs) return;
      lastSent = now;
      void window.browserAPI.vault.reportActivity();
    };
    window.addEventListener('pointerdown', notify, { passive: true });
    window.addEventListener('keydown', notify, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', notify);
      window.removeEventListener('keydown', notify);
    };
  }, [vault.configured, vault.locked, deadMan.enabled, deadMan.checkInMode]);

  // Re-sync immediately after layout-affecting chrome transitions settle
  useEffect(() => {
    if (showVaultGate) return;
    const raf = requestAnimationFrame(() => syncViewportBounds());
    const timer = window.setTimeout(() => syncViewportBounds(), 180);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [
    showVaultGate,
    settings.layoutMode,
    settings.showBookmarksBar,
    sidebarCollapsed,
    findBarOpen,
    activePanel,
    omniboxDropdownOpen,
    toast,
    pendingPermission,
    pendingSavePassword,
    deadMan.enabled,
    syncViewportBounds,
  ]);

  if (showVaultGate) {
    return <VaultGate />;
  }

  const renderInternalPage = () => {
    if (!activeTab?.isInternal) return null;
    switch (activeTab.internalPage) {
      case 'history':
        return <HistoryPage />;
      case 'bookmarks':
        return <BookmarksPage />;
      case 'settings':
        return <SettingsPage />;
      case 'vault':
        return <VaultPage />;
      case 'newtab':
      default:
        return <NewTabPage />;
    }
  };

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-chrome-bg text-chrome-text">
      {/* Frameless Top Title / Tab Bar */}
      <TabBar />

      {/* Main Horizontal Workspace: optional Vertical Sidebar + Central Chrome/Viewport + optional Side Panel */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {settings.layoutMode === 'vertical' && <VerticalSidebar />}

        {/* Center Column: Toolbar + Bookmarks Bar + Find Bar + Toast + Content Viewport */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <Toolbar />
          <BookmarksBar />
          <FindBar />
          <DeadManWarningBanner />

          {/* In-flow per-site permission prompt banner (shifts WebContentsView down cleanly) */}
          {pendingPermission && (
            <div
              role="alertdialog"
              aria-label="Site permission request"
              className="flex h-10 w-full shrink-0 items-center justify-between gap-3 border-b border-amber-500/30 bg-amber-500/10 px-4 text-xs text-chrome-text"
            >
              <div className="flex min-w-0 items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 text-amber-400" />
                <span className="truncate">
                  <strong className="font-mono text-chrome-text">{pendingPermission.origin}</strong>{' '}
                  wants to access your{' '}
                  <strong className="text-amber-300">{pendingPermission.label}</strong>
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void respondToPermission('allow-once')}
                  className="rounded-md bg-emerald-500/20 border border-emerald-500/40 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/30 transition-colors"
                >
                  Allow once
                </button>
                <button
                  type="button"
                  onClick={() => void respondToPermission('allow-always')}
                  className="rounded-md bg-chrome-surface border border-chrome-border px-2.5 py-1 text-[11px] font-medium text-chrome-text hover:bg-chrome-hover transition-colors"
                >
                  Always allow
                </button>
                <button
                  type="button"
                  onClick={() => void respondToPermission('deny-always')}
                  className="rounded-md bg-red-500/15 border border-red-500/35 px-2.5 py-1 text-[11px] font-semibold text-red-300 hover:bg-red-500/25 transition-colors"
                >
                  Block
                </button>
              </div>
            </div>
          )}

          {/* In-flow save-password prompt banner (shifts WebContentsView down cleanly) */}
          {pendingSavePassword && (
            <div
              role="alertdialog"
              aria-label="Save password prompt"
              className="flex h-10 w-full shrink-0 items-center justify-between gap-3 border-b border-chrome-accent/30 bg-chrome-accent-soft/60 px-4 text-xs text-chrome-text"
            >
              <div className="flex min-w-0 items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-chrome-accent" />
                <span className="truncate">
                  Save login for{' '}
                  <strong className="font-mono text-chrome-text">{pendingSavePassword.site}</strong>{' '}
                  (<span className="font-mono">{pendingSavePassword.username}</span>) to your
                  encrypted Vault?
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void respondToSavePassword(true)}
                  className="rounded-md bg-chrome-accent px-2.5 py-1 text-[11px] font-semibold text-white hover:opacity-90 transition-opacity"
                >
                  Save to Vault
                </button>
                <button
                  type="button"
                  onClick={() => void respondToSavePassword(false)}
                  className="rounded-md border border-chrome-border bg-chrome-surface px-2.5 py-1 text-[11px] font-medium text-chrome-muted hover:text-chrome-text transition-colors"
                >
                  Not now
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void respondToSavePassword(false);
                    void useBrowserStore.getState().updateSettings({ askToSavePasswords: false });
                    useBrowserStore
                      .getState()
                      .showToast('Disabled save-password prompts (re-enable anytime in Settings).');
                  }}
                  className="rounded-md border border-chrome-border bg-chrome-bg px-2.5 py-1 text-[11px] font-medium text-chrome-muted hover:text-red-300 transition-colors"
                >
                  Never ask
                </button>
              </div>
            </div>
          )}

          {/* In-flow toast notice so it never gets occluded behind WebContentsView */}
          {toast && (
            <div
              role="status"
              className={[
                'flex h-9 w-full shrink-0 items-center justify-between gap-2 border-b px-4 text-xs',
                toast.tone === 'error'
                  ? 'border-red-500/30 bg-red-500/15 text-red-300'
                  : 'border-chrome-accent/30 bg-chrome-accent-soft text-chrome-text',
              ].join(' ')}
            >
              <div className="flex items-center gap-2 min-w-0">
                {toast.tone === 'error' ? (
                  <AlertCircle className="h-3.5 w-3.5 shrink-0 text-red-400" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-chrome-accent" />
                )}
                <span className="truncate">{toast.text}</span>
              </div>
              <button
                type="button"
                onClick={clearToast}
                aria-label="Dismiss notification"
                className="flex h-5 w-5 items-center justify-center rounded hover:bg-chrome-hover"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Viewport Slot: Internal React pages render here; external pages render in Main WebContentsView positioned exactly over this rect */}
          <main
            ref={viewportRef}
            className="relative min-h-0 flex-1 overflow-hidden bg-chrome-bg"
          >
            {renderInternalPage()}
          </main>
        </div>

        {/* Right Docked Side Panels (reflow viewport cleanly with zero WebContentsView overlap) */}
        {activePanel === 'shield' && <ShieldPanel />}
        {activePanel === 'vpn' && <VpnPanel />}
        {activePanel === 'downloads' && <DownloadsPanel />}
        {activePanel === 'menu' && <MenuPanel />}
      </div>
    </div>
  );
};
