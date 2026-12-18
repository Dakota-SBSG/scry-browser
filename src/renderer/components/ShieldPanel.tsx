import React from 'react';
import { CheckCircle2, Trash2, X } from 'lucide-react';
import { INTERNAL_URLS } from '@shared/constants';
import { getHostnameSafe } from '@shared/urlParser';
import { selectActiveTab, useBrowserStore } from '../store/useBrowserStore';
import { EyePokersIcon } from './EyePokersIcon';

export const ShieldPanel: React.FC = () => {
  const activeTab = useBrowserStore(selectActiveTab);
  const settings = useBrowserStore((s) => s.settings);
  const updateSettings = useBrowserStore((s) => s.updateSettings);
  const setActivePanel = useBrowserStore((s) => s.setActivePanel);
  const showToast = useBrowserStore((s) => s.showToast);

  const hostname = activeTab ? getHostnameSafe(activeTab.url) : null;
  const isSiteAllowlisted =
    hostname !== null && settings.adBlockerAllowlist.includes(hostname);
  const isActiveForPage = settings.adBlockerEnabled && !isSiteAllowlisted;

  const handleToggleSite = async () => {
    if (!hostname) return;
    await window.browserAPI.privacy.toggleSiteAllowlist(hostname);
    await window.browserAPI.tabs.reloadOrStop();
  };

  const handleQuickClear = async () => {
    const res = await window.browserAPI.privacy.clearBrowsingData({
      cache: true,
      cookies: true,
      history: true,
    });
    if (res.ok) {
      showToast('Cleared cache, cookies, and browsing history.');
    }
  };

  return (
    <aside className="flex h-full w-80 shrink-0 flex-col border-l border-chrome-border bg-chrome-bg">
      <div className="flex h-11 items-center justify-between border-b border-chrome-border px-4">
        <div className="flex items-center gap-2">
          <EyePokersIcon className="h-4 w-4" active={isActiveForPage} />
          <h2 className="text-xs font-semibold tracking-wide uppercase text-chrome-text">
            Eye Pokers
          </h2>
        </div>
        <button
          type="button"
          onClick={() => setActivePanel('none')}
          aria-label="Close Eye Pokers panel"
          className="flex h-6 w-6 items-center justify-center rounded-md text-chrome-muted hover:bg-chrome-hover hover:text-chrome-text"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {/* Global Switch */}
        <div className="flex items-center justify-between rounded-xl border border-chrome-border bg-chrome-surface p-3.5">
          <div>
            <div className="text-xs font-semibold text-chrome-text">Ad &amp; Tracker Blocker</div>
            <div className="mt-0.5 text-[11px] text-chrome-muted">
              Blocks known ad networks &amp; trackers
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.adBlockerEnabled}
            onClick={() => void updateSettings({ adBlockerEnabled: !settings.adBlockerEnabled })}
            className={[
              'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors',
              settings.adBlockerEnabled ? 'bg-chrome-accent' : 'bg-chrome-active',
            ].join(' ')}
          >
            <span
              className={[
                'inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform',
                settings.adBlockerEnabled ? 'translate-x-4' : 'translate-x-1',
              ].join(' ')}
            />
          </button>
        </div>

        {/* Current Site Summary */}
        <div className="rounded-xl border border-chrome-border bg-chrome-surface p-3.5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium uppercase tracking-wider text-chrome-muted">
              Current Page
            </span>
            <span className="truncate max-w-[160px] text-xs font-medium text-chrome-text">
              {hostname ?? 'Internal Page'}
            </span>
          </div>

          <div className="flex items-baseline justify-between border-t border-chrome-border pt-3">
            <span className="text-xs text-chrome-muted">Requests blocked</span>
            <span className="text-2xl font-bold tabular-nums text-chrome-accent">
              {activeTab?.blockedCount ?? 0}
            </span>
          </div>

          {hostname && settings.adBlockerEnabled && (
            <button
              type="button"
              onClick={() => void handleToggleSite()}
              className="w-full rounded-lg border border-chrome-border bg-chrome-bg px-3 py-1.5 text-xs font-medium text-chrome-text hover:bg-chrome-hover transition-colors"
            >
              {isSiteAllowlisted
                ? `Resume protection on ${hostname}`
                : `Pause protection on ${hostname}`}
            </button>
          )}
        </div>

        {/* Active Protection Layers */}
        <div className="rounded-xl border border-chrome-border bg-chrome-surface p-3.5 space-y-2">
          <div className="text-[11px] font-medium uppercase tracking-wider text-chrome-muted">
            Active Defenses
          </div>
          {[
            { label: 'Ad, Tracker & Cryptominer Filter', active: isActiveForPage },
            { label: 'Cosmetic Ad Slot Hiding', active: isActiveForPage },
            { label: 'Tracking URL Stripping (UTM/ClickID)', active: isActiveForPage },
            { label: '3rd-Party Ping & Beacon Blocking', active: isActiveForPage },
            { label: 'Anti-Fingerprinting & Sec-GPC: 1', active: true },
          ].map((item) => (
            <div
              key={item.label}
              className="flex items-center justify-between text-[11px]"
            >
              <span className="text-chrome-text">{item.label}</span>
              <span
                className={[
                  'rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold',
                  item.active
                    ? 'bg-emerald-500/15 text-emerald-400'
                    : 'bg-amber-500/15 text-amber-400',
                ].join(' ')}
              >
                {item.active ? 'ON' : 'PAUSED'}
              </span>
            </div>
          ))}
        </div>

        {/* Blocked Domains List */}
        <div className="space-y-2">
          <div className="text-[11px] font-medium uppercase tracking-wider text-chrome-muted">
            Blocked Trackers ({activeTab?.blockedDomains.length ?? 0})
          </div>
          {!activeTab || activeTab.blockedDomains.length === 0 ? (
            <div className="flex items-center gap-2 rounded-xl border border-chrome-border bg-chrome-surface/60 p-3 text-xs text-chrome-muted">
              <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
              <span>No trackers detected on this page yet.</span>
            </div>
          ) : (
            <ul className="max-h-56 space-y-1 overflow-y-auto rounded-xl border border-chrome-border bg-chrome-surface p-2">
              {activeTab.blockedDomains.map((domain) => (
                <li
                  key={domain}
                  className="flex items-center justify-between rounded-md px-2 py-1 text-xs text-chrome-text hover:bg-chrome-hover"
                >
                  <span className="truncate font-mono text-[11px]">{domain}</span>
                  <span className="ml-2 shrink-0 rounded bg-red-500/15 px-1.5 py-0.5 text-[10px] font-medium text-red-400">
                    Blocked
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Footer Quick Privacy Actions */}
      <div className="border-t border-chrome-border p-3 space-y-2">
        <button
          type="button"
          onClick={() => void handleQuickClear()}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs font-medium text-red-400 hover:bg-red-500/20 transition-colors"
        >
          <Trash2 className="h-3.5 w-3.5" />
          <span>Clear Browsing Data</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setActivePanel('none');
            void window.browserAPI.tabs.create({ url: INTERNAL_URLS.settings });
          }}
          className="w-full rounded-lg px-3 py-1.5 text-center text-[11px] text-chrome-muted hover:bg-chrome-hover hover:text-chrome-text transition-colors"
        >
          Open Privacy Settings
        </button>
      </div>
    </aside>
  );
};
