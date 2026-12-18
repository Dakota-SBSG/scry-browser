import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { app, dialog, net as electronNet, type BrowserWindow } from 'electron';
import type {
  ActionResult,
  CustomFilterList,
  FilterListUpdateSummary,
} from '@shared/types';

type ListsListener = (lists: CustomFilterList[]) => void;
type DomainsListener = (domains: Set<string>) => void;

const AUTO_UPDATE_INTERVAL_MS = 24 * 60 * 60 * 1000; // 24 hours
const MAX_DOMAINS_PER_LIST = 200_000;

const DEFAULT_COMMUNITY_LISTS: Array<{ id: string; name: string; url: string }> = [
  {
    id: 'builtin-peter-lowe',
    name: "Peter Lowe's Ad & Tracker List",
    url: 'https://pgl.yoyo.org/adservers/serverlist.php?hostformat=hosts&showintro=0&mimetype=plaintext',
  },
  {
    id: 'builtin-stevenblack',
    name: 'StevenBlack Unified Hosts (Ads & Malware)',
    url: 'https://raw.githubusercontent.com/StevenBlack/hosts/master/hosts',
  },
];

const HOSTNAME_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;
const IGNORED_HOSTS = new Set([
  'localhost',
  'localhost.localdomain',
  'local',
  'broadcasthost',
  'ip6-localhost',
  'ip6-loopback',
  '0.0.0.0',
]);

/**
 * Parses hosts files (`0.0.0.0 domain.com`), Adblock Plus (`||domain.com^`),
 * and plain domain-per-line blocklists into a clean set of hostnames.
 */
export function parseFilterListText(text: string): string[] {
  const domains = new Set<string>();
  const lines = text.split(/\r?\n/);

  for (const rawLine of lines) {
    if (domains.size >= MAX_DOMAINS_PER_LIST) break;
    let line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('!') || line.startsWith('[')) {
      continue;
    }

    // Strip inline comments
    const hashIdx = line.indexOf('#');
    if (hashIdx !== -1) line = line.slice(0, hashIdx).trim();
    if (!line) continue;

    // 1. Adblock Plus / uBlock domain rule: ||example.com^ or ||example.com^$third-party
    if (line.startsWith('||')) {
      if (line.startsWith('@@')) continue; // exception rule
      const rest = line.slice(2);
      const endMatch = rest.match(/^([a-zA-Z0-9.-]+)\^/);
      if (endMatch?.[1]) {
        const host = endMatch[1].toLowerCase().replace(/^\.+|\.+$/g, '');
        if (!IGNORED_HOSTS.has(host) && HOSTNAME_RE.test(host)) {
          domains.add(host);
        }
      }
      continue;
    }

    // 2. Hosts file format: 0.0.0.0 tracker.example.com  OR  127.0.0.1 tracker.example.com
    const parts = line.split(/\s+/);
    let candidate = '';
    if (parts.length >= 2 && (parts[0] === '0.0.0.0' || parts[0] === '127.0.0.1' || parts[0] === '::1')) {
      candidate = parts[1].toLowerCase();
    } else if (parts.length === 1) {
      // 3. Plain domain per line
      candidate = parts[0].toLowerCase();
    }

    if (candidate && !IGNORED_HOSTS.has(candidate) && HOSTNAME_RE.test(candidate)) {
      domains.add(candidate);
    }
  }

  return Array.from(domains);
}

