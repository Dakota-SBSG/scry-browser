export type ThemeMode = 'dark' | 'light' | 'system';
export type ResolvedTheme = 'dark' | 'light';
export type SearchEngineId = 'duckduckgo' | 'google' | 'brave' | 'startpage' | 'bing';
export type LayoutMode = 'horizontal' | 'vertical';
export type StartupBehavior = 'newtab' | 'continue' | 'specific';
export type DohProviderId = 'quad9' | 'mullvad' | 'cloudflare' | 'adguard' | 'off';
export type PermissionDefaultMode = 'ask' | 'block-all';
export type SitePermissionDecision = 'allow' | 'deny';
export type PermissionPromptDecision = 'allow-once' | 'allow-always' | 'deny-once' | 'deny-always';

export interface SitePermissionRule {
  origin: string;
  permission: string;
  decision: SitePermissionDecision;
}

export type SecurityState = 'secure' | 'insecure' | 'cert-error' | 'internal';
export type InternalPageType = 'newtab' | 'history' | 'bookmarks' | 'settings' | 'vault';

export interface TabLoadError {
  code: number;
  description: string;
  validatedURL: string;
}

export interface TabState {
  id: string;
  title: string;
  url: string;
  favicon: string | null;
  isLoading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  pinned: boolean;
  isAudible: boolean;
  isMuted: boolean;
  zoomFactor: number;
  securityState: SecurityState;
  certErrorMessage: string | null;
  blockedCount: number;
  blockedDomains: string[];
  isInternal: boolean;
  internalPage: InternalPageType | null;
  loadError: TabLoadError | null;
}

export interface TabsSnapshot {
  tabs: TabState[];
  activeTabId: string | null;
  canReopenClosedTab: boolean;
}

export interface ViewportBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface HistoryEntry {
  id: string;
  url: string;
  title: string;
  favicon: string | null;
  visitedAt: number;
  visitCount: number;
}

export interface BookmarkFolder {
  id: string;
  name: string;
  parentId: string | null;
  createdAt: number;
}

export interface BookmarkItem {
  id: string;
  title: string;
  url: string;
  folderId: string;
  favicon: string | null;
  createdAt: number;
}

export interface QuickLink {
  id: string;
  title: string;
  url: string;
}

export interface BookmarksState {
  folders: BookmarkFolder[];
  items: BookmarkItem[];
  quickLinks: QuickLink[];
}

export interface BrowserSettings {
  theme: ThemeMode;
  searchEngine: SearchEngineId;
  adBlockerEnabled: boolean;
  adBlockerAllowlist: string[];
  homepageUrl: string;
  layoutMode: LayoutMode;
  showBookmarksBar: boolean;
  startupBehavior: StartupBehavior;
  startupUrls: string[];
  launchOnWindowsStartup: boolean;
  httpsOnlyMode: boolean;
  clearOnExit: boolean;
  defaultZoomPercent: number;
  attemptWipeEnabled: boolean;
  attemptWipeMaxAttempts: number;
  dohProvider: DohProviderId;
  permissionDefaultMode: PermissionDefaultMode;
  sitePermissions: SitePermissionRule[];
  askToSavePasswords: boolean;
  blockWebAuthnPrompts: boolean;
  clipboardClearSeconds: number;
  updateRepo: string;
}

export type DownloadState =
  | 'progressing'
  | 'paused'
  | 'completed'
  | 'cancelled'
  | 'interrupted';

export interface DownloadItemInfo {
  id: string;
  filename: string;
  url: string;
  savePath: string;
  totalBytes: number;
  receivedBytes: number;
  state: DownloadState;
  startedAt: number;
  speedBytesPerSec: number;
}

export interface FindInPageResult {
  tabId: string;
  activeMatchOrdinal: number;
  matches: number;
  finalUpdate: boolean;
}

export interface ClearBrowsingDataOptions {
  cache: boolean;
  cookies: boolean;
  history: boolean;
}

export interface WindowMeta {
  windowId: number;
  isPrivate: boolean;
  isMaximized: boolean;
  isFullScreen: boolean;
  platform: string;
  nativeTheme: ResolvedTheme;
}

export type ShortcutCommand =
  | 'focus-omnibox'
  | 'open-find'
  | 'close-overlays'
  | 'toggle-sidebar';

export interface OmniboxSuggestion {
  id: string;
  kind: 'tab' | 'bookmark' | 'history' | 'url' | 'search';
  title: string;
  url: string;
  favicon?: string | null;
  tabId?: string;
}

export interface ActionResult<T = void> {
  ok: boolean;
  data?: T;
  error?: string;
}

export type VaultUnlockMode = 'passcode' | 'usb' | 'passcode-or-usb' | 'passcode-and-usb';

export interface UsbDriveInfo {
  path: string;
  label: string;
  driveType: 'Removable' | 'Fixed' | 'Custom';
  totalBytes: number;
  freeBytes: number;
  hasKeyfile: boolean;
  keyId: string | null;
  keyLabel: string | null;
  isRegisteredKey: boolean;
}

export interface RegisteredUsbKey {
  keyId: string;
  label: string;
  driveHint: string;
  createdAt: number;
  lastUsedAt: number | null;
  connected: boolean;
  connectedPath: string | null;
}

export interface FidoDeviceInfo {
  instanceId: string;
  vendorId: string;
  productId: string;
  name: string;
  manufacturer: string;
}

export interface RegisteredFidoKey {
  keyId: string;
  credentialId: string;
  label: string;
  deviceName: string;
  vendorId: string;
  productId: string;
  hmacSecretBacked: boolean;
  createdAt: number;
  lastUsedAt: number | null;
  connected: boolean;
}

