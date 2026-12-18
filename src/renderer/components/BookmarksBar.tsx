import React from 'react';
import { Bookmark, Globe } from 'lucide-react';
import { DEFAULT_BOOKMARK_FOLDERS, INTERNAL_URLS } from '@shared/constants';
import { useBrowserStore } from '../store/useBrowserStore';

export const BookmarksBar: React.FC = () => {
  const showBookmarksBar = useBrowserStore((s) => s.settings.showBookmarksBar);
  const items = useBrowserStore((s) => s.bookmarks.items);
  const navigateActive = useBrowserStore((s) => s.navigateActive);

  if (!showBookmarksBar) return null;

  const barItems = items.filter((b) => b.folderId === DEFAULT_BOOKMARK_FOLDERS.bar);

  return (
    <div className="flex h-8 w-full shrink-0 items-center justify-between gap-2 border-b border-chrome-border bg-chrome-bg px-3">
      <div className="no-scrollbar flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
        {barItems.length === 0 ? (
          <span className="text-[11px] text-chrome-muted">
            Click the star in the address bar to pin bookmarks here
          </span>
        ) : (
          barItems.map((item) => (
            <button
              key={item.id}
              type="button"
              title={item.url}
              onClick={(e) => {
                if (e.ctrlKey || e.metaKey) {
                  void window.browserAPI.tabs.create({ url: item.url, active: false });
                } else {
                  void navigateActive(item.url);
                }
              }}
              onAuxClick={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  void window.browserAPI.tabs.create({ url: item.url, active: false });
                }
              }}
              className="flex h-6 max-w-[160px] shrink-0 items-center gap-1.5 rounded-md px-2 text-[11px] font-medium text-chrome-muted hover:bg-chrome-hover hover:text-chrome-text transition-colors"
            >
              {item.favicon ? (
                <img src={item.favicon} alt="" className="h-3 w-3 shrink-0 rounded-sm" />
              ) : (
                <Globe className="h-3 w-3 shrink-0 opacity-70" />
              )}
              <span className="truncate">{item.title}</span>
            </button>
          ))
        )}
      </div>

      <button
        type="button"
        onClick={() => void window.browserAPI.tabs.create({ url: INTERNAL_URLS.bookmarks })}
        title="Manage all bookmarks"
        className="flex h-6 shrink-0 items-center gap-1 rounded-md px-2 text-[11px] text-chrome-muted hover:bg-chrome-hover hover:text-chrome-text transition-colors"
      >
        <Bookmark className="h-3 w-3" />
        <span className="hidden sm:inline">All Bookmarks</span>
      </button>
    </div>
  );
};
