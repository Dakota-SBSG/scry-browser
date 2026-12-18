import React, { useMemo, useState } from 'react';
import {
  Bookmark,
  Download,
  ExternalLink,
  Folder,
  FolderPlus,
  Globe,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { DEFAULT_BOOKMARK_FOLDERS } from '@shared/constants';
import type { BookmarkItem } from '@shared/types';
import { useBrowserStore } from '../store/useBrowserStore';

export const BookmarksPage: React.FC = () => {
  const bookmarks = useBrowserStore((s) => s.bookmarks);
  const navigateActive = useBrowserStore((s) => s.navigateActive);
  const showToast = useBrowserStore((s) => s.showToast);

  const [selectedFolderId, setSelectedFolderId] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [showAddBookmark, setShowAddBookmark] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [newFolderId, setNewFolderId] = useState<string>(DEFAULT_BOOKMARK_FOLDERS.bar);

  const [addingFolder, setAddingFolder] = useState(false);
  const [folderName, setFolderName] = useState('');
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null);
  const [renameFolderDraft, setRenameFolderDraft] = useState('');

  const [editingItem, setEditingItem] = useState<BookmarkItem | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editUrl, setEditUrl] = useState('');
  const [editFolderId, setEditFolderId] = useState('');

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return bookmarks.items.filter((item) => {
      const folderMatch = selectedFolderId === 'all' || item.folderId === selectedFolderId;
      const queryMatch =
        !q || item.title.toLowerCase().includes(q) || item.url.toLowerCase().includes(q);
      return folderMatch && queryMatch;
    });
  }, [bookmarks.items, selectedFolderId, query]);

  const handleAddBookmark = async (e: React.FormEvent) => {
    e.preventDefault();
    let url = newUrl.trim();
    const title = newTitle.trim();
    if (!title || !url) return;
    if (!/^https?:\/\//i.test(url)) url = `https://${url}`;

    const res = await window.browserAPI.bookmarks.add({
      title,
      url,
      folderId: newFolderId,
    });
    if (!res.ok) {
      showToast(res.error ?? 'Could not add bookmark.', 'error');
      return;
    }
    setNewTitle('');
    setNewUrl('');
    setShowAddBookmark(false);
    showToast('Bookmark saved.');
  };

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!folderName.trim()) return;
    const res = await window.browserAPI.bookmarks.createFolder(folderName.trim());
    if (!res.ok) {
      showToast(res.error ?? 'Could not create folder.', 'error');
      return;
    }
    setFolderName('');
    setAddingFolder(false);
    if (res.data) setSelectedFolderId(res.data.id);
  };

  const handleRenameFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renamingFolderId || !renameFolderDraft.trim()) return;
    const res = await window.browserAPI.bookmarks.renameFolder(
      renamingFolderId,
      renameFolderDraft.trim()
    );
    if (!res.ok) {
      showToast(res.error ?? 'Could not rename folder.', 'error');
      return;
    }
    setRenamingFolderId(null);
    setRenameFolderDraft('');
  };

  const startEdit = (item: BookmarkItem) => {
    setEditingItem(item);
    setEditTitle(item.title);
    setEditUrl(item.url);
    setEditFolderId(item.folderId);
  };

  const commitEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingItem) return;
    const res = await window.browserAPI.bookmarks.update({
      id: editingItem.id,
      title: editTitle.trim(),
      url: editUrl.trim(),
      folderId: editFolderId,
    });
    if (!res.ok) {
      showToast(res.error ?? 'Could not update bookmark.', 'error');
      return;
    }
    setEditingItem(null);
    showToast('Bookmark updated.');
  };

  const isDefaultFolder = (id: string) =>
    id === DEFAULT_BOOKMARK_FOLDERS.bar || id === DEFAULT_BOOKMARK_FOLDERS.other;

  return (
    <div className="flex h-full w-full overflow-hidden bg-chrome-bg">
      {/* Left Folder Tree */}
      <aside className="flex w-64 shrink-0 flex-col border-r border-chrome-border bg-chrome-bg p-4">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Bookmark className="h-4 w-4 text-chrome-accent" />
            <h1 className="text-sm font-semibold text-chrome-text">Bookmarks</h1>
          </div>
          <button
            type="button"
            onClick={() => setAddingFolder((prev) => !prev)}
            title="New folder"
            className="flex h-7 w-7 items-center justify-center rounded-md text-chrome-muted hover:bg-chrome-hover hover:text-chrome-text"
          >
            <FolderPlus className="h-4 w-4" />
          </button>
        </div>

        {addingFolder && (
          <form onSubmit={(e) => void handleCreateFolder(e)} className="mb-3 flex gap-1.5">
            <input
              type="text"
              value={folderName}
              onChange={(e) => setFolderName(e.target.value)}
              placeholder="Folder name..."
              autoFocus
              className="min-w-0 flex-1 rounded-lg border border-chrome-border bg-chrome-surface px-2.5 py-1.5 text-xs text-chrome-text focus:border-chrome-accent focus:outline-none"
            />
            <button
              type="submit"
              className="rounded-lg bg-chrome-accent px-2.5 py-1.5 text-xs font-medium text-white"
            >
              Add
            </button>
          </form>
        )}

        <nav className="flex-1 space-y-1 overflow-y-auto">
          <button
            type="button"
            onClick={() => setSelectedFolderId('all')}
            className={[
              'flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-xs font-medium transition-colors',
              selectedFolderId === 'all'
                ? 'bg-chrome-accent-soft text-chrome-accent'
                : 'text-chrome-text hover:bg-chrome-hover',
            ].join(' ')}
          >
            <span className="flex items-center gap-2">
              <Bookmark className="h-3.5 w-3.5" />
              <span>All Bookmarks</span>
            </span>
            <span className="text-[11px] opacity-70">{bookmarks.items.length}</span>
          </button>

          {bookmarks.folders.map((folder) => {
            const count = bookmarks.items.filter((i) => i.folderId === folder.id).length;
            const active = selectedFolderId === folder.id;
            return (
              <div
                key={folder.id}
                className={[
                  'group flex items-center justify-between rounded-lg px-2.5 py-2 text-xs font-medium transition-colors cursor-pointer',
                  active
                    ? 'bg-chrome-accent-soft text-chrome-accent'
                    : 'text-chrome-text hover:bg-chrome-hover',
                ].join(' ')}
                onClick={() => setSelectedFolderId(folder.id)}
              >
                <span className="flex min-w-0 flex-1 items-center gap-2">
                  <Folder className="h-3.5 w-3.5 shrink-0" />
                  {renamingFolderId === folder.id ? (
                    <form
                      onSubmit={(e) => void handleRenameFolder(e)}
                      onClick={(e) => e.stopPropagation()}
                      className="flex min-w-0 flex-1 items-center gap-1"
                    >
                      <input
                        type="text"
                        value={renameFolderDraft}
                        onChange={(e) => setRenameFolderDraft(e.target.value)}
                        onBlur={() => setRenamingFolderId(null)}
                        autoFocus
                        className="min-w-0 flex-1 rounded bg-chrome-surface px-1.5 py-0.5 text-xs text-chrome-text focus:outline-none ring-1 ring-chrome-accent"
                      />
                    </form>
                  ) : (
                    <span className="truncate">{folder.name}</span>
                  )}
                </span>
                <div className="flex items-center gap-1">
                  <span className="text-[11px] opacity-70">{count}</span>
                  {!isDefaultFolder(folder.id) && (
                    <>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setRenamingFolderId(folder.id);
                          setRenameFolderDraft(folder.name);
                        }}
                        title="Rename folder"
                        className="flex h-5 w-5 items-center justify-center rounded text-chrome-muted opacity-0 group-hover:opacity-100 hover:text-chrome-text"
                      >
                        <Pencil className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (selectedFolderId === folder.id) setSelectedFolderId('all');
                          void window.browserAPI.bookmarks.deleteFolder(folder.id);
                        }}
                        title="Delete folder"
                        className="flex h-5 w-5 items-center justify-center rounded text-chrome-muted opacity-0 group-hover:opacity-100 hover:text-red-400"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </nav>
      </aside>

      {/* Main Bookmarks Area */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <div className="flex items-center justify-between gap-4 border-b border-chrome-border px-6 py-4">
          <div className="flex flex-1 max-w-md items-center gap-2 rounded-xl border border-chrome-border bg-chrome-surface px-3 py-2 focus-within:border-chrome-accent">
            <Search className="h-4 w-4 text-chrome-muted" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search bookmarks..."
              className="min-w-0 flex-1 bg-transparent text-xs text-chrome-text placeholder:text-chrome-muted focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="text-chrome-muted hover:text-chrome-text"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                const res = await window.browserAPI.bookmarks.importHtml();
                if (res.ok && res.data) {
                  showToast(
                    `Imported ${res.data.imported} bookmark${res.data.imported === 1 ? '' : 's'}${res.data.skipped ? ` (${res.data.skipped} skipped)` : ''}.`
                  );
                } else if (res.error && res.error !== 'Cancelled.') {
                  showToast(res.error, 'error');
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-chrome-border bg-chrome-surface px-3 py-2 text-xs font-medium text-chrome-text hover:bg-chrome-hover transition-colors"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Import HTML</span>
            </button>
            <button
              type="button"
              onClick={async () => {
                const res = await window.browserAPI.bookmarks.exportHtml();
                if (res.ok && res.data) {
                  showToast(`Exported ${res.data.count} bookmarks to HTML.`);
                } else if (res.error && res.error !== 'Cancelled.') {
                  showToast(res.error, 'error');
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-chrome-border bg-chrome-surface px-3 py-2 text-xs font-medium text-chrome-text hover:bg-chrome-hover transition-colors"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export HTML</span>
            </button>
            <button
              type="button"
              onClick={() => {
              setNewFolderId(
                selectedFolderId !== 'all' ? selectedFolderId : DEFAULT_BOOKMARK_FOLDERS.bar
              );
              setShowAddBookmark((prev) => !prev);
            }}
            className="flex items-center gap-1.5 rounded-lg bg-chrome-accent px-3 py-2 text-xs font-medium text-white hover:opacity-90 transition-opacity"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Bookmark</span>
          </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {showAddBookmark && (
            <form
              onSubmit={(e) => void handleAddBookmark(e)}
              className="grid grid-cols-1 md:grid-cols-4 gap-2.5 rounded-xl border border-chrome-border bg-chrome-surface p-4"
            >
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Title"
                required
                className="rounded-lg border border-chrome-border bg-chrome-bg px-3 py-2 text-xs text-chrome-text focus:border-chrome-accent focus:outline-none"
              />
              <input
                type="text"
                value={newUrl}
                onChange={(e) => setNewUrl(e.target.value)}
                placeholder="https://example.com"
                required
                className="rounded-lg border border-chrome-border bg-chrome-bg px-3 py-2 text-xs text-chrome-text focus:border-chrome-accent focus:outline-none"
              />
              <select
                value={newFolderId}
                onChange={(e) => setNewFolderId(e.target.value)}
                className="rounded-lg border border-chrome-border bg-chrome-bg px-3 py-2 text-xs text-chrome-text focus:border-chrome-accent focus:outline-none"
              >
                {bookmarks.folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  className="flex-1 rounded-lg bg-chrome-accent px-3 py-2 text-xs font-medium text-white hover:opacity-90"
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddBookmark(false)}
                  className="rounded-lg px-3 py-2 text-xs text-chrome-muted hover:bg-chrome-hover"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {editingItem && (
            <form
              onSubmit={(e) => void commitEdit(e)}
              className="grid grid-cols-1 md:grid-cols-4 gap-2.5 rounded-xl border border-chrome-accent/50 bg-chrome-surface p-4"
            >
              <input
                type="text"
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                required
                className="rounded-lg border border-chrome-border bg-chrome-bg px-3 py-2 text-xs text-chrome-text focus:border-chrome-accent focus:outline-none"
              />
              <input
                type="text"
                value={editUrl}
                onChange={(e) => setEditUrl(e.target.value)}
                required
                className="rounded-lg border border-chrome-border bg-chrome-bg px-3 py-2 text-xs text-chrome-text focus:border-chrome-accent focus:outline-none"
              />
              <select
                value={editFolderId}
                onChange={(e) => setEditFolderId(e.target.value)}
                className="rounded-lg border border-chrome-border bg-chrome-bg px-3 py-2 text-xs text-chrome-text focus:border-chrome-accent focus:outline-none"
              >
                {bookmarks.folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  className="flex-1 rounded-lg bg-chrome-accent px-3 py-2 text-xs font-medium text-white"
                >
                  Update
                </button>
                <button
                  type="button"
                  onClick={() => setEditingItem(null)}
                  className="rounded-lg px-3 py-2 text-xs text-chrome-muted hover:bg-chrome-hover"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {filteredItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-chrome-border bg-chrome-surface py-16 text-center">
              <Bookmark className="h-8 w-8 text-chrome-muted/40 mb-3" />
              <div className="text-sm font-medium text-chrome-text">No bookmarks found</div>
              <p className="mt-1 text-xs text-chrome-muted">
                Add bookmarks using the star icon in the omnibox or the button above.
              </p>
            </div>
          ) : (
            <div className="overflow-hidden rounded-xl border border-chrome-border bg-chrome-surface divide-y divide-chrome-border">
              {filteredItems.map((item) => {
                const folderNameLabel =
                  bookmarks.folders.find((f) => f.id === item.folderId)?.name ?? '';
                return (
                  <div
                    key={item.id}
                    className="group flex items-center gap-3 px-4 py-3 hover:bg-chrome-hover/60 transition-colors"
                  >
                    {item.favicon ? (
                      <img src={item.favicon} alt="" className="h-4 w-4 shrink-0 rounded-sm" />
                    ) : (
                      <Globe className="h-4 w-4 shrink-0 text-chrome-muted" />
                    )}
                    <button
                      type="button"
                      onClick={() => void navigateActive(item.url)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="truncate text-xs font-medium text-chrome-text group-hover:text-chrome-accent">
                        {item.title}
                      </div>
                      <div className="truncate text-[11px] text-chrome-muted">{item.url}</div>
                    </button>
                    {selectedFolderId === 'all' && folderNameLabel && (
                      <span className="hidden sm:inline rounded-md border border-chrome-border bg-chrome-bg px-2 py-0.5 text-[10px] text-chrome-muted">
                        {folderNameLabel}
                      </span>
                    )}
                    <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button
                        type="button"
                        title="Open in new tab"
                        onClick={() =>
                          void window.browserAPI.tabs.create({ url: item.url, active: true })
                        }
                        className="flex h-7 w-7 items-center justify-center rounded-md text-chrome-muted hover:bg-chrome-active hover:text-chrome-text"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        title="Edit bookmark"
                        onClick={() => startEdit(item)}
                        className="flex h-7 w-7 items-center justify-center rounded-md text-chrome-muted hover:bg-chrome-active hover:text-chrome-text"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        title="Delete bookmark"
                        onClick={() => void window.browserAPI.bookmarks.remove(item.id)}
                        className="flex h-7 w-7 items-center justify-center rounded-md text-chrome-muted hover:bg-chrome-active hover:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