export interface VaultNote {
  id: string;
  title: string;
  body: string;
  updatedAt: number;
}

export interface VaultCredential {
  id: string;
  site: string;
  url: string;
  username: string;
  password: string;
  notes?: string;
  updatedAt: number;
}

export interface VaultStatus {
  configured: boolean;
  setupRequired: boolean;
  setupDismissed: boolean;
  locked: boolean;
  unlockMode: VaultUnlockMode;
  autoLockMinutes: number;
  lockOnUsbRemove: boolean;
  hasPasscode: boolean;
  usbKeys: RegisteredUsbKey[];
  connectedValidUsbKey: { keyId: string; label: string; path: string } | null;
  fidoSupported: boolean;
  fidoKeys: RegisteredFidoKey[];
  connectedFidoDevices: FidoDeviceInfo[];
  hasConnectedRegisteredFidoKey: boolean;
  failedAttempts: number;
  lockedUntil: number | null;
  cipher: 'AES-256-GCM + ARX-512 + AES-256-GCM';
  kdf: 'scrypt + HKDF-SHA256';
  encryptedDataActive: boolean;
  hardening: {
    arxCascadeActive: boolean;
    ramKeyShieldActive: boolean;
    ramMaskRotations: number;
    packagedBinary: boolean;
    bytecodeProtected: boolean;
  };
}

export type HardwareKeyKind = 'fido2' | 'usb-drive';

export interface VaultSetupInput {
  unlockMode: VaultUnlockMode;
  passcode?: string;
  keyKind?: HardwareKeyKind;
  usbDrivePath?: string;
  usbLabel?: string;
  fidoLabel?: string;
  fidoDevice?: { name: string; vendorId: string; productId: string };
  autoLockMinutes?: number;
  lockOnUsbRemove?: boolean;
}

export interface VaultSetupResult {
  recoveryKey: string;
  status: VaultStatus;
}

export interface VaultUnlockInput {
  passcode?: string;
  usbPath?: string;
  useFido2?: boolean;
  recoveryKey?: string;
}

export interface VaultFileCryptoResult {
  outputPath: string;
  sourceName: string;
  bytesProcessed: number;
}

// ---- Dead Man's Switch Types ----

export type DeadManCheckInMode = 'activity' | 'explicit';

export interface DeadManSwitchStatus {
  enabled: boolean;
  durationMs: number;
  lastCheckInAt: number | null;
  expiresAt: number | null;
  remainingMs: number | null;
  checkInMode: DeadManCheckInMode;
  relaunchAfterNuke: boolean;
  backgroundWatchdog: boolean;
  watchdogSupported: boolean;
  triggered: boolean;
}

export interface DeadManSwitchConfigInput {
  enabled: boolean;
  durationMs: number;
  checkInMode?: DeadManCheckInMode;
  relaunchAfterNuke?: boolean;
  backgroundWatchdog?: boolean;
  confirmed?: boolean;
}

// ---- Built-in Free VPN (Tor Privacy Network) Types ----

export type VpnConnectionState = 'disconnected' | 'connecting' | 'connected' | 'error';

export type VpnExitCountry =
  | 'auto'
  // North America
  | 'us'
  // Europe (verified active Tor Exit pools)
  | 'nl'
  | 'de'
  | 'se'
  | 'at'
  | 'fr'
  | 'ro'
  | 'no'
  | 'pl'
  | 'ch'
  | 'lu'
  | 'dk'
  | 'fi'
  | 'it'
  | 'is'
  | 'hu'
  | 'cz'
  | 'bg'
  | 'ua'
  | 'gb'
  // Asia-Pacific & Africa (verified active Tor Exit pools)
  | 'sg'
  | 'hk'
  | 'id'
  | 'za';

export type VpnMode = 'tor' | 'custom-proxy';
export type CustomProxyScheme = 'socks5' | 'http' | 'https';

export interface CustomProxyConfig {
  scheme: CustomProxyScheme;
  host: string;
  port: number;
  username?: string;
  password?: string;
  label?: string;
}

export interface VpnStatus {
  mode: VpnMode;
  state: VpnConnectionState;
  bootstrapProgress: number; // 0..100
  bootstrapSummary: string | null;
  exitCountry: VpnExitCountry;
  customProxy: CustomProxyConfig | null;
  exitIp: string | null;
  isTorVerified: boolean;
  socksPort: number | null;
  connectedAt: number | null;
  webrtcProtected: boolean;
  killSwitchEnabled: boolean;
  killSwitchBlocking: boolean;
  binaryAvailable: boolean;
  errorMessage: string | null;
}

// ---- Custom Plugins (Chromium Extensions) Types ----

export interface InstalledPlugin {
  id: string;
  electronId: string | null;
  name: string;
  version: string;
  description: string;
  path: string;
  enabled: boolean;
  installedAt: number;
  error?: string | null;
}

// ---- Custom Tracker / Ad Blocklist & Auto-Updater Types ----

export interface CustomFilterList {
  id: string;
  name: string;
  url: string | null; // null if uploaded from local file
  enabled: boolean;
  ruleCount: number;
  lastUpdatedAt: number | null;
  lastError: string | null;
}

export interface FilterListUpdateSummary {
  updatedLists: number;
  totalCustomDomains: number;
  lastCheckedAt: number;
}

// ---- Per-Site Permission Prompt Types ----

export interface PermissionPromptRequest {
  id: string;
  origin: string;
  permission: string;
  label: string;
}

export interface SavePasswordPromptRequest {
  id: string;
  site: string;
  url: string;
  username: string;
}

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string;
  updateAvailable: boolean;
  releaseUrl: string;
  downloadUrl: string | null;
  publishedAt: string | null;
}
