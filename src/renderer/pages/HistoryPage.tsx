import React, { useEffect, useMemo, useState } from 'react';
import { Clock, Globe, History, Search, Trash2, X } from 'lucide-react';
import type { HistoryEntry } from '@shared/types';
import { useBrowserStore } from '../store/useBrowserStore';

function getDateBucket(timestamp: number): string {
  const date = new Date(timestamp);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 86_400_000;
  const startOfWeek = startOfToday - 6 * 86_400_000;

  if (timestamp >= startOfToday) return 'Today';
  if (timestamp >= startOfYesterday) return 'Yesterday';
  if (timestamp >= startOfWeek) return 'Earlier This Week';
  return date.toLocaleDateString([], { month: 'long', year: 'numeric' });
}

export const HistoryPage: React.FC = () => {
  const storeHistory = useBrowserStore((s) => s.history);
  const navigateActive = useBrowserStore((s) => s.navigateActive);
  const showToast = useBrowserStore((s) => s.showToast);

  const [query, setQuery] = useState('');
  const [entries, setEntries] = useState<HistoryEntry[]>(storeHistory);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const results = query.trim()
        ? await window.browserAPI.history.search(query, 300)
        : await window.browserAPI.history.list(300);
      if (!cancelled) setEntries(results);
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [query, storeHistory]);

  const grouped = useMemo(() => {
    const map = new Map<string, HistoryEntry[]>();
    for (const entry of entries) {
      const bucket = getDateBucket(entry.visitedAt);
      const list = map.get(bucket) ?? [];
      list.push(entry);
      map.set(bucket, list);
    }
    return Array.from(map.entries());
  }, [entries]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleDeleteSelected = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    await window.browserAPI.history.deleteEntries(ids);
    setSelectedIds(new Set());
    showToast(`Deleted ${ids.length} history item${ids.length === 1 ? '' : 's'}.`);
  };

  const handleDeleteSingle = async (id: string) => {
    await window.browserAPI.history.deleteEntries([id]);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  };

  const handleClearAll = async () => {
    await window.browserAPI.history.clearAll();
    setSelectedIds(new Set());
    setConfirmClearAll(false);
    showToast('Browsing history cleared.');
  };

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-chrome-bg">
      {/* Header */}
      <div className="border-b border-chrome-border bg-chrome-bg px-8 py-5">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-chrome-accent-soft text-chrome-accent">
              <History className="h-4 w-4" />
            </div>
            <div>
              <h1 className="text-base font-semibold text-chrome-text">History</h1>
              <p className="text-xs text-chrome-muted">
                {entries.length} item{entries.length === 1 ? '' : 's'} shown
              </p>
            </div>
          </div>

          <div className="flex flex-1 max-w-md items-center gap-2 rounded-xl border border-chrome-border bg-chrome-surface px-3 py-2 focus-within:border-chrome-accent">
            <Search className="h-4 w-4 text-chrome-muted" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search browsing history..."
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

          <div className="flex items-center gap-2">
            {selectedIds.size > 0 && (
              <button
                type="button"
                onClick={() => void handleDeleteSelected()}
                className="flex items-center gap-1.5 rounded-lg bg-red-500/15 px-3 py-1.5 text-xs font-medium text-red-400 hover:bg-red-500/25 transition-colors"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete ({selectedIds.size})
              </button>
            )}

            {entries.length > 0 && !confirmClearAll && (
              <button
                type="button"
                onClick={() => setConfirmClearAll(true)}
                className="rounded-lg border border-chrome-border bg-chrome-surface px-3 py-1.5 text-xs font-medium text-chrome-muted hover:bg-chrome-hover hover:text-chrome-text transition-colors"
              >
                Clear All
              </button>
            )}

            {confirmClearAll && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleClearAll()}
                  className="rounded-lg bg-red-500 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-600"
                >
                  Confirm Clear
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(false)}
                  className="rounded-lg px-2.5 py-1.5 text-xs text-chrome-muted hover:bg-chrome-hover"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Grouped History List */}
      <div className="flex-1 overflow-y-auto px-8 py-6">
        <div className="mx-auto max-w-4xl space-y-6">
          {grouped.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-chrome-border bg-chrome-surface py-16 text-center">
              <Clock className="h-8 w-8 text-chrome-muted/40 mb-3" />
              <div className="text-sm font-medium text-chrome-text">
                {query ? 'No matching history entries' : 'Your browsing history is empty'}
              </div>
              <p className="mt-1 text-xs text-chrome-muted">
                Web pages you visit outside Private windows will appear here.
              </p>
            </div>
          ) : (
            grouped.map(([bucket, items]) => (
              <section key={bucket} className="space-y-2">
                <h2 className="px-1 text-xs font-semibold uppercase tracking-wider text-chrome-muted">
                  {bucket}
                </h2>
                <div className="overflow-hidden rounded-xl border border-chrome-border bg-chrome-surface divide-y divide-chrome-border">
                  {items.map((item) => {
                    const checked = selectedIds.has(item.id);
                    const timeStr = new Date(item.visitedAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    });
                    return (
                      <div
                        key={item.id}
                        className="group flex items-center gap-3 px-4 py-2.5 hover:bg-chrome-hover/60 transition-colors"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSelect(item.id)}
                          aria-label={`Select ${item.title}`}
                          className="h-3.5 w-3.5 rounded accent-indigo-500 cursor-pointer"
                        />
                        <span className="w-14 shrink-0 text-[11px] tabular-nums text-chrome-muted">
                          {timeStr}
                        </span>
                        {item.favicon ? (
                          <img
                            src={item.favicon}
                            alt=""
                            className="h-4 w-4 shrink-0 rounded-sm object-contain"
                          />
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
                        <button
                          type="button"
                          onClick={() => void handleDeleteSingle(item.id)}
                          title="Delete entry"
                          aria-label={`Delete ${item.title}`}
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-chrome-muted opacity-0 group-hover:opacity-100 hover:bg-chrome-active hover:text-red-400 transition-all"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
