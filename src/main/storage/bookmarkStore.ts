import { dialog, type BrowserWindow } from 'electron';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { DEFAULT_BOOKMARK_FOLDERS, DEFAULT_QUICK_LINKS } from '@shared/constants';
import type {
  ActionResult,
  BookmarkFolder,
  BookmarkItem,
  BookmarksState,
  QuickLink,
} from '@shared/types';
import { isSafeNavigableUrl } from '@shared/urlParser';
import type { VaultManager } from '../security/vaultManager';
import { ProtectedJsonStore } from './protectedJsonStore';

type BookmarksListener = (state: BookmarksState) => void;

const VAULT_BLOB_NAME = 'bookmarks';

function createInitialState(): BookmarksState {
  const now = Date.now();
  return {
    folders: [
      {
        id: DEFAULT_BOOKMARK_FOLDERS.bar,
        name: 'Bookmarks Bar',
        parentId: null,
        createdAt: now,
      },
      {
        id: DEFAULT_BOOKMARK_FOLDERS.other,
        name: 'Other Bookmarks',
        parentId: null,
        createdAt: now,
      },
    ],
    items: [
      {
        id: 'bm-ddg',
        title: 'DuckDuckGo',
        url: 'https://duckduckgo.com',
        folderId: DEFAULT_BOOKMARK_FOLDERS.bar,
        favicon: null,
        createdAt: now,
      },
      {
        id: 'bm-wiki',
        title: 'Wikipedia',
        url: 'https://www.wikipedia.org',
        folderId: DEFAULT_BOOKMARK_FOLDERS.bar,
        favicon: null,
        createdAt: now,
      },
      {
        id: 'bm-github',
        title: 'GitHub',
        url: 'https://github.com',
        folderId: DEFAULT_BOOKMARK_FOLDERS.bar,
        favicon: null,
        createdAt: now,
      },
      {
        id: 'bm-mdn',
        title: 'MDN Web Docs',
        url: 'https://developer.mozilla.org',
        folderId: DEFAULT_BOOKMARK_FOLDERS.bar,
        favicon: null,
        createdAt: now,
      },
    ],
    quickLinks: [...DEFAULT_QUICK_LINKS],
  };
}

function emptyLockedState(): BookmarksState {
  return { folders: [], items: [], quickLinks: [] };
}

export class BookmarkStore {
  private protectedStore: ProtectedJsonStore<BookmarksState>;
  private listeners = new Set<BookmarksListener>();
  private vault: VaultManager | null = null;
  private encryptedCache: BookmarksState | null = null;

  constructor() {
    this.protectedStore = new ProtectedJsonStore<BookmarksState>('scry-bookmarks', [
      'looking-glass-bookmarks',
      'aether-bookmarks',
    ]);
  }

  attachVault(vault: VaultManager): void {
    this.vault = vault;
    if (vault.isConfigured()) {
      // Ensure zero non-vault bookmark files remain on disk
      this.protectedStore.purgeAll();
    }
    vault.subscribeLockState((locked) => {
      if (locked) {
        this.encryptedCache = null;
        this.emit(emptyLockedState());
      } else if (vault.isUnlockedEncrypted()) {
        const loaded = vault.loadEncryptedBlob<BookmarksState>(VAULT_BLOB_NAME);
        this.encryptedCache = this.normalizeState(loaded ?? createInitialState());
        this.emit(this.cloneState(this.encryptedCache));
      } else {
        this.encryptedCache = null;
        this.emit(this.getAll());
      }
    });
  }

  migrateToEncrypted(): void {
    if (!this.vault?.isUnlockedEncrypted()) return;
    const plain = this.readProtectedState();
    this.encryptedCache = this.normalizeState(plain);
    this.vault.saveEncryptedBlob(VAULT_BLOB_NAME, this.encryptedCache);
    this.protectedStore.purgeAll();
    this.emit(this.cloneState(this.encryptedCache));
  }

  migrateToPlaintext(): void {
    if (!this.vault?.isUnlockedEncrypted()) return;
    const current = this.getAll();
    this.protectedStore.write(current);
    this.vault.deleteEncryptedBlob(VAULT_BLOB_NAME);
    this.encryptedCache = null;
    this.emit(current);
  }

