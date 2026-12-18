// Unambiguous cross-site tracking query parameters stripped before navigation
const TRACKING_QUERY_PARAMS: ReadonlySet<string> = new Set([
  // UTM campaign tracking
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'utm_id',
  'utm_cid',
  'utm_reader',
  'utm_name',
  'utm_pubreferrer',
  'utm_swu',
  // Ad-network click IDs
  'fbclid',
  'gclid',
  'gbraid',
  'wbraid',
  'dclid',
  'msclkid',
  'yclid',
  'twclid',
  'ttclid',
  'li_fat_id',
  'rb_clickid',
  'wickedid',
  'epik',
  // Email / CRM marketing trackers
  'mc_cid',
  'mc_eid',
  '_hsenc',
  '_hsmi',
  'hsctatracking',
  'mkt_tok',
  'vero_id',
  'oly_enc_id',
  'oly_anon_id',
  's_cid',
  // Social share trackers
  'igshid',
  'igsh',
]);

/**
 * Strips known cross-site tracking query parameters from an HTTP(S) URL.
 * Returns the cleaned URL string if any parameters were removed, or null if unchanged.
 */
export function stripTrackingParams(rawUrl: string): { cleanedUrl: string; removedCount: number } | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }

  if (!parsed.search || parsed.search.length <= 1) {
    return null;
  }

  const keysToDelete: string[] = [];
  for (const key of parsed.searchParams.keys()) {
    if (TRACKING_QUERY_PARAMS.has(key.toLowerCase())) {
      keysToDelete.push(key);
    }
  }

  if (keysToDelete.length === 0) {
    return null;
  }

  for (const key of keysToDelete) {
    parsed.searchParams.delete(key);
  }

  return {
    cleanedUrl: parsed.toString(),
    removedCount: keysToDelete.length,
  };
}

/**
 * Trims cross-origin Referer headers to origin-only ("https://source.example/")
 * so full paths and query strings are never leaked to third-party domains.
 */
export function trimCrossOriginReferer(referer: string, targetUrl: string): string | null {
  try {
    const refParsed = new URL(referer);
    const targetParsed = new URL(targetUrl);
    if (refParsed.origin === targetParsed.origin) {
      return null; // Same-origin: keep full referer intact
    }
    if (refParsed.protocol !== 'http:' && refParsed.protocol !== 'https:') {
      return '';
    }
    return `${refParsed.origin}/`;
  } catch {
    return null;
  }
}
