import React, { useEffect, useState } from 'react';
import {
  FolderOpen,
  Plus,
  Puzzle,
  RefreshCw,
  Shield,
  Trash2,
  Upload,
} from 'lucide-react';
import type { CustomFilterList, InstalledPlugin } from '@shared/types';
import { useBrowserStore } from '../store/useBrowserStore';

function formatRelativeTime(ts: number | null): string {
  if (!ts) return 'Never updated';
  const diffMin = Math.max(0, Math.round((Date.now() - ts) / 60_000));
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return `${Math.round(diffHr / 24)}d ago`;
}

export const PluginsSection: React.FC = () => {
  const showToast = useBrowserStore((s) => s.showToast);
  const [plugins, setPlugins] = useState<InstalledPlugin[]>([]);

  useEffect(() => {
    void window.browserAPI.plugins.list().then(setPlugins);
    return window.browserAPI.plugins.onUpdated(setPlugins);
  }, []);

  const handleInstallFolder = async () => {
    const res = await window.browserAPI.plugins.installFolder();
    if (res.ok && res.data) {
      showToast(`Installed plugin "${res.data.name}" v${res.data.version}.`);
    } else if (res.error && res.error !== 'Cancelled.') {
      showToast(res.error, 'error');
    }
  };

  const handleInstallZip = async () => {
    const res = await window.browserAPI.plugins.installZip();
    if (res.ok && res.data) {
      showToast(`Installed plugin "${res.data.name}" v${res.data.version}.`);
    } else if (res.error && res.error !== 'Cancelled.') {
      showToast(res.error, 'error');
    }
  };

  const handleTogglePlugin = async (p: InstalledPlugin) => {
    const res = await window.browserAPI.plugins.toggle(p.id, !p.enabled);
    if (!res.ok) showToast(res.error ?? 'Failed to toggle plugin.', 'error');
  };

  const handleRemovePlugin = async (p: InstalledPlugin) => {
    const res = await window.browserAPI.plugins.remove(p.id);
    if (res.ok) showToast(`Removed plugin "${p.name}".`);
    else showToast(res.error ?? 'Failed to remove plugin.', 'error');
  };

  return (
    <section className="rounded-2xl border border-chrome-border bg-chrome-surface p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Puzzle className="h-4 w-4 text-chrome-accent" />
          <div>
            <h2 className="text-sm font-semibold text-chrome-text">
              Plugins &amp; Custom Extensions
            </h2>
            <p className="text-[11px] text-chrome-muted">
              Upload your own Chromium / Manifest V3 extensions as a folder or .zip archive.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleInstallFolder()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-chrome-border bg-chrome-bg px-3 py-1.5 text-xs font-medium text-chrome-text hover:bg-chrome-hover transition-colors"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            <span>Load Folder</span>
          </button>
          <button
            type="button"
            onClick={() => void handleInstallZip()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-chrome-accent px-3 py-1.5 text-xs font-medium text-white hover:opacity-90 transition-opacity"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Upload .zip</span>
          </button>
        </div>
      </div>

      {plugins.length === 0 ? (
        <div className="rounded-xl border border-dashed border-chrome-border bg-chrome-bg/50 px-4 py-5 text-center text-xs text-chrome-muted">
          No custom plugins installed yet. Click <strong>Load Folder</strong> or{' '}
          <strong>Upload .zip</strong> to add any extension with a <code>manifest.json</code>.
        </div>
      ) : (
        <ul className="space-y-2">
          {plugins.map((p) => (
            <li
              key={p.id}
              className="flex items-center justify-between gap-3 rounded-xl border border-chrome-border bg-chrome-bg px-3.5 py-2.5"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="truncate text-xs font-semibold text-chrome-text">
                    {p.name}
                  </span>
                  <span className="rounded bg-chrome-surface px-1.5 py-0.5 font-mono text-[10px] text-chrome-muted">
                    v{p.version}
                  </span>
                </div>
                <div className="truncate text-[11px] text-chrome-muted">{p.description}</div>
                {p.error && <div className="mt-0.5 text-[10px] text-red-400">{p.error}</div>}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  role="switch"
                  aria-checked={p.enabled}
                  aria-label={`Toggle ${p.name}`}
                  onClick={() => void handleTogglePlugin(p)}
                  className={[
                    'relative inline-flex h-5 w-9 items-center rounded-full transition-colors',
                    p.enabled ? 'bg-chrome-accent' : 'bg-chrome-active',
                  ].join(' ')}
                >
                  <span
                    className={[
                      'inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform',
                      p.enabled ? 'translate-x-4' : 'translate-x-1',
                    ].join(' ')}
                  />
                </button>
                <button
                  type="button"
                  onClick={() => void handleRemovePlugin(p)}
                  aria-label={`Remove ${p.name}`}
                  className="rounded-md p-1.5 text-chrome-muted hover:bg-chrome-hover hover:text-red-400 transition-colors"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};

export const FilterListsSection: React.FC = () => {
  const showToast = useBrowserStore((s) => s.showToast);
  const [filters, setFilters] = useState<CustomFilterList[]>([]);
  const [filterName, setFilterName] = useState('');
  const [filterUrl, setFilterUrl] = useState('');
  const [addingFilter, setAddingFilter] = useState(false);
  const [updatingFilters, setUpdatingFilters] = useState(false);

  useEffect(() => {
    void window.browserAPI.filters.list().then(setFilters);
    return window.browserAPI.filters.onUpdated(setFilters);
  }, []);

  const handleAddFilterUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!filterUrl.trim()) return;
    setAddingFilter(true);
    try {
      const res = await window.browserAPI.filters.addUrl({
        name: filterName.trim(),
        url: filterUrl.trim(),
      });
      if (res.ok && res.data) {
        setFilterName('');
        setFilterUrl('');
        showToast(
          `Added "${res.data.name}" (${res.data.ruleCount.toLocaleString()} domains).`
        );
      } else {
        showToast(res.error ?? 'Failed to add filter list.', 'error');
      }
    } finally {
      setAddingFilter(false);
    }
  };

  const handleUploadFilterFile = async () => {
    const res = await window.browserAPI.filters.uploadFile();
    if (res.ok && res.data) {
      showToast(
        `Imported "${res.data.name}" (${res.data.ruleCount.toLocaleString()} domains).`
      );
    } else if (res.error && res.error !== 'Cancelled.') {
      showToast(res.error, 'error');
    }
  };

  const handleUpdateAllFilters = async () => {
    setUpdatingFilters(true);
    try {
      const res = await window.browserAPI.filters.updateAll();
      if (res.ok && res.data) {
        showToast(
          `Updated ${res.data.updatedLists} list(s) — ${res.data.totalCustomDomains.toLocaleString()} active custom tracker domains.`
        );
      } else {
        showToast(res.error ?? 'Failed to update filter lists.', 'error');
      }
    } finally {
      setUpdatingFilters(false);
    }
  };

  const totalCustomDomains = filters
    .filter((f) => f.enabled)
    .reduce((sum, f) => sum + f.ruleCount, 0);

  return (
    <section className="rounded-2xl border border-chrome-border bg-chrome-surface p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Shield className="h-4 w-4 text-red-400" />
          <div>
            <h2 className="text-sm font-semibold text-chrome-text">
              Eye Pokers — Custom Tracker Lists &amp; Auto-Updater
            </h2>
            <p className="text-[11px] text-chrome-muted">
              Subscribe to community blocklists (auto-renews every 24h) or upload local .txt
              lists. Active extra domains:{' '}
              <strong className="text-chrome-text">
                {totalCustomDomains.toLocaleString()}
              </strong>
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleUploadFilterFile()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-chrome-border bg-chrome-bg px-3 py-1.5 text-xs font-medium text-chrome-text hover:bg-chrome-hover transition-colors"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Upload .txt</span>
          </button>
          <button
            type="button"
            disabled={updatingFilters}
            onClick={() => void handleUpdateAllFilters()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-chrome-accent px-3 py-1.5 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50 transition-opacity"
          >
            <RefreshCw
              className={updatingFilters ? 'h-3.5 w-3.5 animate-spin' : 'h-3.5 w-3.5'}
            />
            <span>{updatingFilters ? 'Updating...' : 'Update All Now'}</span>
          </button>
        </div>
      </div>

      <ul className="space-y-2">
        {filters.map((f) => (
          <li
            key={f.id}
            className="flex items-center justify-between gap-3 rounded-xl border border-chrome-border bg-chrome-bg px-3.5 py-2.5"
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="truncate text-xs font-semibold text-chrome-text">{f.name}</span>
                <span className="rounded bg-chrome-surface px-1.5 py-0.5 font-mono text-[10px] text-chrome-muted">
                  {f.ruleCount.toLocaleString()} rules
                </span>
              </div>
              <div className="truncate text-[11px] text-chrome-muted">
                {f.url
                  ? `Auto-renews • Updated ${formatRelativeTime(f.lastUpdatedAt)}`
                  : 'Local uploaded file'}
              </div>
              {f.lastError && (
                <div className="mt-0.5 text-[10px] text-red-400">Error: {f.lastError}</div>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                role="switch"
                aria-checked={f.enabled}
                aria-label={`Toggle ${f.name}`}
                onClick={() => void window.browserAPI.filters.toggle(f.id, !f.enabled)}
                className={[
                  'relative inline-flex h-5 w-9 items-center rounded-full transition-colors',
                  f.enabled ? 'bg-chrome-accent' : 'bg-chrome-active',
                ].join(' ')}
              >
                <span
                  className={[
                    'inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform',
                    f.enabled ? 'translate-x-4' : 'translate-x-1',
                  ].join(' ')}
                />
              </button>
              <button
                type="button"
                onClick={() => void window.browserAPI.filters.remove(f.id)}
                aria-label={`Remove ${f.name}`}
                className="rounded-md p-1.5 text-chrome-muted hover:bg-chrome-hover hover:text-red-400 transition-colors"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </li>
        ))}
      </ul>

      <form onSubmit={(e) => void handleAddFilterUrl(e)} className="flex flex-wrap gap-2 pt-1">
        <input
          type="text"
          value={filterName}
          onChange={(e) => setFilterName(e.target.value)}
          placeholder="List name (optional)"
          className="w-40 rounded-lg border border-chrome-border bg-chrome-bg px-3 py-1.5 text-xs text-chrome-text focus:border-chrome-accent focus:outline-none"
        />
        <input
          type="text"
          value={filterUrl}
          onChange={(e) => setFilterUrl(e.target.value)}
          placeholder="https://... (hosts, ||domain^, or plain list URL)"
          className="min-w-[200px] flex-1 rounded-lg border border-chrome-border bg-chrome-bg px-3 py-1.5 text-xs text-chrome-text focus:border-chrome-accent focus:outline-none"
        />
        <button
          type="submit"
          disabled={addingFilter || !filterUrl.trim()}
          className="inline-flex items-center gap-1 rounded-lg bg-chrome-accent px-3 py-1.5 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>{addingFilter ? 'Adding...' : 'Add List URL'}</span>
        </button>
      </form>
    </section>
  );
};
