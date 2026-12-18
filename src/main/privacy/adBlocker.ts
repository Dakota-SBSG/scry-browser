import type { OnBeforeRequestListenerDetails, Session } from 'electron';
import { BLOCKED_DOMAINS, BLOCKED_URL_PATTERNS } from './blocklist';
import { stripTrackingParams } from './urlSanitizer';
import type { SettingsStore } from '../storage/settingsStore';

export interface RequestOwnerContext {
  pageHostname: string | null;
  onBlocked: (domain: string) => void;
}

export interface SessionGuardHooks {
  isChromeWebContents: (webContentsId: number) => boolean;
  resolveOwnerTab: (webContentsId: number) => RequestOwnerContext | null;
}

let customBlockedDomains = new Set<string>();

export function setCustomBlockedDomains(domains: Set<string>): void {
  customBlockedDomains = domains;
}

export function matchBlockedDomain(hostname: string): string | null {
  const normalized = hostname.toLowerCase();
  const parts = normalized.split('.');
  for (let i = 0; i < parts.length - 1; i++) {
    const candidate = parts.slice(i).join('.');
    if (BLOCKED_DOMAINS.has(candidate) || customBlockedDomains.has(candidate)) {
      return candidate;
    }
  }
  return null;
}

export function evaluateRequestBlock(
  requestUrl: string,
  pageHostname: string | null,
  resourceType?: string
): { blocked: boolean; matchedDomain: string | null } {
  let parsed: URL;
  try {
    parsed = new URL(requestUrl);
  } catch {
    return { blocked: false, matchedDomain: null };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { blocked: false, matchedDomain: null };
  }

  const reqHost = parsed.hostname.toLowerCase();
  const isFirstParty =
    pageHostname !== null &&
    (reqHost === pageHostname || reqHost.endsWith(`.${pageHostname}`));

  // Block third-party navigator.sendBeacon / <a ping> telemetry pings
  if (resourceType === 'ping' && !isFirstParty) {
    return { blocked: true, matchedDomain: reqHost };
  }

  // Heuristic: block third-party numbered ad-recovery proxy shards (e.g. 0..9.<slug>.<proxy>.com)
  if (!isFirstParty && /^[0-9]\.[a-z0-9-]{3,}\.[a-z0-9-]{4,}\.(?:com|net|io|cc|org)$/i.test(reqHost)) {
    return { blocked: true, matchedDomain: reqHost };
  }

  const matched = matchBlockedDomain(reqHost);
  if (matched) {
    // Allow first-party domain itself if user intentionally navigated to it
    if (pageHostname && (reqHost === pageHostname || pageHostname.endsWith(`.${matched}`))) {
      return { blocked: false, matchedDomain: null };
    }
    return { blocked: true, matchedDomain: matched };
  }

  for (const pattern of BLOCKED_URL_PATTERNS) {
    if (pattern.test(parsed.pathname + parsed.search)) {
      return { blocked: true, matchedDomain: reqHost };
    }
  }

  return { blocked: false, matchedDomain: null };
}

export class AdBlocker {
  private attachedSessions = new WeakSet<Session>();

  constructor(private readonly settingsStore: SettingsStore) {}

  attachToSession(ses: Session, hooks: SessionGuardHooks): void {
    if (this.attachedSessions.has(ses)) return;
    this.attachedSessions.add(ses);

    ses.webRequest.onBeforeRequest((details: OnBeforeRequestListenerDetails, callback) => {
      const wcId = details.webContentsId;
      const isChrome = typeof wcId === 'number' && hooks.isChromeWebContents(wcId);

      // Security requirement: Block file:// requests originating from untrusted web content views
      if (!isChrome && details.url.trim().toLowerCase().startsWith('file:')) {
        callback({ cancel: true });
        return;
      }

      // Never filter requests originating from the browser chrome itself
      if (isChrome) {
        callback({ cancel: false });
        return;
      }

      const settings = this.settingsStore.getAll();

      // HTTPS-Only Mode: upgrade insecure http:// mainFrame navigations to https://
      // (excluding localhost and private LAN hosts)
      if (details.resourceType === 'mainFrame' && settings.httpsOnlyMode && details.url.startsWith('http://')) {
        try {
          const parsed = new URL(details.url);
          const h = parsed.hostname.toLowerCase();
          const isLocal =
            h === 'localhost' ||
            h === '::1' ||
            h === '[::1]' ||
            h.endsWith('.local') ||
            /^127\./.test(h) ||
            /^10\./.test(h) ||
            /^169\.254\./.test(h) ||
            /^192\.168\./.test(h) ||
            /^172\.(1[6-9]|2\d|3[01])\./.test(h);
          if (!isLocal) {
            parsed.protocol = 'https:';
            callback({ redirectURL: parsed.toString() });
            return;
          }
        } catch {
          // Ignore malformed URL
        }
      }

      if (!settings.adBlockerEnabled) {
        callback({ cancel: false });
        return;
      }

      const owner = typeof wcId === 'number' ? hooks.resolveOwnerTab(wcId) : null;
      const pageHostname = owner?.pageHostname ?? null;

      // Top-level navigation: never block, but strip cross-site tracking query params (utm_*, fbclid, gclid, etc.)
      if (details.resourceType === 'mainFrame') {
        if (details.method === 'GET') {
          let targetHost: string | null = null;
          try {
            targetHost = new URL(details.url).hostname.toLowerCase();
          } catch {
            targetHost = null;
          }
          if (!targetHost || !settings.adBlockerAllowlist.includes(targetHost)) {
            const stripped = stripTrackingParams(details.url);
            if (stripped && stripped.cleanedUrl !== details.url) {
              owner?.onBlocked(`tracking-params (${stripped.removedCount})`);
              callback({ redirectURL: stripped.cleanedUrl });
              return;
            }
          }
        }
        callback({ cancel: false });
        return;
      }

      if (pageHostname && settings.adBlockerAllowlist.includes(pageHostname)) {
        callback({ cancel: false });
        return;
      }

      const verdict = evaluateRequestBlock(details.url, pageHostname, details.resourceType);
      if (verdict.blocked) {
        owner?.onBlocked(verdict.matchedDomain ?? 'tracker');
        callback({ cancel: true });
        return;
      }

      callback({ cancel: false });
    });
  }
}
