import React from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Download,
  EyeOff,
  Globe,
  Home,
  KeyRound,
  Loader2,
  Lock,
  MoreHorizontal,
  RotateCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { INTERNAL_URLS } from '@shared/constants';
import { selectActiveTab, useBrowserStore } from '../store/useBrowserStore';
import { Omnibox, OmniboxSuggestionsTray, useOmniboxController } from './Omnibox';

export const Toolbar: React.FC = () => {
  const activeTab = useBrowserStore(selectActiveTab);
  const downloads = useBrowserStore((s) => s.downloads);
  const vault = useBrowserStore((s) => s.vault);
  const vpn = useBrowserStore((s) => s.vpn);
  const activePanel = useBrowserStore((s) => s.activePanel);
  const togglePanel = useBrowserStore((s) => s.togglePanel);

  const omnibox = useOmniboxController();

  const activeDownloadsCount = downloads.filter(
    (d) => d.state === 'progressing' || d.state === 'paused'
  ).length;

  return (
    <div className="relative flex w-full shrink-0 flex-col">
      <div className="relative flex h-11 w-full items-center gap-1.5 border-b border-chrome-border bg-chrome-bg px-2.5">
        {activeTab?.isLoading && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] overflow-hidden bg-chrome-accent/20">
            <div className="h-full w-1/3 animate-pulse bg-chrome-accent transition-all duration-300" />
          </div>
        )}
        {/* Navigation Controls */}
        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            disabled={!activeTab?.canGoBack}
            onClick={() => void window.browserAPI.tabs.goBack()}
            title="Back (Alt+Left)"
            aria-label="Go back"
            className="flex h-7 w-7 items-center justify-center rounded-md text-chrome-text hover:bg-chrome-hover disabled:opacity-30 disabled:pointer-events-none transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            disabled={!activeTab?.canGoForward}
            onClick={() => void window.browserAPI.tabs.goForward()}
            title="Forward (Alt+Right)"
            aria-label="Go forward"
            className="flex h-7 w-7 items-center justify-center rounded-md text-chrome-text hover:bg-chrome-hover disabled:opacity-30 disabled:pointer-events-none transition-colors"
          >
            <ArrowRight className="h-4 w-4" />
          </button>
          <button
            type="button"
            disabled={!activeTab || activeTab.isInternal}
            onClick={() => void window.browserAPI.tabs.reloadOrStop()}
            title={activeTab?.isLoading ? 'Stop loading (Esc)' : 'Reload (Ctrl+R)'}
            aria-label={activeTab?.isLoading ? 'Stop loading' : 'Reload page'}
            className="flex h-7 w-7 items-center justify-center rounded-md text-chrome-text hover:bg-chrome-hover disabled:opacity-30 disabled:pointer-events-none transition-colors"
          >
            {activeTab?.isLoading ? (
              <X className="h-4 w-4" />
            ) : (
              <RotateCw className="h-3.5 w-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={() => void window.browserAPI.tabs.goHome()}
            title="Home"
            aria-label="Go home"
            className="flex h-7 w-7 items-center justify-center rounded-md text-chrome-muted hover:bg-chrome-hover hover:text-chrome-text transition-colors"
          >
            <Home className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Omnibox */}
        <Omnibox controller={omnibox} />

        {/* Right utility buttons */}
        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            onClick={() => togglePanel('vpn')}
            title={
              vpn.killSwitchBlocking
                ? 'SCRY VPN Kill Switch Active — Traffic Blocked'
                : vpn.state === 'connected'
                  ? `SCRY VPN Connected${vpn.exitIp ? ` (${vpn.exitIp})` : ''}`
                  : vpn.state === 'connecting'
                    ? `SCRY VPN Connecting (${vpn.bootstrapProgress}%)`
                    : 'SCRY VPN (Off) — Click to enable free Tor routing'
            }
            aria-label="SCRY VPN"
            className={[
              'flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-semibold transition-colors',
              vpn.killSwitchBlocking
                ? 'bg-red-500/15 text-red-400 hover:bg-red-500/25'
                : activePanel === 'vpn'
                  ? 'bg-emerald-500/15 text-emerald-400'
                  : vpn.state === 'connected'
                    ? 'bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25'
                    : vpn.state === 'connecting'
                      ? 'bg-amber-500/15 text-amber-400 hover:bg-amber-500/25'
                      : 'text-chrome-muted hover:bg-chrome-hover hover:text-chrome-text',
            ].join(' ')}
          >
            {vpn.state === 'connecting' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Globe className="h-3.5 w-3.5" />
            )}
            <span>VPN</span>
            {vpn.killSwitchBlocking ? (
              <span className="h-1.5 w-1.5 rounded-full bg-red-500" />
            ) : vpn.state === 'connected' ? (
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            ) : null}
          </button>

          <button
            type="button"
            onClick={() => void window.browserAPI.tabs.create({ url: INTERNAL_URLS.vault })}
            title={
              vault.configured
                ? 'Encryption Suite (ARX-512 Cascade Active)'
                : 'Set up Encryption Suite (Passcode / USB Key)'
            }
            aria-label="Encryption Suite"
            className={[
              'flex h-7 w-7 items-center justify-center rounded-md transition-colors',
              vault.configured
                ? 'text-emerald-400 hover:bg-chrome-hover'
                : 'text-chrome-muted hover:bg-chrome-hover hover:text-chrome-text',
            ].join(' ')}
          >
            {vault.configured ? (
              <ShieldCheck className="h-3.5 w-3.5" />
            ) : (
              <KeyRound className="h-3.5 w-3.5" />
            )}
          </button>

          {vault.configured && (
            <button
              type="button"
              onClick={() => void window.browserAPI.vault.lock()}
              title="Lock SCRY (Ctrl+Shift+L)"
              aria-label="Lock browser"
              className="flex h-7 w-7 items-center justify-center rounded-md text-chrome-muted hover:bg-chrome-hover hover:text-chrome-accent transition-colors"
            >
              <Lock className="h-3.5 w-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={() => togglePanel('downloads')}
            title="Downloads"
            aria-label="Downloads"
            className={[
              'relative flex h-7 w-7 items-center justify-center rounded-md transition-colors',
              activePanel === 'downloads'
                ? 'bg-chrome-accent-soft text-chrome-accent'
                : 'text-chrome-muted hover:bg-chrome-hover hover:text-chrome-text',
            ].join(' ')}
          >
            <Download className="h-3.5 w-3.5" />
            {activeDownloadsCount > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-3.5 min-w-[14px] items-center justify-center rounded-full bg-chrome-accent px-1 text-[9px] font-bold text-white">
                {activeDownloadsCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => void window.browserAPI.window.openPrivateWindow()}
            title="New Private Window (Ctrl+Shift+N)"
            aria-label="New Private Window"
            className="flex h-7 w-7 items-center justify-center rounded-md text-chrome-muted hover:bg-chrome-hover hover:text-chrome-text transition-colors"
          >
            <EyeOff className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => togglePanel('menu')}
            title="SCRY Menu"
            aria-label="Open browser menu"
            className={[
              'flex h-7 w-7 items-center justify-center rounded-md transition-colors',
              activePanel === 'menu'
                ? 'bg-chrome-accent-soft text-chrome-accent'
                : 'text-chrome-muted hover:bg-chrome-hover hover:text-chrome-text',
            ].join(' ')}
          >
            <MoreHorizontal className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* In-flow autocomplete tray: smoothly shifts WebContentsView down with zero overlap */}
      <OmniboxSuggestionsTray controller={omnibox} />
    </div>
  );
};
