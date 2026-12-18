import React, { useEffect, useState } from 'react';
import {
  Bookmark,
  EyeOff,
  History,
  KeyRound,
  Plus,
  Search,
  Settings,
  Shield,
  X,
} from 'lucide-react';
import { INTERNAL_URLS, SEARCH_ENGINES } from '@shared/constants';
import { getHostnameSafe } from '@shared/urlParser';
import { useScryIcon } from '../hooks/useScryIcon';
import { useBrowserStore } from '../store/useBrowserStore';

export const NewTabPage: React.FC = () => {
  const scryIcon = useScryIcon();
  const settings = useBrowserStore((s) => s.settings);
  const windowMeta = useBrowserStore((s) => s.windowMeta);
  const quickLinks = useBrowserStore((s) => s.bookmarks.quickLinks);
  const navigateActive = useBrowserStore((s) => s.navigateActive);
  const showToast = useBrowserStore((s) => s.showToast);

  const [now, setNow] = useState(() => new Date());
  const [query, setQuery] = useState('');
  const [addingLink, setAddingLink] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newUrl, setNewUrl] = useState('');

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 15_000);
    return () => window.clearInterval(id);
  }, []);

  const engine = SEARCH_ENGINES[settings.searchEngine] ?? SEARCH_ENGINES.duckduckgo;

  const timeLabel = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const dateLabel = now.toLocaleDateString([], {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    void navigateActive(query);
  };

  const handleAddQuickLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = newTitle.trim();
    let url = newUrl.trim();
    if (!title || !url) return;
    if (!/^https?:\/\//i.test(url)) {
      url = `https://${url}`;
    }
    try {
      new URL(url);
    } catch {
      showToast('Please enter a valid URL.', 'error');
      return;
    }

    const updated = [
      ...quickLinks,
      { id: `ql-${Date.now()}`, title, url },
    ];
    await window.browserAPI.bookmarks.saveQuickLinks(updated);
    setNewTitle('');
    setNewUrl('');
    setAddingLink(false);
  };

  const handleRemoveQuickLink = async (id: string) => {
    const updated = quickLinks.filter((q) => q.id !== id);
    await window.browserAPI.bookmarks.saveQuickLinks(updated);
  };

  return (
    <div className="flex h-full w-full flex-col items-center justify-between overflow-y-auto bg-chrome-bg px-6 py-10">
      {/* Top subtle status row */}
      <div className="flex w-full max-w-3xl items-center justify-between text-xs text-chrome-muted">
        <div className="flex items-center gap-2">
          {windowMeta.isPrivate && (
            <span className="inline-flex items-center gap-1 rounded-full bg-chrome-accent-soft px-2.5 py-0.5 text-[11px] font-medium text-chrome-accent">
              <EyeOff className="h-3 w-3" /> Private Session
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 rounded-full border border-chrome-border bg-chrome-surface px-3 py-1 text-[11px]">
          <Shield className="h-3.5 w-3.5 text-chrome-accent" />
          <span>
            Shield {settings.adBlockerEnabled ? 'Active' : 'Paused'}
          </span>
        </div>
      </div>

      {/* Main center hero */}
      <div className="my-auto flex w-full max-w-2xl flex-col items-center py-6">
        <div className="mb-5 flex flex-col items-center">
          <img
            src={scryIcon}
            alt="SCRY"
            className="h-24 w-24 sm:h-28 sm:w-28 rounded-3xl object-contain shadow-2xl drop-shadow-[0_0_24px_rgba(99,102,241,0.3)]"
          />
        </div>

        <div className="text-center mb-8">
          <div className="text-6xl font-light tracking-tight tabular-nums text-chrome-text">
            {timeLabel}
          </div>
          <div className="mt-2 text-sm text-chrome-muted">{dateLabel}</div>
        </div>

        {windowMeta.isPrivate && (
          <div className="mb-6 flex w-full items-start gap-3 rounded-xl border border-chrome-accent/30 bg-chrome-accent-soft p-4 text-xs text-chrome-text">
            <EyeOff className="h-4 w-4 shrink-0 text-chrome-accent mt-0.5" />
            <div>
              <div className="font-semibold">You are browsing privately</div>
              <p className="mt-0.5 text-chrome-muted">
                This window uses an isolated in-memory session. Browsing history, cookies, and
                cached site data will not be persisted after you close it.
              </p>
            </div>
          </div>
        )}

        {/* Search Input */}
        <form onSubmit={handleSearch} className="w-full">
          <div className="flex h-12 w-full items-center gap-3 rounded-2xl border border-chrome-border bg-chrome-surface px-4 shadow-sm focus-within:border-chrome-accent focus-within:ring-2 focus-within:ring-chrome-accent/20 transition-all">
            <Search className="h-4 w-4 shrink-0 text-chrome-muted" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={`Search with ${engine.name} or type a URL...`}
              aria-label="Search or enter address"
              className="min-w-0 flex-1 bg-transparent text-sm text-chrome-text placeholder:text-chrome-muted/70 focus:outline-none"
            />
            <span className="hidden sm:inline rounded-md border border-chrome-border bg-chrome-bg px-2 py-0.5 text-[11px] text-chrome-muted">
              {engine.name}
            </span>
          </div>
        </form>

        {/* Pinned Quick-Access Sites */}
        <div className="mt-10 w-full">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-chrome-muted">
              Pinned Sites
            </span>
            <button
              type="button"
              onClick={() => setAddingLink((prev) => !prev)}
              className="flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-chrome-muted hover:bg-chrome-hover hover:text-chrome-text transition-colors"
            >
              <Plus className="h-3 w-3" />
              <span>Add shortcut</span>
            </button>
          </div>

          {addingLink && (
            <form
              onSubmit={(e) => void handleAddQuickLink(e)}
              className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-chrome-border bg-chrome-surface p-3"
            >
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Name (e.g. GitHub)"
                className="flex-1 min-w-[140px] rounded-lg border border-chrome-border bg-chrome-bg px-3 py-1.5 text-xs text-chrome-text placeholder:text-chrome-muted focus:border-chrome-accent focus:outline-none"
              />
              <input
                type="text"
                value={newUrl}
                onChange={(e) => setNewUrl(e.target.value)}
                placeholder="URL (e.g. github.com)"
                className="flex-[2] min-w-[180px] rounded-lg border border-chrome-border bg-chrome-bg px-3 py-1.5 text-xs text-chrome-text placeholder:text-chrome-muted focus:border-chrome-accent focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-lg bg-chrome-accent px-3 py-1.5 text-xs font-medium text-white hover:opacity-90"
              >
                Save
              </button>
              <button
                type="button"
                onClick={() => setAddingLink(false)}
                className="rounded-lg px-2.5 py-1.5 text-xs text-chrome-muted hover:bg-chrome-hover"
              >
                Cancel
              </button>
            </form>
          )}

          <div className="grid grid-cols-3 sm:grid-cols-6 gap-3">
            {quickLinks.map((link) => {
              const host = getHostnameSafe(link.url) ?? link.title;
              const initial = (link.title[0] || host[0] || 'A').toUpperCase();
              return (
                <div
                  key={link.id}
                  className="group relative flex flex-col items-center rounded-xl border border-chrome-border bg-chrome-surface p-3.5 hover:border-chrome-accent/40 hover:bg-chrome-hover/60 transition-all cursor-pointer"
                  onClick={() => void navigateActive(link.url)}
                >
                  <button
                    type="button"
                    aria-label={`Remove ${link.title}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleRemoveQuickLink(link.id);
                    }}
                    className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-md text-chrome-muted opacity-0 group-hover:opacity-100 hover:bg-chrome-active hover:text-chrome-text transition-opacity"
                  >
                    <X className="h-3 w-3" />
                  </button>
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-chrome-accent-soft text-sm font-semibold text-chrome-accent">
                    {initial}
                  </div>
                  <span className="mt-2.5 w-full truncate text-center text-xs font-medium text-chrome-text">
                    {link.title}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Bottom quick navigation links */}
      <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-chrome-muted">
        <button
          type="button"
          onClick={() => void navigateActive(INTERNAL_URLS.vault)}
          className="flex items-center gap-1.5 rounded-lg border border-chrome-border bg-chrome-surface px-3 py-1.5 hover:bg-chrome-hover hover:text-chrome-text transition-colors"
        >
          <KeyRound className="h-3.5 w-3.5 text-chrome-accent" />
          <span>Encryption Vault</span>
        </button>
        <button
          type="button"
          onClick={() => void navigateActive(INTERNAL_URLS.bookmarks)}
          className="flex items-center gap-1.5 rounded-lg border border-chrome-border bg-chrome-surface px-3 py-1.5 hover:bg-chrome-hover hover:text-chrome-text transition-colors"
        >
          <Bookmark className="h-3.5 w-3.5" />
          <span>Bookmarks</span>
        </button>
        <button
          type="button"
          onClick={() => void navigateActive(INTERNAL_URLS.history)}
          className="flex items-center gap-1.5 rounded-lg border border-chrome-border bg-chrome-surface px-3 py-1.5 hover:bg-chrome-hover hover:text-chrome-text transition-colors"
        >
          <History className="h-3.5 w-3.5" />
          <span>History</span>
        </button>
        <button
          type="button"
          onClick={() => void navigateActive(INTERNAL_URLS.settings)}
          className="flex items-center gap-1.5 rounded-lg border border-chrome-border bg-chrome-surface px-3 py-1.5 hover:bg-chrome-hover hover:text-chrome-text transition-colors"
        >
          <Settings className="h-3.5 w-3.5" />
          <span>Settings</span>
        </button>
      </div>
    </div>
  );
};
