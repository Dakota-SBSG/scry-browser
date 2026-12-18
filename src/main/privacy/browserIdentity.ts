import type { Session } from 'electron';
import { trimCrossOriginReferer } from './urlSanitizer';

export interface ScryBrowserIdentity {
  brand: 'SCRY';
  shortVersion: string;
  majorVersion: string;
  fullVersion: string;
  chromeMajorVersion: string;
  chromeFullVersion: string;
  userAgent: string;
  secChUa: string;
  secChUaFullVersionList: string;
  secChUaFullVersion: string;
}

/**
 * Builds a clean, web-compatible SCRY User-Agent & Client Hints profile
 * with all Electron and package-slug tokens completely stripped.
 */
export function buildScryIdentity(
  rawDefaultUa: string,
  appVersion = '1.0.0',
  fallbackChromeVersion = '134.0.0.0'
): ScryBrowserIdentity {
  const versionParts = appVersion
    .split('.')
    .map((p) => Number.parseInt(p, 10))
    .map((n) => (Number.isFinite(n) && n >= 0 ? n : 0));
  while (versionParts.length < 4) versionParts.push(0);
  const [maj, min, patch, rev] = versionParts;
  const majorVersion = String(maj);
  const shortVersion = `${maj}.${min}`;
  const fullVersion = `${maj}.${min}.${patch}.${rev}`;

  const chromeMatch = rawDefaultUa.match(/Chrome\/([\d.]+)/i);
  const chromeFullVersion = chromeMatch ? chromeMatch[1] : fallbackChromeVersion;
  const chromeMajorVersion = chromeFullVersion.split('.')[0] || '134';

  // Strip Electron/<ver> and internal app package slugs so sites never detect Electron
  let cleaned = rawDefaultUa
    .replace(/\s+Electron\/[^\s]+/gi, '')
    .replace(/\s+(?:scry-browser|looking-glass-browser|aether-browser)\/[^\s]+/gi, '')
    .replace(/\s+SCRY\/[^\s]+/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (!cleaned) {
    cleaned = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeFullVersion} Safari/537.36`;
  }

  const userAgent = `${cleaned} SCRY/${shortVersion}`;
  const secChUa = `"SCRY";v="${majorVersion}", "Chromium";v="${chromeMajorVersion}", "Not:A-Brand";v="24"`;
  const secChUaFullVersionList = `"SCRY";v="${fullVersion}", "Chromium";v="${chromeFullVersion}", "Not:A-Brand";v="24.0.0.0"`;
  const secChUaFullVersion = `"${fullVersion}"`;

  return {
    brand: 'SCRY',
    shortVersion,
    majorVersion,
    fullVersion,
    chromeMajorVersion,
    chromeFullVersion,
    userAgent,
    secChUa,
    secChUaFullVersionList,
    secChUaFullVersion,
  };
}

function setHeaderCaseInsensitive(
  headers: Record<string, string>,
  targetName: string,
  value: string
): void {
  const targetLower = targetName.toLowerCase();
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === targetLower) {
      headers[key] = value;
      return;
    }
  }
  headers[targetName] = value;
}

function hasHeaderCaseInsensitive(
  headers: Record<string, string>,
  targetName: string
): boolean {
  const targetLower = targetName.toLowerCase();
  return Object.keys(headers).some((k) => k.toLowerCase() === targetLower);
}

/**
 * Applies SCRY's User-Agent and Sec-CH-UA Client Hints across every outgoing
 * HTTP/HTTPS request for the given Electron session (default or private).
 */
export function applyScryIdentityToSession(
  ses: Session,
  identity: ScryBrowserIdentity
): void {
  ses.setUserAgent(identity.userAgent);

  ses.webRequest.onBeforeSendHeaders(
    { urls: ['http://*/*', 'https://*/*'] },
    (details, callback) => {
      const requestHeaders = { ...details.requestHeaders };
      setHeaderCaseInsensitive(requestHeaders, 'User-Agent', identity.userAgent);

      if (details.url.startsWith('https://') || hasHeaderCaseInsensitive(requestHeaders, 'Sec-CH-UA')) {
        setHeaderCaseInsensitive(requestHeaders, 'Sec-CH-UA', identity.secChUa);
      }
      if (hasHeaderCaseInsensitive(requestHeaders, 'Sec-CH-UA-Full-Version-List')) {
        setHeaderCaseInsensitive(
          requestHeaders,
          'Sec-CH-UA-Full-Version-List',
          identity.secChUaFullVersionList
        );
      }
      if (hasHeaderCaseInsensitive(requestHeaders, 'Sec-CH-UA-Full-Version')) {
        setHeaderCaseInsensitive(
          requestHeaders,
          'Sec-CH-UA-Full-Version',
          identity.secChUaFullVersion
        );
      }

      // Global Privacy Control (W3C Sec-GPC) & Do Not Track
      setHeaderCaseInsensitive(requestHeaders, 'Sec-GPC', '1');
      setHeaderCaseInsensitive(requestHeaders, 'DNT', '1');

      // Trim cross-origin Referer to origin-only so paths/queries never leak to third parties
      for (const key of Object.keys(requestHeaders)) {
        if (key.toLowerCase() === 'referer' && requestHeaders[key]) {
          const trimmed = trimCrossOriginReferer(requestHeaders[key], details.url);
          if (trimmed !== null) {
            if (trimmed === '') {
              delete requestHeaders[key];
            } else {
              requestHeaders[key] = trimmed;
            }
          }
          break;
        }
      }

      callback({ requestHeaders });
    }
  );
}
