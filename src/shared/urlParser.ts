import { INTERNAL_URLS, SEARCH_ENGINES } from './constants';
import type { InternalPageType, SearchEngineId } from './types';

const BLOCKED_SCHEMES = new Set([
  'file:',
  'javascript:',
  'vbscript:',
  'data:',
  'chrome:',
  'chrome-extension:',
  'devtools:',
  'edge:',
]);

const IPV4_REGEX =
  /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?::\d{1,5})?(?:\/.*)?$/;

const IPV6_REGEX = /^\[[0-9a-fA-F:]+\](?::\d{1,5})?(?:\/.*)?$/;

const LOCALHOST_REGEX = /^localhost(?::\d{1,5})?(?:\/.*)?$/i;

// Matches domain-like inputs without spaces: example.com, sub.domain.co.uk/path?a=1
const DOMAIN_REGEX =
  /^(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}(?::\d{1,5})?(?:[/?#].*)?$/;

export function parseInternalUrl(raw: string): InternalPageType | null {
  const normalized = raw.trim().toLowerCase().replace(/\/+$/, '');
  if (
    normalized === INTERNAL_URLS.newtab ||
    normalized === 'lookingglass://newtab' ||
    normalized === 'aether://newtab'
  ) {
    return 'newtab';
  }
  if (
    normalized === INTERNAL_URLS.history ||
    normalized === 'lookingglass://history' ||
    normalized === 'aether://history'
  ) {
    return 'history';
  }
  if (
    normalized === INTERNAL_URLS.bookmarks ||
    normalized === 'lookingglass://bookmarks' ||
    normalized === 'aether://bookmarks'
  ) {
    return 'bookmarks';
  }
  if (
    normalized === INTERNAL_URLS.settings ||
    normalized === 'lookingglass://settings' ||
    normalized === 'aether://settings'
  ) {
    return 'settings';
  }
  if (
    normalized === INTERNAL_URLS.vault ||
    normalized === 'lookingglass://vault' ||
    normalized === 'aether://vault'
  ) {
    return 'vault';
  }
  return null;
}

export function isInternalUrl(raw: string): boolean {
  return parseInternalUrl(raw) !== null;
}

export function getInternalPageTitle(page: InternalPageType): string {
  switch (page) {
    case 'newtab':
      return 'New Tab';
    case 'history':
      return 'History';
    case 'bookmarks':
      return 'Bookmarks';
    case 'settings':
      return 'Settings';
    case 'vault':
      return 'Encryption Vault';
  }
}

export function isBlockedScheme(raw: string): boolean {
  const trimmed = raw.trim().toLowerCase();
  const colonIdx = trimmed.indexOf(':');
  if (colonIdx <= 0) return false;
  const scheme = trimmed.slice(0, colonIdx + 1);
  return BLOCKED_SCHEMES.has(scheme);
}

export function isSafeNavigableUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 8192) return false;
  if (isInternalUrl(trimmed)) return true;
  if (isBlockedScheme(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export type OmniboxResolution =
  | { ok: true; url: string; kind: 'internal' | 'url' | 'search' }
  | { ok: false; reason: string };

export function resolveOmniboxInput(
  rawInput: string,
  searchEngineId: SearchEngineId = 'duckduckgo'
): OmniboxResolution {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { ok: true, url: INTERNAL_URLS.newtab, kind: 'internal' };
  }
  if (trimmed.length > 4096) {
    return { ok: false, reason: 'Input exceeds maximum allowed length.' };
  }

  // Explicitly block file:// and dangerous schemes
  if (isBlockedScheme(trimmed)) {
    return {
      ok: false,
      reason: 'Navigation to local file:// or restricted protocols is blocked for security.',
    };
  }

  // Internal scry:// protocol (plus legacy lookingglass:// and aether:// aliases)
  const internalPage = parseInternalUrl(trimmed);
  if (internalPage) {
    return { ok: true, url: INTERNAL_URLS[internalPage], kind: 'internal' };
  }

  // Explicit http:// or https://
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return { ok: true, url: parsed.toString(), kind: 'url' };
      }
    } catch {
      // Fall through to search
    }
  }

  // No whitespace => check localhost, IP, or bare domain
  if (!/\s/.test(trimmed)) {
    if (LOCALHOST_REGEX.test(trimmed) || IPV4_REGEX.test(trimmed) || IPV6_REGEX.test(trimmed)) {
      const candidate = `http://${trimmed}`;
      try {
        const parsed = new URL(candidate);
        return { ok: true, url: parsed.toString(), kind: 'url' };
      } catch {
        // Fall through
      }
    }

    if (DOMAIN_REGEX.test(trimmed)) {
      const candidate = `https://${trimmed}`;
      try {
        const parsed = new URL(candidate);
        return { ok: true, url: parsed.toString(), kind: 'url' };
      } catch {
        // Fall through
      }
    }
  }

  // Default to search engine query
  const engine = SEARCH_ENGINES[searchEngineId] ?? SEARCH_ENGINES.duckduckgo;
  const url = engine.searchUrlTemplate.replace('%s', encodeURIComponent(trimmed));
  return { ok: true, url, kind: 'search' };
}

export function getHostnameSafe(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.hostname.toLowerCase();
    }
    return null;
  } catch {
    return null;
  }
}

export function looksLikeUrl(input: string): boolean {
  const trimmed = input.trim();
  if (!trimmed || /\s/.test(trimmed)) return false;
  return (
    isInternalUrl(trimmed) ||
    /^https?:\/\//i.test(trimmed) ||
    LOCALHOST_REGEX.test(trimmed) ||
    IPV4_REGEX.test(trimmed) ||
    IPV6_REGEX.test(trimmed) ||
    DOMAIN_REGEX.test(trimmed)
  );
}
