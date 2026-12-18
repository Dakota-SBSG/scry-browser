import {
  MAX_DEADMAN_DURATION_MS,
  MIN_DEADMAN_DURATION_MS,
  SEARCH_ENGINES,
} from '@shared/constants';
import type {
  BrowserSettings,
  ClearBrowsingDataOptions,
  DeadManCheckInMode,
  DeadManSwitchConfigInput,
  LayoutMode,
  QuickLink,
  SearchEngineId,
  ThemeMode,
  VaultUnlockMode,
  ViewportBounds,
} from '@shared/types';
import { isSafeNavigableUrl } from '@shared/urlParser';

const VALID_THEMES = new Set<ThemeMode>(['dark', 'light', 'system']);
const VALID_LAYOUTS = new Set<LayoutMode>(['horizontal', 'vertical']);
const VALID_UNLOCK_MODES = new Set<VaultUnlockMode>([
  'passcode',
  'usb',
  'passcode-or-usb',
  'passcode-and-usb',
]);
const VALID_DEADMAN_MODES = new Set<DeadManCheckInMode>(['activity', 'explicit']);
const VALID_SEARCH_ENGINES = new Set<SearchEngineId>(
  Object.keys(SEARCH_ENGINES) as SearchEngineId[]
);

export function asString(value: unknown, maxLength = 4096): string | null {
  if (typeof value !== 'string') return null;
  if (value.length > maxLength) return value.slice(0, maxLength);
  return value;
}

export function asNonEmptyString(value: unknown, maxLength = 4096): string | null {
  const s = asString(value, maxLength);
  if (s === null) return null;
  const trimmed = s.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function asOptionalString(value: unknown, maxLength = 4096): string | undefined {
  if (value === undefined || value === null) return undefined;
  return asString(value, maxLength) ?? undefined;
}

export function asBoolean(value: unknown, fallback = false): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

export function asInteger(value: unknown, min: number, max: number): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const int = Math.round(value);
  if (int < min || int > max) return null;
  return int;
}

export function asBoundedNumber(value: unknown, min: number, max: number): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.min(max, Math.max(min, value));
}

export function asStringArray(
  value: unknown,
  maxItems = 500,
  maxItemLength = 256
): string[] | null {
  if (!Array.isArray(value)) return null;
  const result: string[] = [];
  for (let i = 0; i < Math.min(value.length, maxItems); i++) {
    const item = asNonEmptyString(value[i], maxItemLength);
    if (item) result.push(item);
  }
  return result;
}

export function asViewportBounds(value: unknown): ViewportBounds | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const x = asInteger(record.x, 0, 16384);
  const y = asInteger(record.y, 0, 16384);
  const width = asInteger(record.width, 0, 16384);
  const height = asInteger(record.height, 0, 16384);
  if (x === null || y === null || width === null || height === null) return null;
  return { x, y, width, height };
}

export function asClearBrowsingDataOptions(value: unknown): ClearBrowsingDataOptions | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  return {
    cache: asBoolean(record.cache, false),
    cookies: asBoolean(record.cookies, false),
    history: asBoolean(record.history, false),
  };
}

export function asHostname(value: unknown): string | null {
  const raw = asNonEmptyString(value, 255);
  if (!raw) return null;
  const normalized = raw.toLowerCase();
  if (!/^[a-z0-9.-]+$/.test(normalized) || normalized.startsWith('.') || normalized.endsWith('.')) {
    return null;
  }
  return normalized;
}

