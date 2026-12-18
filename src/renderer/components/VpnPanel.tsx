import React, { useMemo, useState } from 'react';
import {
  AlertOctagon,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Globe,
  Loader2,
  Power,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { CustomProxyScheme, VpnExitCountry, VpnMode } from '@shared/types';
import { useBrowserStore } from '../store/useBrowserStore';

interface ExitRegionGroup {
  id: string;
  name: string;
  countries: Array<{ code: VpnExitCountry; label: string; tag: string }>;
}

const EXIT_REGIONS: ExitRegionGroup[] = [
  {
    id: 'north-america',
    name: 'North America',
    countries: [{ code: 'us', label: 'United States', tag: 'US' }],
  },
  {
    id: 'europe',
    name: 'Europe',
    countries: [
      { code: 'nl', label: 'Netherlands', tag: 'NL' },
      { code: 'de', label: 'Germany', tag: 'DE' },
      { code: 'se', label: 'Sweden', tag: 'SE' },
      { code: 'at', label: 'Austria', tag: 'AT' },
      { code: 'fr', label: 'France', tag: 'FR' },
      { code: 'ro', label: 'Romania', tag: 'RO' },
      { code: 'no', label: 'Norway', tag: 'NO' },
      { code: 'pl', label: 'Poland', tag: 'PL' },
      { code: 'ch', label: 'Switzerland', tag: 'CH' },
      { code: 'lu', label: 'Luxembourg', tag: 'LU' },
      { code: 'dk', label: 'Denmark', tag: 'DK' },
      { code: 'fi', label: 'Finland', tag: 'FI' },
      { code: 'it', label: 'Italy', tag: 'IT' },
      { code: 'is', label: 'Iceland', tag: 'IS' },
      { code: 'hu', label: 'Hungary', tag: 'HU' },
      { code: 'cz', label: 'Czechia', tag: 'CZ' },
      { code: 'bg', label: 'Bulgaria', tag: 'BG' },
      { code: 'ua', label: 'Ukraine', tag: 'UA' },
      { code: 'gb', label: 'United Kingdom', tag: 'GB' },
    ],
  },
  {
    id: 'asia-africa',
    name: 'Asia-Pacific & Africa',
    countries: [
      { code: 'sg', label: 'Singapore', tag: 'SG' },
      { code: 'hk', label: 'Hong Kong', tag: 'HK' },
      { code: 'id', label: 'Indonesia', tag: 'ID' },
      { code: 'za', label: 'South Africa', tag: 'ZA' },
    ],
  },
];

export const VpnPanel: React.FC = () => {
  const vpn = useBrowserStore((s) => s.vpn);
  const setActivePanel = useBrowserStore((s) => s.setActivePanel);
  const showToast = useBrowserStore((s) => s.showToast);
  const [rotating, setRotating] = useState(false);
  const [locationQuery, setLocationQuery] = useState('');
  const [proxyScheme, setProxyScheme] = useState<CustomProxyScheme>(
    vpn.customProxy?.scheme ?? 'socks5'
  );
  const [proxyHost, setProxyHost] = useState(vpn.customProxy?.host ?? '127.0.0.1');
  const [proxyPort, setProxyPort] = useState(String(vpn.customProxy?.port ?? 1080));
  const [proxyUser, setProxyUser] = useState(vpn.customProxy?.username ?? '');
  const [proxyPass, setProxyPass] = useState('');
  const [expandedRegions, setExpandedRegions] = useState<Record<string, boolean>>({
    'north-america': true,
    europe: true,
    'asia-africa': false,
  });

  const filteredRegions = useMemo(() => {
    const q = locationQuery.trim().toLowerCase();
    if (!q) return EXIT_REGIONS;
    return EXIT_REGIONS.map((region) => ({
      ...region,
      countries: region.countries.filter(
        (c) =>
          c.label.toLowerCase().includes(q) ||
          c.tag.toLowerCase().includes(q) ||
          region.name.toLowerCase().includes(q)
      ),
    })).filter((r) => r.countries.length > 0);
  }, [locationQuery]);

  const toggleRegion = (id: string) => {
    setExpandedRegions((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const isConnected = vpn.state === 'connected';
  const isConnecting = vpn.state === 'connecting';

  const handleToggle = async () => {
    if (isConnected || isConnecting) {
      const res = await window.browserAPI.vpn.disconnect();
      if (!res.ok) showToast(res.error ?? 'Failed to disconnect VPN', 'error');
    } else {
      const res = await window.browserAPI.vpn.connect(vpn.exitCountry);
      if (!res.ok) showToast(res.error ?? 'Failed to start VPN', 'error');
    }
  };

  const handleNewIdentity = async () => {
    setRotating(true);
    try {
      const res = await window.browserAPI.vpn.newIdentity();
      if (res.ok) {
        showToast('Rotated to a new encrypted circuit.');
      } else {
        showToast(res.error ?? 'Could not rotate circuit.', 'error');
      }
    } finally {
      setRotating(false);
    }
  };

  const handleCountryChange = async (country: VpnExitCountry) => {
    const res = await window.browserAPI.vpn.setExitCountry(country);
    if (!res.ok) {
      showToast(res.error ?? 'Failed to change exit country.', 'error');
    }
  };

  const handleToggleKillSwitch = async () => {
    const next = !vpn.killSwitchEnabled;
    const res = await window.browserAPI.vpn.setKillSwitch(next);
    if (res.ok) {
      showToast(
        next
          ? 'Kill Switch armed — all non-local traffic is blocked unless VPN is connected.'
          : 'Kill Switch disarmed.'
      );
    }
  };

  const handleModeSwitch = async (mode: VpnMode) => {
    const res = await window.browserAPI.vpn.setMode(mode);
    if (!res.ok) showToast(res.error ?? 'Failed to switch VPN mode.', 'error');
  };

  const handleSaveCustomProxy = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await window.browserAPI.vpn.setCustomProxy({
      scheme: proxyScheme,
      host: proxyHost.trim(),
      port: Number.parseInt(proxyPort, 10),
      username: proxyUser.trim() || undefined,
      password: proxyPass || undefined,
    });
    if (res.ok) {
      showToast('3rd-party VPN / proxy saved. Connecting...');
      await window.browserAPI.vpn.connect();
    } else {
      showToast(res.error ?? 'Invalid proxy settings.', 'error');
    }
  };

  return (
    <aside className="flex h-full w-80 shrink-0 flex-col border-l border-chrome-border bg-chrome-bg">
      {/* Header */}
      <div className="flex h-11 items-center justify-between border-b border-chrome-border px-4">
        <div className="flex items-center gap-2">
          <Globe
            className={[
              'h-4 w-4',
              isConnected
                ? 'text-emerald-400'
                : isConnecting
                  ? 'text-amber-400 animate-pulse'
                  : 'text-chrome-muted',
            ].join(' ')}
          />
          <h2 className="text-xs font-semibold tracking-wide uppercase text-chrome-text">
            SCRY VPN
          </h2>
          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-emerald-400">
            Free
          </span>
        </div>
        <button
          type="button"
          onClick={() => setActivePanel('none')}
          aria-label="Close VPN panel"
          className="flex h-6 w-6 items-center justify-center rounded-md text-chrome-muted hover:bg-chrome-hover hover:text-chrome-text"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {/* Mode Switcher: Built-in Free Tor vs 3rd-Party VPN / Proxy */}
        <div className="grid grid-cols-2 gap-1 rounded-xl border border-chrome-border bg-chrome-surface p-1">
          <button
            type="button"
            onClick={() => void handleModeSwitch('tor')}
            className={[
              'rounded-lg px-2 py-1.5 text-[11px] font-semibold transition-colors',
              vpn.mode === 'tor'
                ? 'bg-emerald-500/15 text-emerald-400'
                : 'text-chrome-muted hover:text-chrome-text',
            ].join(' ')}
          >
            Built-in Tor
          </button>
          <button
            type="button"
            onClick={() => void handleModeSwitch('custom-proxy')}
            className={[
              'rounded-lg px-2 py-1.5 text-[11px] font-semibold transition-colors',
              vpn.mode === 'custom-proxy'
                ? 'bg-chrome-accent-soft text-chrome-accent'
                : 'text-chrome-muted hover:text-chrome-text',
            ].join(' ')}
          >
            3rd-Party VPN
          </button>
        </div>

        {/* Kill Switch Active Blocking Banner */}
        {vpn.killSwitchBlocking && (
          <div className="rounded-xl border border-red-500/40 bg-red-500/15 p-3 text-xs text-red-300 space-y-1.5">
            <div className="flex items-center gap-1.5 font-semibold text-red-400">
              <AlertOctagon className="h-4 w-4 shrink-0" />
              <span>Kill Switch Active — Traffic Blocked</span>
            </div>
            <p className="text-[11px] leading-relaxed text-red-200/85">
              All non-local web requests and DNS lookups are blocked to prevent IP leaks. Connect
              SCRY VPN or disarm the Kill Switch to resume browsing.
            </p>
          </div>
        )}

        {/* Main Power Card */}
        <div className="flex flex-col items-center rounded-xl border border-chrome-border bg-chrome-surface p-4 text-center">
          <button
            type="button"
            disabled={!vpn.binaryAvailable}
            onClick={() => void handleToggle()}
            className={[
              'flex h-16 w-16 items-center justify-center rounded-full border-2 transition-all disabled:opacity-40',
              isConnected
                ? 'border-emerald-400 bg-emerald-500/15 text-emerald-400 shadow-[0_0_24px_rgba(16,185,129,0.28)] hover:bg-emerald-500/25'
                : isConnecting
                  ? 'border-amber-400 bg-amber-500/15 text-amber-400'
                  : 'border-chrome-border bg-chrome-bg text-chrome-muted hover:border-chrome-accent hover:text-chrome-text',
            ].join(' ')}
            aria-label={isConnected || isConnecting ? 'Disconnect VPN' : 'Connect VPN'}
          >
            {isConnecting ? (
              <Loader2 className="h-7 w-7 animate-spin" />
            ) : (
              <Power className="h-7 w-7" />
            )}
          </button>

          <div className="mt-3 text-sm font-semibold text-chrome-text">
            {isConnected
              ? 'Protected'
              : isConnecting
                ? `Connecting (${vpn.bootstrapProgress}%)`
                : 'Disconnected'}
          </div>
          <div className="mt-0.5 text-[11px] text-chrome-muted">
            {vpn.errorMessage
              ? vpn.errorMessage
              : isConnected
                ? '3-hop encrypted Tor onion routing active'
                : isConnecting
                  ? vpn.bootstrapSummary ?? 'Establishing encrypted circuit...'
                  : 'Click to mask your IP via free Tor routing'}
          </div>

          {isConnecting && (
            <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-chrome-bg">
              <div
                className="h-full rounded-full bg-amber-400 transition-all duration-300"
                style={{ width: `${Math.max(8, vpn.bootstrapProgress)}%` }}
              />
            </div>
          )}
        </div>

        {/* Exit IP & Circuit Controls */}
        {isConnected && (
          <div className="rounded-xl border border-chrome-border bg-chrome-surface p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium uppercase tracking-wider text-chrome-muted">
                Masked Exit IP
              </span>
              {vpn.isTorVerified && (
                <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-400">
                  <CheckCircle2 className="h-3 w-3" />
                  Verified
                </span>
              )}
            </div>
            <div className="font-mono text-sm font-semibold text-chrome-text">
              {vpn.exitIp ?? 'Resolving exit IP...'}
            </div>
            <button
              type="button"
              disabled={rotating}
              onClick={() => void handleNewIdentity()}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-chrome-border bg-chrome-bg px-3 py-1.5 text-xs font-medium text-chrome-text hover:bg-chrome-hover disabled:opacity-50 transition-colors"
            >
              <RefreshCw className={rotating ? 'h-3.5 w-3.5 animate-spin' : 'h-3.5 w-3.5'} />
              <span>{rotating ? 'Rotating Circuit...' : 'New Circuit (Change IP)'}</span>
            </button>
          </div>
        )}

        {/* Kill Switch Toggle */}
        <div className="flex items-center justify-between rounded-xl border border-chrome-border bg-chrome-surface p-3.5">
          <div className="pr-3">
            <div className="text-xs font-semibold text-chrome-text">Kill Switch</div>
            <div className="mt-0.5 text-[11px] text-chrome-muted">
              Fail-closed guard: blocks all traffic if VPN drops
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={vpn.killSwitchEnabled}
            aria-label="Toggle VPN Kill Switch"
            onClick={() => void handleToggleKillSwitch()}
            className={[
              'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors',
              vpn.killSwitchEnabled ? 'bg-red-500' : 'bg-chrome-active',
            ].join(' ')}
          >
            <span
              className={[
                'inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform',
                vpn.killSwitchEnabled ? 'translate-x-4' : 'translate-x-1',
              ].join(' ')}
            />
          </button>
        </div>

        {/* 3rd-Party VPN / Custom Proxy Configuration OR Tor Exit Locations */}
        {vpn.mode === 'custom-proxy' ? (
          <form
            onSubmit={(e) => void handleSaveCustomProxy(e)}
            className="rounded-xl border border-chrome-border bg-chrome-surface p-3.5 space-y-2.5"
          >
            <div className="text-[11px] font-medium uppercase tracking-wider text-chrome-muted">
              3rd-Party VPN / Proxy Setup
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {(['socks5', 'http', 'https'] as CustomProxyScheme[]).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setProxyScheme(s)}
                  className={[
                    'rounded-lg border py-1 text-[11px] font-mono uppercase transition-colors',
                    proxyScheme === s
                      ? 'border-chrome-accent bg-chrome-accent-soft text-chrome-accent font-semibold'
                      : 'border-chrome-border bg-chrome-bg text-chrome-muted hover:text-chrome-text',
                  ].join(' ')}
                >
                  {s}
                </button>
              ))}
            </div>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={proxyHost}
                onChange={(e) => setProxyHost(e.target.value)}
                placeholder="Host / IP (e.g. 127.0.0.1)"
                className="min-w-0 flex-1 rounded-lg border border-chrome-border bg-chrome-bg px-2.5 py-1.5 text-xs text-chrome-text focus:border-chrome-accent focus:outline-none"
              />
              <input
                type="number"
                value={proxyPort}
                onChange={(e) => setProxyPort(e.target.value)}
                placeholder="Port"
                className="w-20 rounded-lg border border-chrome-border bg-chrome-bg px-2 py-1.5 text-xs text-chrome-text focus:border-chrome-accent focus:outline-none"
              />
            </div>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={proxyUser}
                onChange={(e) => setProxyUser(e.target.value)}
                placeholder="Username (optional)"
                className="min-w-0 flex-1 rounded-lg border border-chrome-border bg-chrome-bg px-2.5 py-1.5 text-xs text-chrome-text focus:border-chrome-accent focus:outline-none"
              />
              <input
                type="password"
                value={proxyPass}
                onChange={(e) => setProxyPass(e.target.value)}
                placeholder="Password"
                className="min-w-0 flex-1 rounded-lg border border-chrome-border bg-chrome-bg px-2.5 py-1.5 text-xs text-chrome-text focus:border-chrome-accent focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="w-full rounded-lg bg-chrome-accent py-1.5 text-xs font-medium text-white hover:opacity-90 transition-opacity"
            >
              Save &amp; Connect Proxy
            </button>
          </form>
        ) : (
          <div className="rounded-xl border border-chrome-border bg-chrome-surface p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium uppercase tracking-wider text-chrome-muted">
              Exit Location
            </span>
            <span className="text-[10px] text-chrome-muted">24 verified countries</span>
          </div>

          {/* Search box */}
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-chrome-muted" />
            <input
              type="text"
              value={locationQuery}
              onChange={(e) => setLocationQuery(e.target.value)}
              placeholder="Search region or country..."
              className="w-full rounded-lg border border-chrome-border bg-chrome-bg py-1.5 pl-8 pr-2.5 text-[11px] text-chrome-text placeholder:text-chrome-muted/70 focus:border-chrome-accent focus:outline-none"
            />
          </div>

          {/* Fastest Auto option */}
          <button
            type="button"
            onClick={() => void handleCountryChange('auto')}
            className={[
              'flex w-full items-center justify-between rounded-lg border px-2.5 py-1.5 text-left text-[11px] transition-colors',
              vpn.exitCountry === 'auto'
                ? 'border-emerald-500/60 bg-emerald-500/10 text-emerald-300 font-medium'
                : 'border-chrome-border bg-chrome-bg text-chrome-text hover:bg-chrome-hover',
            ].join(' ')}
          >
            <span>Fastest (Auto)</span>
            <span className="font-mono text-[9px] text-chrome-muted">GLOBAL 3-HOP</span>
          </button>

          {/* Collapsible Regions -> Countries */}
          <div className="max-h-60 space-y-1.5 overflow-y-auto pr-0.5">
            {filteredRegions.map((region) => {
              const isOpen = locationQuery.trim().length > 0 || Boolean(expandedRegions[region.id]);
              return (
                <div
                  key={region.id}
                  className="rounded-lg border border-chrome-border/70 bg-chrome-bg/50"
                >
                  <button
                    type="button"
                    onClick={() => toggleRegion(region.id)}
                    className="flex w-full items-center justify-between px-2.5 py-1.5 text-[11px] font-medium text-chrome-text hover:bg-chrome-hover/60 rounded-lg transition-colors"
                  >
                    <span className="flex items-center gap-1.5">
                      {isOpen ? (
                        <ChevronDown className="h-3 w-3 text-chrome-muted" />
                      ) : (
                        <ChevronRight className="h-3 w-3 text-chrome-muted" />
                      )}
                      <span>{region.name}</span>
                    </span>
                    <span className="text-[10px] text-chrome-muted">
                      {region.countries.length}
                    </span>
                  </button>
                  {isOpen && (
                    <div className="grid grid-cols-2 gap-1 px-2 pb-2 pt-0.5">
                      {region.countries.map((c) => {
                        const selected = vpn.exitCountry === c.code;
                        return (
                          <button
                            key={c.code}
                            type="button"
                            onClick={() => void handleCountryChange(c.code)}
                            className={[
                              'flex items-center justify-between rounded-md border px-2 py-1 text-left text-[11px] transition-colors',
                              selected
                                ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300 font-medium'
                                : 'border-chrome-border/60 bg-chrome-bg text-chrome-text hover:bg-chrome-hover',
                            ].join(' ')}
                          >
                            <span className="truncate">{c.label}</span>
                            <span className="ml-1 shrink-0 font-mono text-[9px] text-chrome-muted">
                              {c.tag}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
        )}

        {/* Built-in Leak Protections */}
        <div className="rounded-xl border border-chrome-border bg-chrome-surface p-3.5 space-y-2">
          <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-chrome-muted">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
            <span>Tunnel Protections</span>
          </div>
          {[
            { label: 'WebRTC IP Leak Guard', active: vpn.webrtcProtected },
            { label: 'Remote DNS over SOCKS5', active: isConnected },
            { label: '3-Hop Onion Encryption', active: isConnected },
          ].map((item) => (
            <div key={item.label} className="flex items-center justify-between text-[11px]">
              <span className="text-chrome-text">{item.label}</span>
              <span
                className={[
                  'rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold',
                  item.active
                    ? 'bg-emerald-500/15 text-emerald-400'
                    : 'bg-chrome-bg text-chrome-muted',
                ].join(' ')}
              >
                {item.active ? 'ON' : 'IDLE'}
              </span>
            </div>
          ))}
        </div>
      </div>
    </aside>
  );
};
