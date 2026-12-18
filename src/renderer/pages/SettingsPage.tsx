import React, { useEffect, useState } from 'react';
import {
  Check,
  Flame,
  Info,
  KeyRound,
  Monitor,
  Moon,
  Palette,
  Plus,
  Power,
  Puzzle,
  Search,
  Settings,
  Shield,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { DOH_PROVIDERS, INTERNAL_URLS, SEARCH_ENGINES } from '@shared/constants';
import type {
  DohProviderId,
  SearchEngineId,
  StartupBehavior,
  ThemeMode,
  UpdateCheckResult,
} from '@shared/types';
import { isSafeNavigableUrl } from '@shared/urlParser';
import { DeadManSwitchControl } from '../components/DeadManSwitchControl';
import { EyePokersIcon } from '../components/EyePokersIcon';
import { FilterListsSection, PluginsSection } from '../components/PluginsAndFiltersSection';
import { ScorchedEarthControl } from '../components/ScorchedEarthControl';
import { useScryIcon } from '../hooks/useScryIcon';
import { useBrowserStore } from '../store/useBrowserStore';
import { VaultPage } from './VaultPage';

type SettingsSectionId =
  | 'appearance'
  | 'startup'
  | 'vault'
  | 'trackers'
  | 'plugins'
  | 'privacy'
  | 'danger'
  | 'about';

const SETTINGS_NAV: Array<{
  id: SettingsSectionId;
  label: string;
  danger?: boolean;
}> = [
  { id: 'appearance', label: 'Appearance' },
  { id: 'startup', label: 'Search & Startup' },
  { id: 'vault', label: 'Encryption Suite' },
  { id: 'trackers', label: 'Eye Pokers & Trackers' },
  { id: 'plugins', label: 'Plugins' },
  { id: 'privacy', label: 'Privacy & Data' },
  { id: 'danger', label: 'Danger Zone', danger: true },
  { id: 'about', label: 'About SCRY' },
];

export const SettingsPage: React.FC = () => {
  const scryIcon = useScryIcon();
  const settings = useBrowserStore((s) => s.settings);
  const tabs = useBrowserStore((s) => s.tabs);
  const vault = useBrowserStore((s) => s.vault);
  const vpn = useBrowserStore((s) => s.vpn);
  const updateSettings = useBrowserStore((s) => s.updateSettings);
  const showToast = useBrowserStore((s) => s.showToast);

  const [activeSection, setActiveSection] = useState<SettingsSectionId>('appearance');
  const [homepageDraft, setHomepageDraft] = useState(settings.homepageUrl);
  const [startupUrlDraft, setStartupUrlDraft] = useState('');
  const [updateRepoDraft, setUpdateRepoDraft] = useState(settings.updateRepo);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(null);
  const [clearCache, setClearCache] = useState(true);
  const [clearCookies, setClearCookies] = useState(true);
  const [clearHistory, setClearHistory] = useState(true);
  const [clearing, setClearing] = useState(false);

  useEffect(() => {
    setHomepageDraft(settings.homepageUrl);
  }, [settings.homepageUrl]);

  const handleSaveHomepage = async (e: React.FormEvent) => {
    e.preventDefault();
    let candidate = homepageDraft.trim();
    if (!candidate) candidate = INTERNAL_URLS.newtab;
    if (
      !candidate.startsWith('scry://') &&
      !candidate.startsWith('lookingglass://') &&
      !candidate.startsWith('aether://') &&
      !/^https?:\/\//i.test(candidate)
    ) {
      candidate = `https://${candidate}`;
    }
    if (!isSafeNavigableUrl(candidate)) {
      showToast('Homepage must be a valid http(s):// or scry:// URL.', 'error');
      return;
    }
    await updateSettings({ homepageUrl: candidate });
    showToast('Homepage updated.');
  };

  const handleAddStartupUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    let candidate = startupUrlDraft.trim();
    if (!candidate) return;
    if (
      !candidate.startsWith('scry://') &&
      !/^https?:\/\//i.test(candidate)
    ) {
      candidate = `https://${candidate}`;
    }
    if (!isSafeNavigableUrl(candidate)) {
      showToast('Enter a valid http(s):// URL.', 'error');
      return;
    }
    if (!settings.startupUrls.includes(candidate)) {
      await updateSettings({
        startupBehavior: 'specific',
        startupUrls: [...settings.startupUrls, candidate],
      });
    }
    setStartupUrlDraft('');
    showToast('Added startup page.');
  };

  const handleUseCurrentPages = async () => {
    const urls = tabs
      .filter((t) => !t.isInternal && isSafeNavigableUrl(t.url))
      .map((t) => t.url);
    if (urls.length === 0) {
      showToast('No open web pages to add.', 'error');
      return;
    }
    await updateSettings({
      startupBehavior: 'specific',
      startupUrls: Array.from(new Set(urls)),
    });
    showToast(`Saved ${urls.length} open page${urls.length === 1 ? '' : 's'} for startup.`);
  };

  const handleClearData = async () => {
    if (!clearCache && !clearCookies && !clearHistory) {
      showToast('Select at least one data type to clear.', 'error');
      return;
    }
    setClearing(true);
    try {
      const res = await window.browserAPI.privacy.clearBrowsingData({
        cache: clearCache,
        cookies: clearCookies,
        history: clearHistory,
      });
      if (res.ok) {
        showToast('Selected browsing data has been cleared.');
      } else {
        showToast(res.error ?? 'Failed to clear browsing data.', 'error');
      }
    } finally {
      setClearing(false);
    }
  };

  const renderNavIcon = (id: SettingsSectionId, active: boolean) => {
    switch (id) {
      case 'appearance':
        return <Palette className="h-4 w-4 shrink-0" />;
      case 'startup':
        return <Power className="h-4 w-4 shrink-0" />;
      case 'vault':
        return <KeyRound className="h-4 w-4 shrink-0" />;
      case 'trackers':
        return <EyePokersIcon className="h-4 w-4 shrink-0" active={active || settings.adBlockerEnabled} />;
      case 'plugins':
        return <Puzzle className="h-4 w-4 shrink-0" />;
      case 'privacy':
        return <Shield className="h-4 w-4 shrink-0" />;
      case 'danger':
        return <Flame className="h-4 w-4 shrink-0" />;
      case 'about':
        return <Info className="h-4 w-4 shrink-0" />;
    }
  };

  return (
    <div className="flex h-full w-full overflow-hidden bg-chrome-bg">
      {/* Left Settings Sidebar */}
      <aside className="flex w-60 shrink-0 flex-col border-r border-chrome-border bg-chrome-surface/40 p-4">
        <div className="flex items-center gap-2.5 px-2 pb-5 pt-1">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-chrome-accent-soft text-chrome-accent">
            <Settings className="h-4 w-4" />
          </div>
          <div>
            <h1 className="text-sm font-semibold text-chrome-text">Settings</h1>
            <p className="text-[10px] text-chrome-muted">SCRY Preferences</p>
          </div>
        </div>

        <nav className="space-y-1" aria-label="Settings categories">
          {SETTINGS_NAV.map((item) => {
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveSection(item.id)}
                className={[
                  'flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium transition-colors',
                  active
                    ? item.danger
                      ? 'bg-red-500/15 text-red-400'
                      : 'bg-chrome-accent-soft text-chrome-accent'
                    : item.danger
                      ? 'text-red-400/80 hover:bg-red-500/10 hover:text-red-400'
                      : 'text-chrome-muted hover:bg-chrome-hover hover:text-chrome-text',
                ].join(' ')}
              >
                {renderNavIcon(item.id, active)}
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Right Settings Content Pane */}
      <div className="min-w-0 flex-1 overflow-y-auto px-8 py-8">
        <div className="mx-auto max-w-3xl space-y-6 pb-12">
          {/* Appearance */}
          {activeSection === 'appearance' && (
            <section className="rounded-2xl border border-chrome-border bg-chrome-surface p-6 space-y-5">
          <div>
            <h2 className="text-sm font-semibold text-chrome-text">Appearance</h2>
            <p className="text-xs text-chrome-muted">
              Choose how SCRY looks and arranges your tabs.
            </p>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-medium text-chrome-text">Theme</label>
            <div className="grid grid-cols-3 gap-3">
              {(
                [
                  { id: 'dark', label: 'Dark', desc: 'Refined obsidian chrome', icon: Moon },
                  { id: 'light', label: 'Light', desc: 'Crisp daytime palette', icon: Sun },
                  { id: 'system', label: 'System', desc: 'Match OS setting', icon: Monitor },
                ] as { id: ThemeMode; label: string; desc: string; icon: React.ComponentType<{ className?: string }> }[]
              ).map((opt) => {
                const Icon = opt.icon;
                const active = settings.theme === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => void updateSettings({ theme: opt.id })}
                    className={[
                      'flex flex-col items-start gap-1 rounded-xl border p-3.5 text-left transition-all',
                      active
                        ? 'border-chrome-accent bg-chrome-accent-soft'
                        : 'border-chrome-border bg-chrome-bg hover:bg-chrome-hover',
                    ].join(' ')}
                  >
                    <div className="flex w-full items-center justify-between">
                      <Icon className={active ? 'h-4 w-4 text-chrome-accent' : 'h-4 w-4 text-chrome-muted'} />
                      {active && <Check className="h-3.5 w-3.5 text-chrome-accent" />}
                    </div>
                    <div className="mt-1 text-xs font-semibold text-chrome-text">{opt.label}</div>
                    <div className="text-[11px] text-chrome-muted">{opt.desc}</div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between border-t border-chrome-border pt-4">
            <div>
              <div className="text-xs font-medium text-chrome-text">Tab Layout</div>
              <div className="text-[11px] text-chrome-muted">
                Switch between top tab strip and collapsible Arc-style vertical sidebar
              </div>
            </div>
            <div className="flex rounded-lg border border-chrome-border bg-chrome-bg p-0.5 text-xs">
              <button
                type="button"
                onClick={() => void updateSettings({ layoutMode: 'horizontal' })}
                className={[
                  'rounded-md px-3 py-1 font-medium transition-colors',
                  settings.layoutMode === 'horizontal'
                    ? 'bg-chrome-accent text-white'
                    : 'text-chrome-muted hover:text-chrome-text',
                ].join(' ')}
              >
                Top Bar
              </button>
              <button
                type="button"
                onClick={() => void updateSettings({ layoutMode: 'vertical' })}
                className={[
                  'rounded-md px-3 py-1 font-medium transition-colors',
                  settings.layoutMode === 'vertical'
                    ? 'bg-chrome-accent text-white'
                    : 'text-chrome-muted hover:text-chrome-text',
                ].join(' ')}
              >
                Vertical Sidebar
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between border-t border-chrome-border pt-4">
            <div>
              <div className="text-xs font-medium text-chrome-text">Show Bookmarks Bar</div>
              <div className="text-[11px] text-chrome-muted">
                Display pinned bookmarks directly below the address toolbar
              </div>
            </div>
            <ToggleSwitch
              checked={settings.showBookmarksBar}
              onChange={(v) => void updateSettings({ showBookmarksBar: v })}
              ariaLabel="Show Bookmarks Bar"
            />
          </div>

          <div className="flex items-center justify-between border-t border-chrome-border pt-4">
            <div>
              <div className="text-xs font-medium text-chrome-text">Default Page Zoom</div>
              <div className="text-[11px] text-chrome-muted">
                Default zoom level applied to web pages (50% – 200%)
              </div>
            </div>
            <select
              value={settings.defaultZoomPercent}
              onChange={(e) =>
                void updateSettings({ defaultZoomPercent: Number(e.target.value) })
              }
              aria-label="Default Page Zoom"
              className="rounded-lg border border-chrome-border bg-chrome-bg px-3 py-1.5 text-xs font-medium text-chrome-text focus:border-chrome-accent focus:outline-none"
            >
              {[75, 90, 100, 110, 125, 150, 175, 200].map((pct) => (
                <option key={pct} value={pct}>
                  {pct}%
                </option>
              ))}
            </select>
          </div>
        </section>
          )}

          {/* Encryption Suite (embedded directly in Settings) */}
          {activeSection === 'vault' && (
            <div className="-mx-8 -my-8">
              <VaultPage />
            </div>
          )}

          {/* Search & Startup */}
          {activeSection === 'startup' && (
            <>
        {/* Search & Homepage */}
        <section className="rounded-2xl border border-chrome-border bg-chrome-surface p-6 space-y-5">
          <div className="flex items-center gap-2">
            <Search className="h-4 w-4 text-chrome-accent" />
            <h2 className="text-sm font-semibold text-chrome-text">Search &amp; Homepage</h2>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs font-medium text-chrome-text">Default Search Engine</div>
              <div className="text-[11px] text-chrome-muted">
                Used when typing non-URL queries in the omnibox or New Tab page
              </div>
            </div>
            <select
              value={settings.searchEngine}
              onChange={(e) =>
                void updateSettings({ searchEngine: e.target.value as SearchEngineId })
              }
              aria-label="Default Search Engine"
              className="rounded-lg border border-chrome-border bg-chrome-bg px-3 py-1.5 text-xs font-medium text-chrome-text focus:border-chrome-accent focus:outline-none"
            >
              {Object.values(SEARCH_ENGINES).map((eng) => (
                <option key={eng.id} value={eng.id}>
                  {eng.name}
                </option>
              ))}
            </select>
          </div>

          <form
            onSubmit={(e) => void handleSaveHomepage(e)}
            className="space-y-2 border-t border-chrome-border pt-4"
          >
            <label className="text-xs font-medium text-chrome-text">Homepage URL</label>
            <div className="flex gap-2">
              <input
                type="text"
                value={homepageDraft}
                onChange={(e) => setHomepageDraft(e.target.value)}
                placeholder="scry://newtab or https://..."
                className="min-w-0 flex-1 rounded-lg border border-chrome-border bg-chrome-bg px-3 py-2 text-xs text-chrome-text focus:border-chrome-accent focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-lg bg-chrome-accent px-4 py-2 text-xs font-medium text-white hover:opacity-90"
              >
                Save
              </button>
              <button
                type="button"
                onClick={() => {
                  setHomepageDraft(INTERNAL_URLS.newtab);
                  void updateSettings({ homepageUrl: INTERNAL_URLS.newtab });
                }}
                className="rounded-lg border border-chrome-border px-3 py-2 text-xs text-chrome-muted hover:bg-chrome-hover hover:text-chrome-text"
              >
                Reset
              </button>
            </div>
          </form>
        </section>

        {/* On Startup */}
        <section className="rounded-2xl border border-chrome-border bg-chrome-surface p-6 space-y-5">
          <div className="flex items-center gap-2">
            <Power className="h-4 w-4 text-chrome-accent" />
            <h2 className="text-sm font-semibold text-chrome-text">On startup</h2>
          </div>

          <div className="space-y-2.5" role="radiogroup" aria-label="On startup behavior">
            {(
              [
                {
                  id: 'newtab',
                  label: 'Open the New Tab page',
                  desc: 'Start fresh with a clean SCRY New Tab page.',
                },
                {
                  id: 'continue',
                  label: 'Continue where you left off',
                  desc: 'Reopen your last non-private tabs (saved encrypted on disk).',
                },
                {
                  id: 'specific',
                  label: 'Open a specific page or set of pages',
                  desc: 'Launch SCRY directly into your chosen URLs.',
                },
              ] as { id: StartupBehavior; label: string; desc: string }[]
            ).map((opt) => {
              const selected = settings.startupBehavior === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => void updateSettings({ startupBehavior: opt.id })}
                  className={[
                    'flex w-full items-start gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors',
                    selected
                      ? 'border-chrome-accent bg-chrome-accent-soft/40'
                      : 'border-chrome-border bg-chrome-bg hover:bg-chrome-hover',
                  ].join(' ')}
                >
                  <span
                    className={[
                      'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border',
                      selected ? 'border-chrome-accent' : 'border-chrome-muted/60',
                    ].join(' ')}
                  >
                    {selected && <span className="h-2 w-2 rounded-full bg-chrome-accent" />}
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-chrome-text">{opt.label}</div>
                    <div className="text-[11px] text-chrome-muted">{opt.desc}</div>
                  </div>
                </button>
              );
            })}
          </div>

          {settings.startupBehavior === 'specific' && (
            <div className="space-y-3 rounded-xl border border-chrome-border bg-chrome-bg p-3.5">
              {settings.startupUrls.length > 0 && (
                <ul className="space-y-1.5">
                  {settings.startupUrls.map((url) => (
                    <li
                      key={url}
                      className="flex items-center justify-between gap-2 rounded-lg border border-chrome-border/70 bg-chrome-surface px-2.5 py-1.5 text-xs"
                    >
                      <span className="truncate font-mono text-[11px] text-chrome-text">
                        {url}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          void updateSettings({
                            startupUrls: settings.startupUrls.filter((u) => u !== url),
                          })
                        }
                        aria-label={`Remove ${url}`}
                        className="shrink-0 rounded p-0.5 text-chrome-muted hover:bg-chrome-hover hover:text-red-400"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              <form onSubmit={(e) => void handleAddStartupUrl(e)} className="flex gap-2">
                <input
                  type="text"
                  value={startupUrlDraft}
                  onChange={(e) => setStartupUrlDraft(e.target.value)}
                  placeholder="https://example.com"
                  className="min-w-0 flex-1 rounded-lg border border-chrome-border bg-chrome-surface px-3 py-1.5 text-xs text-chrome-text focus:border-chrome-accent focus:outline-none"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 rounded-lg bg-chrome-accent px-3 py-1.5 text-xs font-medium text-white hover:opacity-90"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add a new page</span>
                </button>
              </form>

              <button
                type="button"
                onClick={() => void handleUseCurrentPages()}
                className="text-[11px] font-medium text-chrome-accent hover:underline"
              >
                Use current pages
              </button>
            </div>
          )}

          <div className="flex items-center justify-between border-t border-chrome-border pt-4">
            <div>
              <div className="text-xs font-medium text-chrome-text">
                Launch SCRY when Windows starts
              </div>
              <div className="text-[11px] text-chrome-muted">
                Launch SCRY automatically to begin browsing instantly.
              </div>
            </div>
            <ToggleSwitch
              checked={settings.launchOnWindowsStartup}
              onChange={(v) => {
                void updateSettings({ launchOnWindowsStartup: v });
                showToast(
                  v
                    ? 'SCRY will launch automatically when Windows starts.'
                    : 'Disabled launching SCRY on Windows startup.'
                );
              }}
              ariaLabel="Launch SCRY when Windows starts"
            />
          </div>
        </section>
            </>
          )}

          {/* Plugins & Extensions */}
          {activeSection === 'plugins' && <PluginsSection />}

          {/* Eye Pokers & Trackers */}
          {activeSection === 'trackers' && (
            <>
        {/* Privacy & Shield */}
        <section className="rounded-2xl border border-chrome-border bg-chrome-surface p-6 space-y-5">
          <div className="flex items-center gap-2">
            <EyePokersIcon className="h-4 w-4" active={settings.adBlockerEnabled} />
            <h2 className="text-sm font-semibold text-chrome-text">Eye Pokers Blocker</h2>
          </div>

          <div className="flex items-center justify-between">
            <div>
              <div className="text-xs font-medium text-chrome-text">
                Built-in Ad &amp; Tracker Blocker
              </div>
              <div className="text-[11px] text-chrome-muted">
                Intercepts known advertising networks, beacons, and analytics trackers via{' '}
                <code className="font-mono">onBeforeRequest</code>
              </div>
            </div>
            <ToggleSwitch
              checked={settings.adBlockerEnabled}
              onChange={(v) => void updateSettings({ adBlockerEnabled: v })}
              ariaLabel="Enable Ad and Tracker Blocker"
            />
          </div>

          {settings.adBlockerAllowlist.length > 0 && (
            <div className="border-t border-chrome-border pt-4 space-y-2">
              <div className="text-xs font-medium text-chrome-text">
                Sites with Shield Paused ({settings.adBlockerAllowlist.length})
              </div>
              <div className="flex flex-wrap gap-1.5">
                {settings.adBlockerAllowlist.map((host) => (
                  <span
                    key={host}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-chrome-border bg-chrome-bg px-2.5 py-1 text-xs text-chrome-text"
                  >
                    <span className="font-mono text-[11px]">{host}</span>
                    <button
                      type="button"
                      onClick={() => void window.browserAPI.privacy.toggleSiteAllowlist(host)}
                      title={`Resume protection on ${host}`}
                      className="text-chrome-muted hover:text-red-400"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            </div>
          )}
        </section>
        <FilterListsSection />
            </>
          )}

          {/* Privacy & Data */}
          {activeSection === 'privacy' && (
        <section className="rounded-2xl border border-chrome-border bg-chrome-surface p-6 space-y-5">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-chrome-accent" />
            <h2 className="text-sm font-semibold text-chrome-text">Privacy &amp; Browsing Data</h2>
          </div>

          <div className="flex items-center justify-between">
            <div>
              <div className="text-xs font-medium text-chrome-text">HTTPS-Only Mode</div>
              <div className="text-[11px] text-chrome-muted">
                Automatically upgrade insecure HTTP requests to HTTPS whenever possible
              </div>
            </div>
            <ToggleSwitch
              checked={settings.httpsOnlyMode}
              onChange={(v) => void updateSettings({ httpsOnlyMode: v })}
              ariaLabel="HTTPS-Only Mode"
            />
          </div>

          <div className="space-y-2 border-t border-chrome-border pt-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs font-medium text-chrome-text">
                  DNS-over-HTTPS (Encrypted DNS)
                </div>
                <div className="text-[11px] text-chrome-muted">
                  Encrypts DNS lookups even when SCRY VPN is off so your ISP cannot log domains
                </div>
              </div>
              <select
                value={settings.dohProvider}
                onChange={(e) => {
                  const id = e.target.value as DohProviderId;
                  void updateSettings({ dohProvider: id });
                  const def = DOH_PROVIDERS[id];
                  showToast(
                    def.serverUrl
                      ? `DNS-over-HTTPS active: ${def.name}`
                      : 'DNS-over-HTTPS disabled (using system DNS).'
                  );
                }}
                aria-label="DNS-over-HTTPS Provider"
                className="rounded-lg border border-chrome-border bg-chrome-bg px-3 py-1.5 text-xs font-medium text-chrome-text focus:border-chrome-accent focus:outline-none"
              >
                {Object.values(DOH_PROVIDERS).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="text-[11px] text-chrome-muted">
              {(DOH_PROVIDERS[settings.dohProvider] ?? DOH_PROVIDERS.quad9).desc}
            </div>
          </div>

          <div className="flex items-center justify-between border-t border-chrome-border pt-4">
            <div>
              <div className="text-xs font-medium text-chrome-text">
                Block Website Passkey / Windows Security Popups
              </div>
              <div className="text-[11px] text-chrome-muted">
                Prevents sites like Google from triggering Windows Security / Hello passkey dialogs
                (SCRY Vault FIDO2 unlock is unaffected)
              </div>
            </div>
            <ToggleSwitch
              checked={settings.blockWebAuthnPrompts}
              onChange={(v) => {
                void updateSettings({ blockWebAuthnPrompts: v });
                showToast(
                  v
                    ? 'Website Passkey / Windows Security popups are now blocked.'
                    : 'Website Passkey / Windows Security prompts allowed.'
                );
              }}
              ariaLabel="Block Website Passkey and Windows Security Popups"
            />
          </div>

          <div className="flex items-center justify-between border-t border-chrome-border pt-4">
            <div>
              <div className="text-xs font-medium text-chrome-text">
                Ask to Save Accounts &amp; Passwords
              </div>
              <div className="text-[11px] text-chrome-muted">
                Prompt to save submitted logins into your ARX-512 encrypted Vault (never in Private
                windows)
              </div>
            </div>
            <ToggleSwitch
              checked={settings.askToSavePasswords}
              onChange={(v) => {
                void updateSettings({ askToSavePasswords: v });
                showToast(
                  v
                    ? 'SCRY will ask before saving new logins to your Vault.'
                    : 'Disabled save-password prompts.'
                );
              }}
              ariaLabel="Ask to Save Accounts and Passwords"
            />
          </div>

          <div className="flex items-center justify-between border-t border-chrome-border pt-4">
            <div>
              <div className="text-xs font-medium text-chrome-text">
                Auto-Clear Copied Passwords
              </div>
              <div className="text-[11px] text-chrome-muted">
                Automatically wipes the clipboard after copying a password from SCRY Vault
              </div>
            </div>
            <select
              value={settings.clipboardClearSeconds}
              onChange={(e) => {
                const sec = Number(e.target.value);
                void updateSettings({ clipboardClearSeconds: sec });
                showToast(
                  sec > 0
                    ? `Copied passwords will auto-clear after ${sec} seconds.`
                    : 'Disabled automatic clipboard clearing.'
                );
              }}
              aria-label="Auto-Clear Copied Passwords"
              className="rounded-lg border border-chrome-border bg-chrome-bg px-3 py-1.5 text-xs font-medium text-chrome-text focus:border-chrome-accent focus:outline-none"
            >
              <option value={15}>15 seconds</option>
              <option value={30}>30 seconds (Recommended)</option>
              <option value={60}>60 seconds</option>
              <option value={0}>Off</option>
            </select>
          </div>

          <div className="flex items-center justify-between border-t border-chrome-border pt-4">
            <div>
              <div className="text-xs font-medium text-chrome-text">
                Clear Browsing Data on Exit
              </div>
              <div className="text-[11px] text-chrome-muted">
                Automatically wipe cache, cookies, saved session, and history whenever SCRY closes
              </div>
            </div>
            <ToggleSwitch
              checked={settings.clearOnExit}
              onChange={(v) => {
                void updateSettings({ clearOnExit: v });
                showToast(
                  v
                    ? 'SCRY will automatically wipe browsing data on exit.'
                    : 'Disabled auto-clear on exit.'
                );
              }}
              ariaLabel="Clear Browsing Data on Exit"
            />
          </div>

          {/* Site Permissions */}
          <div className="space-y-3 border-t border-chrome-border pt-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs font-medium text-chrome-text">
                  Site Permissions (Camera, Mic, Location, Notifications)
                </div>
                <div className="text-[11px] text-chrome-muted">
                  Choose whether SCRY prompts you per site or silently blocks every request
                </div>
              </div>
              <div className="inline-flex rounded-lg border border-chrome-border bg-chrome-bg p-0.5">
                <button
                  type="button"
                  onClick={() => void updateSettings({ permissionDefaultMode: 'ask' })}
                  className={[
                    'rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors',
                    settings.permissionDefaultMode === 'ask'
                      ? 'bg-chrome-accent text-white'
                      : 'text-chrome-muted hover:text-chrome-text',
                  ].join(' ')}
                >
                  Ask per site
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void updateSettings({ permissionDefaultMode: 'block-all' });
                    showToast('All site permission requests will now be silently blocked.');
                  }}
                  className={[
                    'rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors',
                    settings.permissionDefaultMode === 'block-all'
                      ? 'bg-red-500 text-white'
                      : 'text-chrome-muted hover:text-chrome-text',
                  ].join(' ')}
                >
                  Block everything
                </button>
              </div>
            </div>

            {settings.sitePermissions.length > 0 && (
              <div className="space-y-2 rounded-xl border border-chrome-border bg-chrome-bg p-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-chrome-muted">
                    Saved Site Decisions ({settings.sitePermissions.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => void updateSettings({ sitePermissions: [] })}
                    className="text-[11px] text-red-400 hover:underline"
                  >
                    Clear all
                  </button>
                </div>
                <ul className="space-y-1.5">
                  {settings.sitePermissions.map((rule) => (
                    <li
                      key={`${rule.origin}:${rule.permission}`}
                      className="flex items-center justify-between gap-2 rounded-lg border border-chrome-border/60 bg-chrome-surface px-2.5 py-1.5 text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-mono text-[11px] text-chrome-text">
                          {rule.origin}
                        </span>
                        <span className="ml-2 text-[10px] text-chrome-muted">
                          ({rule.permission})
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span
                          className={[
                            'rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase',
                            rule.decision === 'allow'
                              ? 'bg-emerald-500/15 text-emerald-400'
                              : 'bg-red-500/15 text-red-400',
                          ].join(' ')}
                        >
                          {rule.decision}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            void updateSettings({
                              sitePermissions: settings.sitePermissions.filter(
                                (r) =>
                                  !(r.origin === rule.origin && r.permission === rule.permission)
                              ),
                            })
                          }
                          aria-label={`Remove permission rule for ${rule.origin}`}
                          className="rounded p-0.5 text-chrome-muted hover:text-red-400"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Clear Browsing Data */}
          <div className="border-t border-chrome-border pt-5 space-y-3">
            <div>
              <div className="text-xs font-semibold text-chrome-text">Clear Browsing Data</div>
              <div className="text-[11px] text-chrome-muted">
                Immediately wipe selected local storage from your default session
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <label className="flex items-center gap-2 rounded-xl border border-chrome-border bg-chrome-bg px-3 py-2.5 text-xs text-chrome-text cursor-pointer">
                <input
                  type="checkbox"
                  checked={clearCache}
                  onChange={(e) => setClearCache(e.target.checked)}
                  className="accent-indigo-500"
                />
                <span>Cached Files</span>
              </label>
              <label className="flex items-center gap-2 rounded-xl border border-chrome-border bg-chrome-bg px-3 py-2.5 text-xs text-chrome-text cursor-pointer">
                <input
                  type="checkbox"
                  checked={clearCookies}
                  onChange={(e) => setClearCookies(e.target.checked)}
                  className="accent-indigo-500"
                />
                <span>Cookies &amp; Site Data</span>
              </label>
              <label className="flex items-center gap-2 rounded-xl border border-chrome-border bg-chrome-bg px-3 py-2.5 text-xs text-chrome-text cursor-pointer">
                <input
                  type="checkbox"
                  checked={clearHistory}
                  onChange={(e) => setClearHistory(e.target.checked)}
                  className="accent-indigo-500"
                />
                <span>Browsing History</span>
              </label>
            </div>

            <button
              type="button"
              disabled={clearing}
              onClick={() => void handleClearData()}
              className="inline-flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/15 px-4 py-2 text-xs font-semibold text-red-400 hover:bg-red-500/25 disabled:opacity-50 transition-colors"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{clearing ? 'Clearing...' : 'Clear Selected Data'}</span>
            </button>
          </div>
        </section>
          )}

          {/* Danger Zone: Attempt Blocker + Dead Man's Switch + Scorched Earth */}
          {activeSection === 'danger' && (
            <>
        {/* Failed-Attempt Self-Destruct (Attempt Blocker) */}
        <section className="rounded-2xl border border-red-500/30 bg-chrome-surface p-6 space-y-5">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-2.5">
              <Flame className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
              <div>
                <h2 className="text-sm font-semibold text-chrome-text">
                  Failed-Attempt Self-Destruct (Attempt Blocker)
                </h2>
                <p className="mt-0.5 text-[11px] text-chrome-muted">
                  Automatically triggers a full <strong>Scorched Earth</strong> wipe if too many
                  wrong passcodes or keys are entered on the Lock Screen.
                </p>
              </div>
            </div>
            <ToggleSwitch
              checked={settings.attemptWipeEnabled}
              onChange={(v) => {
                void updateSettings({ attemptWipeEnabled: v });
                showToast(
                  v
                    ? `Attempt Blocker armed — wipes after ${settings.attemptWipeMaxAttempts} failed unlock attempts.`
                    : 'Attempt Blocker disarmed.'
                );
              }}
              ariaLabel="Enable Failed-Attempt Self-Destruct"
            />
          </div>

          <div className="space-y-3 border-t border-chrome-border pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-chrome-text">
                Max Failed Unlock Attempts Before Wipe
              </span>
              <div className="flex items-center gap-1.5">
                {[3, 5, 10, 15].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => void updateSettings({ attemptWipeMaxAttempts: preset })}
                    className={[
                      'rounded-lg border px-2.5 py-1 text-xs font-mono transition-colors',
                      settings.attemptWipeMaxAttempts === preset
                        ? 'border-red-500/60 bg-red-500/15 text-red-300 font-semibold'
                        : 'border-chrome-border bg-chrome-bg text-chrome-muted hover:text-chrome-text',
                    ].join(' ')}
                  >
                    {preset}
                  </button>
                ))}
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={settings.attemptWipeMaxAttempts}
                  onChange={(e) => {
                    const n = Number.parseInt(e.target.value, 10);
                    if (Number.isFinite(n) && n >= 1 && n <= 50) {
                      void updateSettings({ attemptWipeMaxAttempts: n });
                    }
                  }}
                  aria-label="Custom max failed attempts"
                  className="w-16 rounded-lg border border-chrome-border bg-chrome-bg px-2 py-1 text-center font-mono text-xs text-chrome-text focus:border-red-400 focus:outline-none"
                />
              </div>
            </div>
            {settings.attemptWipeEnabled && (
              <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-[11px] text-red-300">
                Armed: <strong>{settings.attemptWipeMaxAttempts}</strong> consecutive failed unlock
                attempt{settings.attemptWipeMaxAttempts === 1 ? '' : 's'} will permanently nuke all
                SCRY data, Vault keys, history, and bookmarks.
              </div>
            )}
          </div>
        </section>

        {/* Dead Man's Switch */}
        <DeadManSwitchControl
          onStatusMessage={(msg, tone) => showToast(msg, tone)}
        />

        {/* Scorched Earth Factory Wipe */}
        <ScorchedEarthControl
          variant="card"
          onError={(msg) => showToast(msg, 'error')}
        />
            </>
          )}

          {/* About SCRY */}
          {activeSection === 'about' && (
            <div className="space-y-6">
              {/* Brand Hero */}
              <section className="rounded-2xl border border-chrome-border bg-chrome-surface p-6">
                <div className="flex flex-wrap items-center gap-4">
                  <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border border-chrome-border bg-chrome-bg p-2">
                    <img
                      src={scryIcon}
                      alt="SCRY"
                      className="h-full w-full object-contain"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-bold tracking-tight text-chrome-text">
                        SCRY Browser
                      </h2>
                      <span className="rounded-md bg-chrome-accent-soft px-2 py-0.5 font-mono text-[11px] font-semibold text-chrome-accent">
                        v1.0.0
                      </span>
                      <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-400">
                        Hardened Build
                      </span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-chrome-muted">
                      Minimalist, zero-telemetry desktop browser with triple-layer ARX-512 cascade
                      encryption, Eye Pokers ad &amp; tracker blocking, encrypted DNS-over-HTTPS,
                      and built-in Tor 3-hop VPN routing.
                    </p>
                  </div>
                </div>
              </section>

              {/* Live Security & System Diagnostics */}
              <section className="rounded-2xl border border-chrome-border bg-chrome-surface p-6 space-y-4">
                <div className="flex items-center gap-2">
                  <Info className="h-4 w-4 text-chrome-accent" />
                  <h3 className="text-sm font-semibold text-chrome-text">
                    Security &amp; Runtime Status
                  </h3>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="rounded-xl border border-chrome-border bg-chrome-bg p-3.5">
                    <div className="text-[11px] text-chrome-muted">Encryption Cipher</div>
                    <div className="mt-0.5 font-mono text-[11px] font-semibold text-chrome-text">
                      {vault.cipher}
                    </div>
                  </div>
                  <div className="rounded-xl border border-chrome-border bg-chrome-bg p-3.5">
                    <div className="text-[11px] text-chrome-muted">Encrypted DNS (DoH)</div>
                    <div className="mt-0.5 font-mono text-[11px] font-semibold text-emerald-400">
                      {(DOH_PROVIDERS[settings.dohProvider] ?? DOH_PROVIDERS.quad9).name}
                    </div>
                  </div>
                  <div className="rounded-xl border border-chrome-border bg-chrome-bg p-3.5">
                    <div className="text-[11px] text-chrome-muted">Built-in VPN Runtime</div>
                    <div className="mt-0.5 font-mono text-[11px] font-semibold text-emerald-400">
                      {vpn.binaryAvailable
                        ? vpn.state === 'connected'
                          ? `Active (${vpn.mode === 'tor' ? 'Tor 3-Hop' : '3rd-Party Proxy'})`
                          : 'Tor Expert Bundle Ready'
                        : 'Missing Tor Binary'}
                    </div>
                  </div>
                  <div className="rounded-xl border border-chrome-border bg-chrome-bg p-3.5">
                    <div className="text-[11px] text-chrome-muted">Site Permissions Policy</div>
                    <div className="mt-0.5 font-mono text-[11px] font-semibold text-chrome-text">
                      {settings.permissionDefaultMode === 'block-all'
                        ? 'Block Everything (Strict)'
                        : `Ask Per Site (${settings.sitePermissions.length} saved)`}
                    </div>
                  </div>
                  <div className="rounded-xl border border-chrome-border bg-chrome-bg p-3.5">
                    <div className="text-[11px] text-chrome-muted">Binary &amp; Process Hardening</div>
                    <div className="mt-0.5 font-mono text-[11px] font-semibold text-emerald-400">
                      V8 Bytecode • Electron Fuses • Sandbox
                    </div>
                  </div>
                  <div className="rounded-xl border border-chrome-border bg-chrome-bg p-3.5">
                    <div className="text-[11px] text-chrome-muted">Telemetry &amp; Identity</div>
                    <div className="mt-0.5 font-mono text-[11px] font-semibold text-emerald-400">
                      Zero Telemetry • Sec-GPC: 1 • DNT: 1
                    </div>
                  </div>
                </div>
              </section>

              {/* Complete Feature & Architecture Guide */}
              <section className="rounded-2xl border border-chrome-border bg-chrome-surface p-6 space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-chrome-text">
                    How SCRY Protects You — Complete Breakdown
                  </h3>
                  <p className="mt-0.5 text-[11px] text-chrome-muted">
                    Every defense layer built into SCRY and how it works under the hood.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  <div className="rounded-xl border border-chrome-border bg-chrome-bg p-4 space-y-1.5">
                    <div className="font-semibold text-chrome-text">
                      1. ARX-512 Cascade Encryption Suite
                    </div>
                    <p className="text-[11px] leading-relaxed text-chrome-muted">
                      Protects your Vault with a triple-layer{' '}
                      <code className="font-mono text-chrome-text">
                        AES-256-GCM ∘ ARX-512 ∘ AES-256-GCM
                      </code>{' '}
                      cascade using 3 independent HKDF-SHA256 keys, a pure 32-bit integer chaotic
                      stream mixer (zero floats), and a rotating RAM key shield. Unlock via
                      Passcode, FIDO2 hardware key, or USB key. Includes a re-authenticated
                      Password Manager with inline Shadow DOM autofill, 30s clipboard auto-clear,
                      Encrypted Notes, and <code className="font-mono">.scryvault</code> File
                      Locker.
                    </p>
                  </div>

                  <div className="rounded-xl border border-chrome-border bg-chrome-bg p-4 space-y-1.5">
                    <div className="font-semibold text-chrome-text">
                      2. Eye Pokers Ad &amp; Tracker Blocker
                    </div>
                    <p className="text-[11px] leading-relaxed text-chrome-muted">
                      Blocks 340+ ad, tracker, and anti-adblock networks, rotating ad-recovery
                      proxy shards, third-party telemetry pings, YouTube ad payloads, and dynamic
                      sticky banners. Strips 35+ tracking URL parameters (UTM, fbclid, gclid),
                      trims cross-origin Referers, and auto-renews community &amp; custom filter
                      lists every 24 hours.
                    </p>
                  </div>

                  <div className="rounded-xl border border-chrome-border bg-chrome-bg p-4 space-y-1.5">
                    <div className="font-semibold text-chrome-text">
                      3. SCRY VPN, Kill Switch &amp; Encrypted DNS
                    </div>
                    <p className="text-[11px] leading-relaxed text-chrome-muted">
                      Bundles the official Tor Expert runtime for free 3-hop onion routing across
                      24 live-verified countries with one-click circuit rotation, plus a 3rd-Party
                      SOCKS5/HTTP/HTTPS proxy mode. Includes a fail-closed Kill Switch (blocks all
                      non-local traffic &amp; DNS if the tunnel drops), WebRTC UDP IP leak guard,
                      HTTPS-Only upgrades, and DNS-over-HTTPS (Quad9, Mullvad, AdGuard, Cloudflare).
                    </p>
                  </div>

                  <div className="rounded-xl border border-chrome-border bg-chrome-bg p-4 space-y-1.5">
                    <div className="font-semibold text-chrome-text">
                      4. Zero-Plaintext Storage &amp; Emergency Wipe
                    </div>
                    <p className="text-[11px] leading-relaxed text-chrome-muted">
                      History, bookmarks, and saved sessions are never written as plaintext JSON
                      (encrypted inside your ARX-512 Vault, or Windows DPAPI{' '}
                      <code className="font-mono">safeStorage</code> before Vault setup). Danger
                      Zone adds a customizable Failed-Attempt Self-Destruct (Attempt Blocker), a
                      Dead Man&apos;s Switch (10s – 10 years), and Scorched Earth cryptographic
                      shredding.
                    </p>
                  </div>

                  <div className="rounded-xl border border-chrome-border bg-chrome-bg p-4 space-y-1.5">
                    <div className="font-semibold text-chrome-text">
                      5. Hardened Isolation &amp; Anti-Fingerprinting
                    </div>
                    <p className="text-[11px] leading-relaxed text-chrome-muted">
                      Enforces global OS sandboxing (<code className="font-mono">enableSandbox</code>
                      ), <code className="font-mono">contextIsolation</code>, strict Chrome CSP (
                      <code className="font-mono">connect-src &apos;none&apos;</code>),{' '}
                      <code className="font-mono">&lt;webview&gt;</code> blocking, ARX-scrambled V8
                      bytecode (<code className="font-mono">main.scrybc</code>), and locked
                      Electron Fuses. Replaces Electron UA/Client Hints with{' '}
                      <code className="font-mono">SCRY/1.0</code>, sends{' '}
                      <code className="font-mono">Sec-GPC: 1</code>, and blocks unsolicited
                      Passkey/Windows Security popups.
                    </p>
                  </div>

                  <div className="rounded-xl border border-chrome-border bg-chrome-bg p-4 space-y-1.5">
                    <div className="font-semibold text-chrome-text">
                      6. Workspace, Plugins &amp; Zero Telemetry
                    </div>
                    <p className="text-[11px] leading-relaxed text-chrome-muted">
                      Includes Arc-style collapsible color-coded Workspace Tab Groups in the
                      vertical sidebar, Chrome/Firefox/Edge HTML Bookmark Import &amp; Export,
                      Per-Site Permission prompts (or strict Block Everything mode), Zip-Slip
                      protected custom Chromium Plugin uploads, native web right-click menus, and
                      zero analytics or background phone-home endpoints.
                    </p>
                  </div>
                </div>
              </section>

              {/* Built-in Privacy Guarantees */}
              <section className="rounded-2xl border border-chrome-border bg-chrome-surface p-6 space-y-3">
                <h3 className="text-sm font-semibold text-chrome-text">Privacy Guarantees</h3>
                <ul className="space-y-2 text-xs text-chrome-muted">
                  <li className="flex items-center gap-2">
                    <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    <span>
                      Zero plaintext history, bookmarks, or saved sessions on disk (ARX-512 Vault or
                      Windows DPAPI encrypted).
                    </span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    <span>
                      WebRTC non-proxied UDP IP leaks blocked at the Chromium engine level.
                    </span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    <span>
                      Fail-closed VPN Kill Switch, HTTPS-Only upgrades, and Zip-Slip protected
                      plugin installer.
                    </span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    <span>
                      No analytics, crash reporters, or background phone-home endpoints.
                    </span>
                  </li>
                </ul>
              </section>

              {/* Opt-in Engine & Browser Update Checker */}
              <section className="rounded-2xl border border-chrome-border bg-chrome-surface p-6 space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-chrome-text">
                    Engine &amp; Browser Updates (Opt-In)
                  </h3>
                  <p className="mt-0.5 text-[11px] text-chrome-muted">
                    SCRY never phones home automatically. Enter your GitHub repository (
                    <code className="font-mono">owner/repo</code>) and click Check for Updates to
                    verify if a newer Chromium/SCRY release is published.
                  </p>
                </div>

                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const repo = updateRepoDraft.trim();
                    await updateSettings({ updateRepo: repo });
                    if (!repo) {
                      showToast('Enter a GitHub owner/repo first.', 'error');
                      return;
                    }
                    setCheckingUpdate(true);
                    try {
                      const res = await window.browserAPI.updater.check(repo);
                      if (res.ok && res.data) {
                        setUpdateResult(res.data);
                        showToast(
                          res.data.updateAvailable
                            ? `Update available: SCRY v${res.data.latestVersion}`
                            : `SCRY v${res.data.currentVersion} is up to date.`
                        );
                      } else {
                        showToast(res.error ?? 'Update check failed.', 'error');
                      }
                    } finally {
                      setCheckingUpdate(false);
                    }
                  }}
                  className="flex flex-wrap gap-2"
                >
                  <input
                    type="text"
                    value={updateRepoDraft}
                    onChange={(e) => setUpdateRepoDraft(e.target.value)}
                    placeholder="your-username/scry-browser"
                    className="min-w-[200px] flex-1 rounded-lg border border-chrome-border bg-chrome-bg px-3 py-1.5 font-mono text-xs text-chrome-text focus:border-chrome-accent focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={checkingUpdate}
                    className="rounded-lg bg-chrome-accent px-4 py-1.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
                  >
                    {checkingUpdate ? 'Checking...' : 'Check for Updates'}
                  </button>
                </form>

                {updateResult && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-chrome-border bg-chrome-bg px-3.5 py-2.5 text-xs">
                    <div>
                      {updateResult.updateAvailable ? (
                        <span className="font-semibold text-emerald-400">
                          New version available: v{updateResult.latestVersion} (current: v
                          {updateResult.currentVersion})
                        </span>
                      ) : (
                        <span className="text-chrome-text">
                          You are up to date (v{updateResult.currentVersion}).
                        </span>
                      )}
                    </div>
                    {updateResult.updateAvailable && (
                      <button
                        type="button"
                        onClick={() =>
                          void window.browserAPI.tabs.create({
                            url: updateResult.downloadUrl ?? updateResult.releaseUrl,
                          })
                        }
                        className="rounded-md bg-emerald-500/20 border border-emerald-500/40 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/30"
                      >
                        Download Update
                      </button>
                    )}
                  </div>
                )}
              </section>

              {/* Quick Actions */}
              <section className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setActiveSection('vault')}
                  className="rounded-lg border border-chrome-border bg-chrome-surface px-3.5 py-2 text-xs font-medium text-chrome-text hover:bg-chrome-hover transition-colors"
                >
                  Open Encryption Suite
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void window.browserAPI.tabs.create({ url: INTERNAL_URLS.bookmarks })
                  }
                  className="rounded-lg border border-chrome-border bg-chrome-surface px-3.5 py-2 text-xs font-medium text-chrome-text hover:bg-chrome-hover transition-colors"
                >
                  Bookmarks Manager
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void window.browserAPI.tabs.create({ url: INTERNAL_URLS.history })
                  }
                  className="rounded-lg border border-chrome-border bg-chrome-surface px-3.5 py-2 text-xs font-medium text-chrome-text hover:bg-chrome-hover transition-colors"
                >
                  Browsing History
                </button>
                <button
                  type="button"
                  onClick={() => void window.browserAPI.window.openPrivateWindow()}
                  className="rounded-lg border border-chrome-border bg-chrome-surface px-3.5 py-2 text-xs font-medium text-chrome-text hover:bg-chrome-hover transition-colors"
                >
                  New Private Window
                </button>
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

interface ToggleSwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  ariaLabel: string;
}

const ToggleSwitch: React.FC<ToggleSwitchProps> = ({ checked, onChange, ariaLabel }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    onClick={() => onChange(!checked)}
    className={[
      'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors',
      checked ? 'bg-chrome-accent' : 'bg-chrome-active',
    ].join(' ')}
  >
    <span
      className={[
        'inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform',
        checked ? 'translate-x-4' : 'translate-x-1',
      ].join(' ')}
    />
  </button>
);
