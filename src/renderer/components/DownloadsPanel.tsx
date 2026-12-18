import React from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  FolderOpen,
  Pause,
  Play,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { useBrowserStore } from '../store/useBrowserStore';

function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const exp = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, exp);
  return `${val >= 10 || exp === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[exp]}`;
}

export const DownloadsPanel: React.FC = () => {
  const downloads = useBrowserStore((s) => s.downloads);
  const setActivePanel = useBrowserStore((s) => s.setActivePanel);

  const hasFinished = downloads.some(
    (d) => d.state === 'completed' || d.state === 'cancelled' || d.state === 'interrupted'
  );

  return (
    <aside className="flex h-full w-80 shrink-0 flex-col border-l border-chrome-border bg-chrome-bg">
      <div className="flex h-11 items-center justify-between border-b border-chrome-border px-4">
        <div className="flex items-center gap-2">
          <Download className="h-4 w-4 text-chrome-accent" />
          <h2 className="text-xs font-semibold tracking-wide uppercase text-chrome-text">
            Downloads
          </h2>
        </div>
        <div className="flex items-center gap-1">
          {hasFinished && (
            <button
              type="button"
              onClick={() => void window.browserAPI.downloads.clearCompleted()}
              title="Clear finished downloads"
              className="flex h-6 w-6 items-center justify-center rounded-md text-chrome-muted hover:bg-chrome-hover hover:text-chrome-text"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setActivePanel('none')}
            aria-label="Close Downloads panel"
            className="flex h-6 w-6 items-center justify-center rounded-md text-chrome-muted hover:bg-chrome-hover hover:text-chrome-text"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
        {downloads.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-center">
            <Download className="h-8 w-8 text-chrome-muted/40 mb-2" />
            <p className="text-xs font-medium text-chrome-muted">No downloads yet</p>
            <p className="mt-1 text-[11px] text-chrome-muted/70">
              Files you download will appear here with live progress.
            </p>
          </div>
        ) : (
          downloads.map((item) => {
            const pct =
              item.totalBytes > 0
                ? Math.min(100, Math.round((item.receivedBytes / item.totalBytes) * 100))
                : 0;
            const isActive = item.state === 'progressing' || item.state === 'paused';

            return (
              <div
                key={item.id}
                className="rounded-xl border border-chrome-border bg-chrome-surface p-3 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-medium text-chrome-text" title={item.filename}>
                      {item.filename}
                    </div>
                    <div className="mt-0.5 text-[11px] text-chrome-muted">
                      {item.state === 'progressing' && (
                        <span>
                          {formatBytes(item.receivedBytes)}
                          {item.totalBytes > 0 ? ` / ${formatBytes(item.totalBytes)}` : ''}
                          {item.speedBytesPerSec > 0
                            ? ` • ${formatBytes(item.speedBytesPerSec)}/s`
                            : ''}
                        </span>
                      )}
                      {item.state === 'paused' && <span>Paused • {pct}%</span>}
                      {item.state === 'completed' && (
                        <span className="inline-flex items-center gap-1 text-emerald-400">
                          <CheckCircle2 className="h-3 w-3" />
                          Completed • {formatBytes(item.totalBytes || item.receivedBytes)}
                        </span>
                      )}
                      {(item.state === 'cancelled' || item.state === 'interrupted') && (
                        <span className="inline-flex items-center gap-1 text-red-400">
                          <XCircle className="h-3 w-3" />
                          {item.state === 'cancelled' ? 'Cancelled' : 'Interrupted'}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {isActive && (
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-chrome-bg">
                    <div
                      className="h-full rounded-full bg-chrome-accent transition-all duration-150"
                      style={{ width: `${item.totalBytes > 0 ? pct : 35}%` }}
                    />
                  </div>
                )}

                <div className="flex items-center justify-end gap-1 pt-0.5">
                  {item.state === 'progressing' && (
                    <button
                      type="button"
                      onClick={() => void window.browserAPI.downloads.pause(item.id)}
                      className="flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-chrome-muted hover:bg-chrome-hover hover:text-chrome-text"
                    >
                      <Pause className="h-3 w-3" /> Pause
                    </button>
                  )}
                  {item.state === 'paused' && (
                    <button
                      type="button"
                      onClick={() => void window.browserAPI.downloads.resume(item.id)}
                      className="flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-chrome-accent hover:bg-chrome-hover"
                    >
                      <Play className="h-3 w-3" /> Resume
                    </button>
                  )}
                  {isActive && (
                    <button
                      type="button"
                      onClick={() => void window.browserAPI.downloads.cancel(item.id)}
                      className="flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-red-400 hover:bg-red-500/10"
                    >
                      <X className="h-3 w-3" /> Cancel
                    </button>
                  )}
                  {item.state === 'completed' && (
                    <>
                      <button
                        type="button"
                        onClick={() => void window.browserAPI.downloads.openFile(item.id)}
                        className="flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-chrome-text hover:bg-chrome-hover"
                      >
                        <ExternalLink className="h-3 w-3" /> Open
                      </button>
                      <button
                        type="button"
                        onClick={() => void window.browserAPI.downloads.showInFolder(item.id)}
                        className="flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-chrome-muted hover:bg-chrome-hover hover:text-chrome-text"
                      >
                        <FolderOpen className="h-3 w-3" /> Folder
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
};