export class FilterListManager {
  private readonly filtersRoot: string;
  private readonly registryPath: string;
  private lists: CustomFilterList[] = [];
  private listListeners = new Set<ListsListener>();
  private domainListeners = new Set<DomainsListener>();
  private autoUpdateTimer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    this.filtersRoot = path.join(app.getPath('userData'), 'scry-filters');
    this.registryPath = path.join(this.filtersRoot, 'registry.json');
    fs.mkdirSync(this.filtersRoot, { recursive: true });
    this.loadRegistry();
  }

  public start(): void {
    this.rebuildMergedDomains();
    // Auto-renew stale URL lists shortly after startup, then every 12h
    setTimeout(() => {
      void this.updateStaleLists();
    }, 8000);
    this.autoUpdateTimer = setInterval(() => {
      void this.updateStaleLists();
    }, 12 * 60 * 60 * 1000);
  }

  public dispose(): void {
    if (this.autoUpdateTimer) {
      clearInterval(this.autoUpdateTimer);
      this.autoUpdateTimer = null;
    }
  }

  public list(): CustomFilterList[] {
    return this.lists.map((l) => ({ ...l }));
  }

  public subscribeLists(cb: ListsListener): () => void {
    this.listListeners.add(cb);
    return () => this.listListeners.delete(cb);
  }

  public subscribeDomains(cb: DomainsListener): () => void {
    this.domainListeners.add(cb);
    return () => this.domainListeners.delete(cb);
  }

  public async addUrl(input: {
    name: string;
    url: string;
  }): Promise<ActionResult<CustomFilterList>> {
    const cleanUrl = input.url.trim();
    let parsed: URL;
    try {
      parsed = new URL(cleanUrl);
    } catch {
      return { ok: false, error: 'Invalid filter list URL.' };
    }
    if (parsed.protocol !== 'https:') {
      return { ok: false, error: 'Remote filter list URLs must use https://.' };
    }
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '::1' ||
      host === '[::1]' ||
      host.endsWith('.local') ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return {
        ok: false,
        error: 'Local or private network URLs are not allowed for remote filter lists.',
      };
    }
    const cleanName = input.name.trim() || parsed.hostname;
    const entry: CustomFilterList = {
      id: randomUUID().slice(0, 12),
      name: cleanName,
      url: cleanUrl,
      enabled: true,
      ruleCount: 0,
      lastUpdatedAt: null,
      lastError: null,
    };

    const ok = await this.fetchAndSaveList(entry);
    if (!ok) {
      return { ok: false, error: entry.lastError ?? 'Failed to download filter list.' };
    }

    this.lists.push(entry);
    this.saveRegistry();
    this.rebuildMergedDomains();
    this.emitLists();
    return { ok: true, data: { ...entry } };
  }

  public async uploadFile(
    parentWindow: BrowserWindow | null
  ): Promise<ActionResult<CustomFilterList>> {
    const picker = parentWindow
      ? await dialog.showOpenDialog(parentWindow, {
          title: 'Upload Tracker / Ad Blocklist (.txt)',
          filters: [{ name: 'Blocklist Files', extensions: ['txt', 'list', 'hosts'] }],
          properties: ['openFile'],
        })
      : await dialog.showOpenDialog({
          title: 'Upload Tracker / Ad Blocklist (.txt)',
          filters: [{ name: 'Blocklist Files', extensions: ['txt', 'list', 'hosts'] }],
          properties: ['openFile'],
        });

    if (picker.canceled || picker.filePaths.length === 0) {
      return { ok: false, error: 'Cancelled.' };
    }

    const filePath = picker.filePaths[0];
    try {
      const content = fs.readFileSync(filePath, 'utf8');
      const domains = parseFilterListText(content);
      if (domains.length === 0) {
        return {
          ok: false,
          error: 'No valid domains found in file (supports hosts, ||domain^, or one domain per line).',
        };
      }

      const id = randomUUID().slice(0, 12);
      const entry: CustomFilterList = {
        id,
        name: path.basename(filePath),
        url: null,
        enabled: true,
        ruleCount: domains.length,
        lastUpdatedAt: Date.now(),
        lastError: null,
      };
      fs.writeFileSync(this.domainsFilePath(id), domains.join('\n'), 'utf8');
      this.lists.push(entry);
      this.saveRegistry();
      this.rebuildMergedDomains();
      this.emitLists();
      return { ok: true, data: { ...entry } };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to read blocklist file.',
      };
    }
  }

  public toggle(id: string, enabled: boolean): ActionResult<CustomFilterList[]> {
    const item = this.lists.find((l) => l.id === id);
    if (!item) return { ok: false, error: 'Filter list not found.' };
    item.enabled = Boolean(enabled);
    this.saveRegistry();
    this.rebuildMergedDomains();
    this.emitLists();
    return { ok: true, data: this.list() };
  }

  public remove(id: string): ActionResult<CustomFilterList[]> {
    const idx = this.lists.findIndex((l) => l.id === id);
    if (idx === -1) return { ok: false, error: 'Filter list not found.' };
    const [removed] = this.lists.splice(idx, 1);
    try {
      const fp = this.domainsFilePath(removed.id);
      if (fs.existsSync(fp)) fs.unlinkSync(fp);
    } catch {
      // Ignore
    }
    this.saveRegistry();
    this.rebuildMergedDomains();
    this.emitLists();
    return { ok: true, data: this.list() };
  }

  public async updateAll(): Promise<ActionResult<FilterListUpdateSummary>> {
    let updatedLists = 0;
    for (const item of this.lists) {
      if (!item.url || !item.enabled) continue;
      const ok = await this.fetchAndSaveList(item);
      if (ok) updatedLists++;
    }
    this.saveRegistry();
    const totalCustomDomains = this.rebuildMergedDomains();
    this.emitLists();
    return {
      ok: true,
      data: {
        updatedLists,
        totalCustomDomains,
        lastCheckedAt: Date.now(),
      },
    };
  }

  private async updateStaleLists(): Promise<void> {
    const now = Date.now();
    let anyUpdated = false;
    for (const item of this.lists) {
      if (!item.url || !item.enabled) continue;
      const stale = !item.lastUpdatedAt || now - item.lastUpdatedAt >= AUTO_UPDATE_INTERVAL_MS;
      if (stale) {
        const ok = await this.fetchAndSaveList(item);
        if (ok) anyUpdated = true;
      }
    }
    if (anyUpdated) {
      this.saveRegistry();
      this.rebuildMergedDomains();
      this.emitLists();
    }
  }

  private async fetchAndSaveList(item: CustomFilterList): Promise<boolean> {
    if (!item.url) return false;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      const res = await electronNet.fetch(item.url, { signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) {
        item.lastError = `HTTP ${res.status}`;
        return false;
      }
      const text = await res.text();
      const domains = parseFilterListText(text);
      fs.writeFileSync(this.domainsFilePath(item.id), domains.join('\n'), 'utf8');
      item.ruleCount = domains.length;
      item.lastUpdatedAt = Date.now();
      item.lastError = null;
      return true;
    } catch (err) {
      item.lastError = err instanceof Error ? err.message : 'Download failed';
      return false;
    }
  }

  private rebuildMergedDomains(): number {
    const merged = new Set<string>();
    for (const item of this.lists) {
      if (!item.enabled) continue;
      const fp = this.domainsFilePath(item.id);
      if (!fs.existsSync(fp)) continue;
      try {
        const lines = fs.readFileSync(fp, 'utf8').split('\n');
        for (const line of lines) {
          const d = line.trim();
          if (d) merged.add(d);
        }
      } catch {
        // Ignore unreadable list
      }
    }
    for (const cb of this.domainListeners) {
      try {
        cb(merged);
      } catch {
        // Ignore
      }
    }
    return merged.size;
  }

  private domainsFilePath(id: string): string {
    return path.join(this.filtersRoot, `${id}.domains`);
  }

  private loadRegistry(): void {
    if (fs.existsSync(this.registryPath)) {
      try {
        const raw = JSON.parse(fs.readFileSync(this.registryPath, 'utf8'));
        if (Array.isArray(raw)) {
          this.lists = raw as CustomFilterList[];
          return;
        }
      } catch {
        // Fall through to defaults
      }
    }
    this.lists = DEFAULT_COMMUNITY_LISTS.map((d) => ({
      id: d.id,
      name: d.name,
      url: d.url,
      enabled: true,
      ruleCount: 0,
      lastUpdatedAt: null,
      lastError: null,
    }));
    this.saveRegistry();
  }

  private saveRegistry(): void {
    try {
      fs.mkdirSync(this.filtersRoot, { recursive: true });
      fs.writeFileSync(this.registryPath, JSON.stringify(this.lists, null, 2), 'utf8');
    } catch {
      // Ignore
    }
  }

  private emitLists(): void {
    const snap = this.list();
    for (const cb of this.listListeners) {
      try {
        cb(snap);
      } catch {
        // Ignore
      }
    }
  }
}
