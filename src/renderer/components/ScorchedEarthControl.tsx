import React, { useState } from 'react';
import { AlertTriangle, Flame } from 'lucide-react';

interface ScorchedEarthControlProps {
  variant?: 'card' | 'compact';
  onError?: (message: string) => void;
}

export const ScorchedEarthControl: React.FC<ScorchedEarthControlProps> = ({
  variant = 'card',
  onError,
}) => {
  const [armed, setArmed] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [nuking, setNuking] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const handleExecute = async () => {
    if (!acknowledged || nuking) return;
    setLocalError(null);
    setNuking(true);
    try {
      const res = await window.browserAPI.privacy.scorchedEarth({
        confirmed: true,
        relaunch: true,
      });
      if (!res.ok) {
        const msg = res.error ?? 'Scorched Earth failed.';
        setLocalError(msg);
        onError?.(msg);
        setNuking(false);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Scorched Earth failed.';
      setLocalError(msg);
      onError?.(msg);
      setNuking(false);
    }
  };

  if (!armed) {
    if (variant === 'compact') {
      return (
        <button
          type="button"
          onClick={() => {
            setArmed(true);
            setAcknowledged(false);
            setLocalError(null);
          }}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-400 hover:bg-red-500/20 transition-colors"
        >
          <Flame className="h-3.5 w-3.5" />
          <span>Scorched Earth — Wipe Everything &amp; Restart</span>
        </button>
      );
    }

    return (
      <div className="rounded-2xl border border-red-500/35 bg-red-500/5 p-5 space-y-3">
        <div className="flex items-center gap-2 text-red-400">
          <Flame className="h-4 w-4 shrink-0" />
          <h3 className="text-sm font-semibold">Scorched Earth (Total Wipe &amp; Rebuild)</h3>
        </div>
        <p className="text-xs leading-relaxed text-chrome-muted">
          Permanently shreds the Encryption Vault, passcode/FIDO2/USB key bindings, Encrypted
          Notes, History, Bookmarks, Settings, and every cached Chromium file, then restarts SCRY
          completely fresh from base. No key or passcode required.
        </p>
        <button
          type="button"
          onClick={() => {
            setArmed(true);
            setAcknowledged(false);
            setLocalError(null);
          }}
          className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/15 px-4 py-2 text-xs font-semibold text-red-400 hover:bg-red-500/25 transition-colors"
        >
          <Flame className="h-3.5 w-3.5" />
          <span>Initiate Scorched Earth...</span>
        </button>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-red-500/50 bg-red-950/30 p-4 space-y-3 text-left">
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="h-4 w-4 shrink-0 text-red-400 mt-0.5" />
        <div className="space-y-1">
          <div className="text-xs font-bold uppercase tracking-wider text-red-400">
            Confirm Scorched Earth
          </div>
          <p className="text-[11px] leading-relaxed text-chrome-text/90">
            This will permanently shred all vault keys, encrypted notes, bookmarks, history,
            cookies, settings, and every cached browser file on disk, then rebuild and restart
            SCRY from scratch. This cannot be undone.
          </p>
        </div>
      </div>

      <label className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-chrome-bg/80 p-2.5 text-[11px] text-chrome-text cursor-pointer">
        <input
          type="checkbox"
          checked={acknowledged}
          onChange={(e) => setAcknowledged(e.target.checked)}
          className="mt-0.5 accent-red-500"
        />
        <span>I understand all browser data will be permanently destroyed and restarted fresh.</span>
      </label>

      {localError && <div className="text-[11px] text-red-400">{localError}</div>}

      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={!acknowledged || nuking}
          onClick={() => void handleExecute()}
          className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-red-600 px-3 py-2 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-40 transition-colors"
        >
          <Flame className="h-3.5 w-3.5" />
          <span>{nuking ? 'Shredding & Rebuilding...' : 'Execute Scorched Earth'}</span>
        </button>
        <button
          type="button"
          disabled={nuking}
          onClick={() => {
            setArmed(false);
            setAcknowledged(false);
          }}
          className="rounded-lg border border-chrome-border bg-chrome-surface px-3 py-2 text-xs text-chrome-muted hover:text-chrome-text"
        >
          Cancel
        </button>
      </div>
    </div>
  );
};