  getAll(): BookmarksState {
    if (this.vault?.isConfigured()) {
      if (this.vault.isLocked()) return emptyLockedState();
      if (!this.encryptedCache) {
        const loaded = this.vault.loadEncryptedBlob<BookmarksState>(VAULT_BLOB_NAME);
        this.encryptedCache = this.normalizeState(loaded ?? createInitialState());
      }
      return this.cloneState(this.encryptedCache);
    }
    return this.readProtectedState();
  }

  add(input: {
    title: string;
    url: string;
    folderId?: string;
    favicon?: string | null;
  }): ActionResult<BookmarkItem> {
    if (this.vault?.isLocked()) return { ok: false, error: 'Vault is locked.' };
    if (!isSafeNavigableUrl(input.url)) {
      return { ok: false, error: 'Invalid or unsupported URL.' };
    }
    const state = this.getAll();
    const targetFolderId =
      input.folderId && state.folders.some((f) => f.id === input.folderId)
        ? input.folderId
        : DEFAULT_BOOKMARK_FOLDERS.bar;

    const existing = state.items.find((b) => b.url === input.url);
    if (existing) {
      existing.title = input.title.trim() || existing.title;
      existing.folderId = targetFolderId;
      if (input.favicon) existing.favicon = input.favicon;
      this.save(state);
      return { ok: true, data: existing };
    }

    const item: BookmarkItem = {
      id: randomUUID(),
      title: input.title.trim() || input.url,
      url: input.url.trim(),
      folderId: targetFolderId,
      favicon: input.favicon ?? null,
      createdAt: Date.now(),
    };
    state.items.push(item);
    this.save(state);
    return { ok: true, data: item };
  }

  update(input: {
    id: string;
    title?: string;
    url?: string;
    folderId?: string;
  }): ActionResult<BookmarkItem> {
    if (this.vault?.isLocked()) return { ok: false, error: 'Vault is locked.' };
    const state = this.getAll();
    const item = state.items.find((b) => b.id === input.id);
    if (!item) return { ok: false, error: 'Bookmark not found.' };

    if (input.url !== undefined) {
      if (!isSafeNavigableUrl(input.url)) {
        return { ok: false, error: 'Invalid or unsupported URL.' };
      }
      item.url = input.url.trim();
    }
    if (input.title !== undefined && input.title.trim()) {
      item.title = input.title.trim();
    }
    if (input.folderId && state.folders.some((f) => f.id === input.folderId)) {
      item.folderId = input.folderId;
    }

    this.save(state);
    return { ok: true, data: item };
  }

  remove(id: string): void {
    if (this.vault?.isLocked()) return;
    const state = this.getAll();
    state.items = state.items.filter((b) => b.id !== id);
    this.save(state);
  }

  removeByUrl(url: string): void {
    if (this.vault?.isLocked()) return;
    const state = this.getAll();
    state.items = state.items.filter((b) => b.url !== url);
    this.save(state);
  }

  createFolder(name: string, parentId: string | null = null): ActionResult<BookmarkFolder> {
    if (this.vault?.isLocked()) return { ok: false, error: 'Vault is locked.' };
    const trimmed = name.trim();
    if (!trimmed) return { ok: false, error: 'Folder name cannot be empty.' };

    const state = this.getAll();
    const validParent =
      parentId && state.folders.some((f) => f.id === parentId) ? parentId : null;

    const folder: BookmarkFolder = {
      id: randomUUID(),
      name: trimmed,
      parentId: validParent,
      createdAt: Date.now(),
    };
    state.folders.push(folder);
    this.save(state);
    return { ok: true, data: folder };
  }

  renameFolder(id: string, name: string): ActionResult<BookmarkFolder> {
    if (this.vault?.isLocked()) return { ok: false, error: 'Vault is locked.' };
    const trimmed = name.trim();
    if (!trimmed) return { ok: false, error: 'Folder name cannot be empty.' };
    if (id === DEFAULT_BOOKMARK_FOLDERS.bar || id === DEFAULT_BOOKMARK_FOLDERS.other) {
      return { ok: false, error: 'Default folders cannot be renamed.' };
    }

    const state = this.getAll();
    const folder = state.folders.find((f) => f.id === id);
    if (!folder) return { ok: false, error: 'Folder not found.' };

    folder.name = trimmed;
    this.save(state);
    return { ok: true, data: folder };
  }

