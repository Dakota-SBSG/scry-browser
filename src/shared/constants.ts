import type { BrowserSettings, DohProviderId, QuickLink, SearchEngineId } from './types';

export const DOH_PROVIDERS: Record<
  DohProviderId,
  { id: DohProviderId; name: string; desc: string; serverUrl: string | null }
> = {
  quad9: {
    id: 'quad9',
    name: 'Quad9 (Recommended)',
    desc: 'Swiss non-profit, zero-logging, blocks malicious domains',
    serverUrl: 'https://dns.quad9.net/dns-query',
  },
  mullvad: {
    id: 'mullvad',
    name: 'Mullvad DNS',
    desc: 'Swedish privacy-first resolver, strict no-logs policy',
    serverUrl: 'https://dns.mullvad.net/dns-query',
  },
  adguard: {
    id: 'adguard',
    name: 'AdGuard DNS',
    desc: 'Blocks ads and trackers at the DNS level',
    serverUrl: 'https://dns.adguard-dns.com/dns-query',
  },
  cloudflare: {
    id: 'cloudflare',
    name: 'Cloudflare (1.1.1.1)',
    desc: 'Ultra-fast global encrypted DNS',
    serverUrl: 'https://cloudflare-dns.com/dns-query',
  },
  off: {
    id: 'off',
    name: 'Off (Use System DNS)',
    desc: 'Uses your OS / ISP default DNS resolver',
    serverUrl: null,
  },
};

export const INTERNAL_PROTOCOL = 'scry:';

export const INTERNAL_URLS = {
  newtab: 'scry://newtab',
  history: 'scry://history',
  bookmarks: 'scry://bookmarks',
  settings: 'scry://settings',
  vault: 'scry://vault',
} as const;

export const VAULT_KEY_FILENAME = '.scry.key';
export const LEGACY_VAULT_KEY_FILENAME = '.lookingglass.key';
export const VAULT_FILE_EXTENSION = '.scryvault';

export interface SearchEngineDefinition {
  id: SearchEngineId;
  name: string;
  searchUrlTemplate: string;
  homeUrl: string;
}

export const SEARCH_ENGINES: Record<SearchEngineId, SearchEngineDefinition> = {
  duckduckgo: {
    id: 'duckduckgo',
    name: 'DuckDuckGo',
    searchUrlTemplate: 'https://duckduckgo.com/?q=%s',
    homeUrl: 'https://duckduckgo.com',
  },
  google: {
    id: 'google',
    name: 'Google',
    searchUrlTemplate: 'https://www.google.com/search?q=%s',
    homeUrl: 'https://www.google.com',
  },
  brave: {
    id: 'brave',
    name: 'Brave Search',
    searchUrlTemplate: 'https://search.brave.com/search?q=%s',
    homeUrl: 'https://search.brave.com',
  },
  startpage: {
    id: 'startpage',
    name: 'Startpage',
    searchUrlTemplate: 'https://www.startpage.com/do/search?q=%s',
    homeUrl: 'https://www.startpage.com',
  },
  bing: {
    id: 'bing',
    name: 'Bing',
    searchUrlTemplate: 'https://www.bing.com/search?q=%s',
    homeUrl: 'https://www.bing.com',
  },
};

export const DEFAULT_SETTINGS: BrowserSettings = {
  theme: 'dark',
  searchEngine: 'duckduckgo',
  adBlockerEnabled: true,
  adBlockerAllowlist: [],
  homepageUrl: INTERNAL_URLS.newtab,
  layoutMode: 'horizontal',
  showBookmarksBar: true,
  startupBehavior: 'newtab',
  startupUrls: [],
  launchOnWindowsStartup: false,
  httpsOnlyMode: true,
  clearOnExit: false,
  defaultZoomPercent: 100,
  attemptWipeEnabled: false,
  attemptWipeMaxAttempts: 5,
  dohProvider: 'quad9',
  permissionDefaultMode: 'ask',
  sitePermissions: [],
  askToSavePasswords: true,
  blockWebAuthnPrompts: true,
  clipboardClearSeconds: 30,
  updateRepo: '',
};

export const DEFAULT_QUICK_LINKS: QuickLink[] = [
  { id: 'ql-ddg', title: 'DuckDuckGo', url: 'https://duckduckgo.com' },
  { id: 'ql-wiki', title: 'Wikipedia', url: 'https://www.wikipedia.org' },
  { id: 'ql-github', title: 'GitHub', url: 'https://github.com' },
  { id: 'ql-mdn', title: 'MDN Docs', url: 'https://developer.mozilla.org' },
  { id: 'ql-hn', title: 'Hacker News', url: 'https://news.ycombinator.com' },
  { id: 'ql-eff', title: 'EFF Privacy', url: 'https://www.eff.org' },
];

export const DEFAULT_BOOKMARK_FOLDERS = {
  bar: 'folder-bar',
  other: 'folder-other',
} as const;

export const ZOOM_MIN = 0.5;
export const ZOOM_MAX = 3.0;
export const ZOOM_STEP = 0.1;
export const MAX_HISTORY_ENTRIES = 10000;
export const MAX_CLOSED_TABS = 25;
export const MAX_BLOCKED_DOMAINS_PER_TAB = 60;

// Dead Man's Switch duration bounds (10 seconds to 10 years)
export const MIN_DEADMAN_DURATION_MS = 10_000;
export const MAX_DEADMAN_DURATION_MS = 10 * 365 * 24 * 60 * 60 * 1000;
export const DEFAULT_DEADMAN_DURATION_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