export function asSettingsPatch(value: unknown): Partial<BrowserSettings> {
  if (!value || typeof value !== 'object') return {};
  const record = value as Record<string, unknown>;
  const patch: Partial<BrowserSettings> = {};

  if (typeof record.theme === 'string' && VALID_THEMES.has(record.theme as ThemeMode)) {
    patch.theme = record.theme as ThemeMode;
  }
  if (
    typeof record.searchEngine === 'string' &&
    VALID_SEARCH_ENGINES.has(record.searchEngine as SearchEngineId)
  ) {
    patch.searchEngine = record.searchEngine as SearchEngineId;
  }
  if (typeof record.adBlockerEnabled === 'boolean') {
    patch.adBlockerEnabled = record.adBlockerEnabled;
  }
  if (Array.isArray(record.adBlockerAllowlist)) {
    const cleanHosts = new Set<string>();
    for (const item of record.adBlockerAllowlist.slice(0, 500)) {
      const host = asHostname(item);
      if (host) cleanHosts.add(host);
    }
    patch.adBlockerAllowlist = Array.from(cleanHosts);
  }
  if (typeof record.homepageUrl === 'string' && isSafeNavigableUrl(record.homepageUrl)) {
    patch.homepageUrl = record.homepageUrl.trim();
  }
  if (typeof record.layoutMode === 'string' && VALID_LAYOUTS.has(record.layoutMode as LayoutMode)) {
    patch.layoutMode = record.layoutMode as LayoutMode;
  }
  if (typeof record.showBookmarksBar === 'boolean') {
    patch.showBookmarksBar = record.showBookmarksBar;
  }
  if (
    record.startupBehavior === 'newtab' ||
    record.startupBehavior === 'continue' ||
    record.startupBehavior === 'specific'
  ) {
    patch.startupBehavior = record.startupBehavior;
  }
  if (Array.isArray(record.startupUrls)) {
    const urls: string[] = [];
    for (const item of record.startupUrls.slice(0, 20)) {
      if (typeof item === 'string' && isSafeNavigableUrl(item.trim())) {
        urls.push(item.trim());
      }
    }
    patch.startupUrls = urls;
  }
  if (typeof record.launchOnWindowsStartup === 'boolean') {
    patch.launchOnWindowsStartup = record.launchOnWindowsStartup;
  }
  if (typeof record.httpsOnlyMode === 'boolean') {
    patch.httpsOnlyMode = record.httpsOnlyMode;
  }
  if (typeof record.clearOnExit === 'boolean') {
    patch.clearOnExit = record.clearOnExit;
  }
  if (typeof record.defaultZoomPercent === 'number' && Number.isFinite(record.defaultZoomPercent)) {
    const clamped = Math.round(Math.min(200, Math.max(50, record.defaultZoomPercent)));
    patch.defaultZoomPercent = clamped;
  }
  if (typeof record.attemptWipeEnabled === 'boolean') {
    patch.attemptWipeEnabled = record.attemptWipeEnabled;
  }
  if (
    typeof record.attemptWipeMaxAttempts === 'number' &&
    Number.isFinite(record.attemptWipeMaxAttempts)
  ) {
    patch.attemptWipeMaxAttempts = Math.round(Math.min(50, Math.max(1, record.attemptWipeMaxAttempts)));
  }
  if (
    record.dohProvider === 'quad9' ||
    record.dohProvider === 'mullvad' ||
    record.dohProvider === 'cloudflare' ||
    record.dohProvider === 'adguard' ||
    record.dohProvider === 'off'
  ) {
    patch.dohProvider = record.dohProvider;
  }
  if (record.permissionDefaultMode === 'ask' || record.permissionDefaultMode === 'block-all') {
    patch.permissionDefaultMode = record.permissionDefaultMode;
  }
  if (Array.isArray(record.sitePermissions)) {
    const clean: BrowserSettings['sitePermissions'] = [];
    for (const item of record.sitePermissions.slice(0, 200)) {
      if (!item || typeof item !== 'object') continue;
      const r = item as Record<string, unknown>;
      const origin = asNonEmptyString(r.origin, 255);
      const permission = asNonEmptyString(r.permission, 64);
      const decision = r.decision === 'allow' ? 'allow' : r.decision === 'deny' ? 'deny' : null;
      if (origin && permission && decision) {
        clean.push({ origin, permission, decision });
      }
    }
    patch.sitePermissions = clean;
  }
  if (typeof record.askToSavePasswords === 'boolean') {
    patch.askToSavePasswords = record.askToSavePasswords;
  }
  if (typeof record.blockWebAuthnPrompts === 'boolean') {
    patch.blockWebAuthnPrompts = record.blockWebAuthnPrompts;
  }
  if (
    typeof record.clipboardClearSeconds === 'number' &&
    Number.isFinite(record.clipboardClearSeconds)
  ) {
    patch.clipboardClearSeconds = Math.round(
      Math.min(300, Math.max(0, record.clipboardClearSeconds))
    );
  }
  if (typeof record.updateRepo === 'string') {
    const clean = record.updateRepo.trim();
    if (clean === '' || /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(clean)) {
      patch.updateRepo = clean;
    }
  }

  return patch;
}

export function asQuickLinks(value: unknown): QuickLink[] | null {
  if (!Array.isArray(value)) return null;
  const links: QuickLink[] = [];
  for (const item of value.slice(0, 24)) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    const id = asNonEmptyString(record.id, 100);
    const title = asNonEmptyString(record.title, 120);
    const url = asNonEmptyString(record.url, 2048);
    if (id && title && url && isSafeNavigableUrl(url)) {
      links.push({ id, title, url });
    }
  }
  return links;
}

export function asVaultUnlockMode(value: unknown): VaultUnlockMode | null {
  if (typeof value !== 'string') return null;
  return VALID_UNLOCK_MODES.has(value as VaultUnlockMode) ? (value as VaultUnlockMode) : null;
}

export function asDeadManSwitchConfig(value: unknown): DeadManSwitchConfigInput | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  if (typeof record.enabled !== 'boolean') return null;
  const durationMs = asInteger(record.durationMs, MIN_DEADMAN_DURATION_MS, MAX_DEADMAN_DURATION_MS);
  if (durationMs === null) return null;

  const checkInMode =
    typeof record.checkInMode === 'string' &&
    VALID_DEADMAN_MODES.has(record.checkInMode as DeadManCheckInMode)
      ? (record.checkInMode as DeadManCheckInMode)
      : undefined;

  return {
    enabled: record.enabled,
    durationMs,
    checkInMode,
    relaunchAfterNuke:
      typeof record.relaunchAfterNuke === 'boolean' ? record.relaunchAfterNuke : undefined,
    backgroundWatchdog:
      typeof record.backgroundWatchdog === 'boolean' ? record.backgroundWatchdog : undefined,
    confirmed: typeof record.confirmed === 'boolean' ? record.confirmed : undefined,
  };
}