  deleteFolder(id: string): void {
    if (this.vault?.isLocked()) return;
    if (id === DEFAULT_BOOKMARK_FOLDERS.bar || id === DEFAULT_BOOKMARK_FOLDERS.other) {
      return;
    }
    const state = this.getAll();
    const deletedIds = new Set<string>([id]);
    let added = true;
    while (added) {
      added = false;
      for (const f of state.folders) {
        if (f.parentId && deletedIds.has(f.parentId) && !deletedIds.has(f.id)) {
          deletedIds.add(f.id);
          added = true;
        }
      }
    }

    state.folders = state.folders.filter((f) => !deletedIds.has(f.id));
    state.items = state.items.map((item) =>
      deletedIds.has(item.folderId)
        ? { ...item, folderId: DEFAULT_BOOKMARK_FOLDERS.other }
        : item
    );
    this.save(state);
  }

  saveQuickLinks(links: QuickLink[]): void {
    if (this.vault?.isLocked()) return;
    const state = this.getAll();
    state.quickLinks = links;
    this.save(state);
  }

  async importFromHtmlDialog(
    parentWindow: BrowserWindow | null
  ): Promise<ActionResult<{ imported: number; skipped: number }>> {
    if (this.vault?.isLocked()) return { ok: false, error: 'Vault is locked.' };
    const picker = parentWindow
      ? await dialog.showOpenDialog(parentWindow, {
          title: 'Import Bookmarks HTML (Chrome, Firefox, Edge, Brave)',
          filters: [{ name: 'HTML Bookmarks', extensions: ['html', 'htm'] }],
          properties: ['openFile'],
        })
      : await dialog.showOpenDialog({
          title: 'Import Bookmarks HTML (Chrome, Firefox, Edge, Brave)',
          filters: [{ name: 'HTML Bookmarks', extensions: ['html', 'htm'] }],
          properties: ['openFile'],
        });

    if (picker.canceled || picker.filePaths.length === 0) {
      return { ok: false, error: 'Cancelled.' };
    }

    try {
      const html = fs.readFileSync(picker.filePaths[0], 'utf8');
      const state = this.getAll();
      const existingUrls = new Set(state.items.map((i) => i.url));
      const folderByName = new Map<string, string>();
      for (const f of state.folders) {
        folderByName.set(f.name.toLowerCase(), f.id);
      }

      let currentFolderId: string = DEFAULT_BOOKMARK_FOLDERS.bar;
      let imported = 0;
      let skipped = 0;

      const decodeEntities = (s: string) =>
        s
          .replace(/&amp;/gi, '&')
          .replace(/&lt;/gi, '<')
          .replace(/&gt;/gi, '>')
          .replace(/&quot;/gi, '"')
          .replace(/&#39;/gi, "'")
          .trim();

      const tokenRe = /<H3[^>]*>([\s\S]*?)<\/H3>|<A\s+[^>]*HREF="([^"]+)"[^>]*>([\s\S]*?)<\/A>/gi;
      let match: RegExpExecArray | null;
      while ((match = tokenRe.exec(html)) !== null) {
        if (match[1] !== undefined) {
          const fname = decodeEntities(match[1].replace(/<[^>]+>/g, ''));
          if (fname && fname.toLowerCase() !== 'bookmarks bar' && fname.toLowerCase() !== 'bookmarks menu') {
            const key = fname.toLowerCase();
            let fid = folderByName.get(key);
            if (!fid) {
              fid = `folder-${randomUUID().slice(0, 8)}`;
              state.folders.push({
                id: fid,
                name: fname.slice(0, 80),
                parentId: null,
                createdAt: Date.now(),
              });
              folderByName.set(key, fid);
            }
            currentFolderId = fid;
          }
        } else if (match[2]) {
          const url = decodeEntities(match[2]);
          const title = decodeEntities((match[3] ?? '').replace(/<[^>]+>/g, '')) || url;
          if (!isSafeNavigableUrl(url) || existingUrls.has(url)) {
            skipped++;
            continue;
          }
          existingUrls.add(url);
          state.items.push({
            id: randomUUID(),
            title: title.slice(0, 200),
            url,
            folderId: currentFolderId,
            favicon: null,
            createdAt: Date.now(),
          });
          imported++;
        }
      }

      if (imported > 0) {
        this.save(state);
      }
      return { ok: true, data: { imported, skipped } };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to parse bookmarks HTML.',
      };
    }
  }

  async exportToHtmlDialog(
    parentWindow: BrowserWindow | null
  ): Promise<ActionResult<{ count: number; path: string }>> {
    if (this.vault?.isLocked()) return { ok: false, error: 'Vault is locked.' };
    const state = this.getAll();
    const picker = parentWindow
      ? await dialog.showSaveDialog(parentWindow, {
          title: 'Export Bookmarks (Netscape HTML)',
          defaultPath: 'scry-bookmarks.html',
          filters: [{ name: 'HTML Bookmarks', extensions: ['html'] }],
        })
      : await dialog.showSaveDialog({
          title: 'Export Bookmarks (Netscape HTML)',
          defaultPath: 'scry-bookmarks.html',
          filters: [{ name: 'HTML Bookmarks', extensions: ['html'] }],
        });

    if (picker.canceled || !picker.filePath) {
      return { ok: false, error: 'Cancelled.' };
    }

    const esc = (s: string) =>
      s
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

    const lines: string[] = [
      '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
      '<!-- Exported by SCRY Browser -->',
      '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
      '<TITLE>SCRY Bookmarks</TITLE>',
      '<H1>SCRY Bookmarks</H1>',
      '<DL><p>',
    ];

    for (const folder of state.folders) {
      const folderItems = state.items.filter((i) => i.folderId === folder.id);
      if (folderItems.length === 0) continue;
      lines.push(`    <DT><H3>${esc(folder.name)}</H3>`);
      lines.push('    <DL><p>');
      for (const item of folderItems) {
        const addDate = Math.floor((item.createdAt || Date.now()) / 1000);
        lines.push(`        <DT><A HREF="${esc(item.url)}" ADD_DATE="${addDate}">${esc(item.title)}</A>`);
      }
      lines.push('    </DL><p>');
    }
    lines.push('</DL><p>');

    try {
      fs.writeFileSync(picker.filePath, lines.join('\n'), 'utf8');
      return { ok: true, data: { count: state.items.length, path: picker.filePath } };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to write bookmarks HTML.',
      };
    }
  }

  subscribe(listener: BookmarksListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private readProtectedState(): BookmarksState {
    const raw = this.protectedStore.read(() => createInitialState());
    return this.normalizeState({
      folders: [...(raw.folders ?? [])],
      items: [...(raw.items ?? [])],
      quickLinks: [...(raw.quickLinks ?? DEFAULT_QUICK_LINKS)],
    });
  }

  private normalizeState(state: BookmarksState): BookmarksState {
    const folders = [...(state.folders ?? [])];
    if (!folders.some((f) => f.id === DEFAULT_BOOKMARK_FOLDERS.bar)) {
      folders.unshift({
        id: DEFAULT_BOOKMARK_FOLDERS.bar,
        name: 'Bookmarks Bar',
        parentId: null,
        createdAt: Date.now(),
      });
    }
    if (!folders.some((f) => f.id === DEFAULT_BOOKMARK_FOLDERS.other)) {
      folders.push({
        id: DEFAULT_BOOKMARK_FOLDERS.other,
        name: 'Other Bookmarks',
        parentId: null,
        createdAt: Date.now(),
      });
    }
    return {
      folders,
      items: [...(state.items ?? [])],
      quickLinks: [...(state.quickLinks ?? DEFAULT_QUICK_LINKS)],
    };
  }

  private cloneState(state: BookmarksState): BookmarksState {
    return {
      folders: state.folders.map((f) => ({ ...f })),
      items: state.items.map((i) => ({ ...i })),
      quickLinks: state.quickLinks.map((q) => ({ ...q })),
    };
  }

  private save(state: BookmarksState): void {
    const normalized = this.normalizeState(state);
    if (this.vault?.isConfigured()) {
      if (this.vault.isLocked()) return;
      this.encryptedCache = normalized;
      this.vault.saveEncryptedBlob(VAULT_BLOB_NAME, normalized);
    } else {
      this.protectedStore.write(normalized);
    }
    this.emit(this.cloneState(normalized));
  }

  private emit(state: BookmarksState): void {
    for (const listener of this.listeners) {
      listener(state);
    }
  }
}
