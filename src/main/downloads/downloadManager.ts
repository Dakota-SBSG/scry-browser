import { shell, type DownloadItem, type Session } from 'electron';
import { randomUUID } from 'node:crypto';
import type { DownloadItemInfo, DownloadState } from '@shared/types';

interface TrackedDownload {
  item: DownloadItem;
  info: DownloadItemInfo;
  lastBytes: number;
  lastTick: number;
}

type DownloadsListener = (items: DownloadItemInfo[]) => void;

export class DownloadManager {
  private downloads = new Map<string, TrackedDownload>();
  private attachedSessions = new WeakSet<Session>();
  private listeners = new Set<DownloadsListener>();
  private emitTimer: NodeJS.Timeout | null = null;

  attachToSession(ses: Session): void {
    if (this.attachedSessions.has(ses)) return;
    this.attachedSessions.add(ses);

    ses.on('will-download', (_event, item) => {
      const id = randomUUID();
      const now = Date.now();
      const tracked: TrackedDownload = {
        item,
        lastBytes: 0,
        lastTick: now,
        info: {
          id,
          filename: item.getFilename() || 'download',
          url: item.getURL(),
          savePath: item.getSavePath(),
          totalBytes: item.getTotalBytes(),
          receivedBytes: item.getReceivedBytes(),
          state: 'progressing',
          startedAt: now,
          speedBytesPerSec: 0,
        },
      };

      this.downloads.set(id, tracked);
      this.emitImmediate();

      item.on('updated', (_e, state) => {
        const tick = Date.now();
        const received = item.getReceivedBytes();
        const dtSec = Math.max((tick - tracked.lastTick) / 1000, 0.1);
        const speed = Math.max(0, Math.round((received - tracked.lastBytes) / dtSec));

        tracked.lastBytes = received;
        tracked.lastTick = tick;
        tracked.info = {
          ...tracked.info,
          savePath: item.getSavePath() || tracked.info.savePath,
          totalBytes: item.getTotalBytes(),
          receivedBytes: received,
          speedBytesPerSec: item.isPaused() ? 0 : speed,
          state: item.isPaused()
            ? 'paused'
            : state === 'interrupted'
              ? 'interrupted'
              : 'progressing',
        };
        this.scheduleEmit();
      });

      item.once('done', (_e, state) => {
        const mappedState: DownloadState =
          state === 'completed'
            ? 'completed'
            : state === 'cancelled'
              ? 'cancelled'
              : 'interrupted';

        tracked.info = {
          ...tracked.info,
          savePath: item.getSavePath() || tracked.info.savePath,
          totalBytes: item.getTotalBytes(),
          receivedBytes: item.getReceivedBytes(),
          speedBytesPerSec: 0,
          state: mappedState,
        };
        this.emitImmediate();
      });
    });
  }

  list(): DownloadItemInfo[] {
    return Array.from(this.downloads.values())
      .map((d) => ({ ...d.info }))
      .sort((a, b) => b.startedAt - a.startedAt);
  }

  pause(id: string): void {
    const entry = this.downloads.get(id);
    if (!entry || entry.info.state !== 'progressing') return;
    if (!entry.item.isPaused()) {
      entry.item.pause();
      entry.info = { ...entry.info, state: 'paused', speedBytesPerSec: 0 };
      this.emitImmediate();
    }
  }

  resume(id: string): void {
    const entry = this.downloads.get(id);
    if (!entry) return;
    if (entry.item.canResume()) {
      entry.item.resume();
      entry.info = { ...entry.info, state: 'progressing' };
      this.emitImmediate();
    }
  }

  cancel(id: string): void {
    const entry = this.downloads.get(id);
    if (!entry) return;
    if (entry.info.state === 'progressing' || entry.info.state === 'paused') {
      entry.item.cancel();
    }
  }

  async openFile(id: string): Promise<void> {
    const entry = this.downloads.get(id);
    if (!entry || entry.info.state !== 'completed' || !entry.info.savePath) return;
    await shell.openPath(entry.info.savePath);
  }

  showInFolder(id: string): void {
    const entry = this.downloads.get(id);
    if (!entry || !entry.info.savePath) return;
    shell.showItemInFolder(entry.info.savePath);
  }

  clearCompleted(): void {
    for (const [id, entry] of this.downloads.entries()) {
      if (entry.info.state !== 'progressing' && entry.info.state !== 'paused') {
        this.downloads.delete(id);
      }
    }
    this.emitImmediate();
  }

  subscribe(listener: DownloadsListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private scheduleEmit(): void {
    if (this.emitTimer) return;
    this.emitTimer = setTimeout(() => {
      this.emitTimer = null;
      this.emitImmediate();
    }, 150);
  }

  private emitImmediate(): void {
    if (this.emitTimer) {
      clearTimeout(this.emitTimer);
      this.emitTimer = null;
    }
    const snapshot = this.list();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }
}
