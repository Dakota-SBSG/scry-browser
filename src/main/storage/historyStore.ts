import { randomUUID } from 'node:crypto';
import { MAX_HISTORY_ENTRIES } from '@shared/constants';
import type { HistoryEntry } from '@shared/types';
import { isInternalUrl, isSafeNavigableUrl } from '@shared/urlParser';
import type { VaultManager } from '../security/vaultManager';
import { ProtectedJsonStore } from './protectedJsonStore';

interface HistorySchema {
  entries: HistoryEntry[];
}

type HistoryListener = (entries: HistoryEntry[]) => void;

const VAULT_BLOB_NAME = 'history';

export class HistoryStore {
  private protectedStore: ProtectedJsonStore<HistorySchema>;
  private listeners = new Set<HistoryListener>();
  private vault: VaultManager | null = null;
  private encryptedCache: HistoryEntry[] | null = null;

  constructor() {
    this.protectedStore = new ProtectedJsonStore<HistorySchema>('scry-history', [
      'looking-glass-history',
      'aether-history',
    ]);
  }

  attachVault(vault: VaultManager): void {
    this.vault = vault;
    if (vault.isConfigured()) {
      // Ensure zero non-vault history files remain on disk
      this.protectedStore.purgeAll();
    }
    vault.subscribeLockState((locked) => {
      if (locked) {
        this.encryptedCache = null;
        this.emit([]);
      } else if (vault.isUnlockedEncrypted()) {
        this.encryptedCache = vault.loadEncryptedBlob<HistoryEntry[]>(VAULT_BLOB_NAME) ?? [];
        this.emit(this.encryptedCache.slice(0, 300));
      } else {
        this.encryptedCache = null;
        this.emit(this.list(300));
      }
    });
  }

  migrateToEncrypted(): void {
    if (!this.vault?.isUnlockedEncrypted()) return;
    const plain = this.readProtectedEntries();
    this.encryptedCache = plain;
    this.vault.saveEncryptedBlob(VAULT_BLOB_NAME, plain);
    // Securely wipe non-vault history files on disk
    this.protectedStore.purgeAll();
    this.emit(plain.slice(0, 300));
  }

  migrateToPlaintext(): void {
    if (!this.vault?.isUnlockedEncrypted()) return;
    const current = this.getEntries();
    this.protectedStore.write({ entries: current });
    this.vault.deleteEncryptedBlob(VAULT_BLOB_NAME);
    this.encryptedCache = null;
    this.emit(current.slice(0, 300));
  }

  list(limit = 300): HistoryEntry[] {
    if (this.vault?.isLocked()) return [];
    const entries = this.getEntries();
    return entries.slice(0, Math.max(1, Math.min(limit, MAX_HISTORY_ENTRIES)));
  }

  search(query: string, limit = 100): HistoryEntry[] {
    if (this.vault?.isLocked()) return [];
    const q = query.trim().toLowerCase();
    if (!q) return this.list(limit);

    const results: HistoryEntry[] = [];
    for (const entry of this.getEntries()) {
      if (entry.title.toLowerCase().includes(q) || entry.url.toLowerCase().includes(q)) {
        results.push(entry);
        if (results.length >= limit) break;
      }
    }
    return results;
  }

  recordVisit(input: { url: string; title?: string; favicon?: string | null }): void {
    if (this.vault?.isLocked()) return;
    if (!isSafeNavigableUrl(input.url) || isInternalUrl(input.url)) return;

    const now = Date.now();
    const entries = this.getEntries();
    const latest = entries[0];

    if (latest && latest.url === input.url && now - latest.visitedAt < 60_000) {
      latest.visitedAt = now;
      if (input.title && input.title.trim()) {
        latest.title = input.title.trim();
      }
      if (input.favicon) {
        latest.favicon = input.favicon;
      }
      this.saveEntries(entries);
      return;
    }

    const priorCount = entries.reduce(
      (acc, e) => (e.url === input.url ? Math.max(acc, e.visitCount) : acc),
      0
    );
    const entry: HistoryEntry = {
      id: randomUUID(),
      url: input.url,
      title: input.title?.trim() || input.url,
      favicon: input.favicon ?? null,
      visitedAt: now,
      visitCount: priorCount + 1,
    };

    entries.unshift(entry);
    if (entries.length > MAX_HISTORY_ENTRIES) {
      entries.length = MAX_HISTORY_ENTRIES;
    }
    this.saveEntries(entries);
  }

  updateLatestMetadata(url: string, meta: { title?: string; favicon?: string | null }): void {
    if (this.vault?.isLocked()) return;
    if (!url || isInternalUrl(url)) return;
    const entries = this.getEntries();
    for (let i = 0; i < Math.min(entries.length, 20); i++) {
      if (entries[i].url === url) {
        let changed = false;
        if (meta.title && meta.title.trim() && entries[i].title !== meta.title.trim()) {
          entries[i].title = meta.title.trim();
          changed = true;
        }
        if (meta.favicon && entries[i].favicon !== meta.favicon) {
          entries[i].favicon = meta.favicon;
          changed = true;
        }
        if (changed) {
          this.saveEntries(entries);
        }
        break;
      }
    }
  }

  deleteEntries(ids: string[]): void {
    if (this.vault?.isLocked() || ids.length === 0) return;
    const idSet = new Set(ids);
    const next = this.getEntries().filter((entry) => !idSet.has(entry.id));
    this.saveEntries(next);
  }

  clearAll(): void {
    if (this.vault?.isLocked()) return;
    this.saveEntries([]);
  }

  subscribe(listener: HistoryListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private readProtectedEntries(): HistoryEntry[] {
    const raw = this.protectedStore.read(() => ({ entries: [] }));
    return Array.isArray(raw.entries) ? [...raw.entries] : [];
  }

  private getEntries(): HistoryEntry[] {
    if (this.vault?.isConfigured()) {
      if (this.vault.isLocked()) return [];
      if (this.encryptedCache === null) {
        this.encryptedCache =
          this.vault.loadEncryptedBlob<HistoryEntry[]>(VAULT_BLOB_NAME) ?? [];
      }
      return [...this.encryptedCache];
    }
    return this.readProtectedEntries();
  }

  private saveEntries(entries: HistoryEntry[]): void {
    if (this.vault?.isConfigured()) {
      if (this.vault.isLocked()) return;
      this.encryptedCache = entries;
      this.vault.saveEncryptedBlob(VAULT_BLOB_NAME, entries);
    } else {
      this.protectedStore.write({ entries });
    }
    this.emit(entries.slice(0, 300));
  }

  private emit(snapshot: HistoryEntry[]): void {
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }
}
