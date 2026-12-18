import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Flame,
  RefreshCw,
  ShieldAlert,
  ShieldOff,
  Timer,
} from 'lucide-react';
import {
  DEFAULT_DEADMAN_DURATION_MS,
  INTERNAL_URLS,
  MAX_DEADMAN_DURATION_MS,
  MIN_DEADMAN_DURATION_MS,
} from '@shared/constants';
import type { DeadManCheckInMode } from '@shared/types';
import { useBrowserStore } from '../store/useBrowserStore';

interface PresetOption {
  label: string;
  ms: number;
}

const YEAR_SEC = 365 * 86400;

const PRESETS: PresetOption[] = [
  { label: '15 Min', ms: 15 * 60 * 1000 },
  { label: '1 Hour', ms: 60 * 60 * 1000 },
  { label: '24 Hours', ms: 24 * 60 * 60 * 1000 },
  { label: '7 Days', ms: 7 * 24 * 60 * 60 * 1000 },
  { label: '30 Days', ms: 30 * 24 * 60 * 60 * 1000 },
  { label: '1 Year', ms: 365 * 24 * 60 * 60 * 1000 },
];

function splitDurationMs(totalMs: number): {
  years: number;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
} {
  const totalSec = Math.max(0, Math.floor(totalMs / 1000));
  const years = Math.floor(totalSec / YEAR_SEC);
  const remAfterYears = totalSec % YEAR_SEC;
  const days = Math.floor(remAfterYears / 86400);
  const hours = Math.floor((remAfterYears % 86400) / 3600);
  const minutes = Math.floor((remAfterYears % 3600) / 60);
  const seconds = remAfterYears % 60;
  return { years, days, hours, minutes, seconds };
}

export function formatCountdownMs(ms: number): string {
  const { years, days, hours, minutes, seconds } = splitDurationMs(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  if (years > 0) {
    return `${years}y ${days}d ${pad(hours)}h ${pad(minutes)}m ${pad(seconds)}s`;
  }
  if (days > 0) {
    return `${days}d ${pad(hours)}h ${pad(minutes)}m ${pad(seconds)}s`;
  }
  if (hours > 0) {
    return `${pad(hours)}h ${pad(minutes)}m ${pad(seconds)}s`;
  }
  return `${pad(minutes)}m ${pad(seconds)}s`;
}

function useLiveRemainingMs(enabled: boolean, expiresAt: number | null): number | null {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!enabled || expiresAt === null) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [enabled, expiresAt]);

  if (!enabled || expiresAt === null) return null;
  return Math.max(0, expiresAt - now);
}

/**
 * In-flow imminent warning strip displayed above the viewport when the Dead Man's Switch
 * is close to zero while SCRY is open & unlocked.
 */
export const DeadManWarningBanner: React.FC = () => {
  const deadMan = useBrowserStore((s) => s.deadMan);
  const showToast = useBrowserStore((s) => s.showToast);
  const remainingMs = useLiveRemainingMs(deadMan.enabled, deadMan.expiresAt);
  const [resetting, setResetting] = useState(false);

  if (!deadMan.enabled || remainingMs === null) return null;

  const warnThresholdMs = Math.min(60_000, Math.max(10_000, Math.round(deadMan.durationMs * 0.25)));
  if (remainingMs > warnThresholdMs) return null;

  const handleCheckIn = async () => {
    setResetting(true);
    try {
      const res = await window.browserAPI.deadMan.checkIn();
      if (res.ok) {
        showToast("Dead Man's Switch checked in — countdown reset.");
      } else {
        showToast(res.error ?? 'Failed to reset countdown.', 'error');
      }
    } finally {
      setResetting(false);
    }
  };

  return (
    <div
      role="alert"
      className="flex min-h-[38px] w-full shrink-0 flex-wrap items-center justify-between gap-2 border-b border-red-500/40 bg-red-600/20 px-4 py-1.5 text-xs text-red-200"
    >
      <div className="flex items-center gap-2 min-w-0">
        <Flame className="h-4 w-4 shrink-0 text-red-400 animate-pulse" />
        <span className="font-semibold text-red-300">
          Dead Man&apos;s Switch imminent:
        </span>
        <span className="font-mono font-bold text-white tabular-nums">
          {formatCountdownMs(remainingMs)}
        </span>
        <span className="hidden sm:inline text-red-200/80">
          until automatic Scorched Earth wipe
        </span>
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={resetting}
          onClick={() => void handleCheckIn()}
          className="inline-flex items-center gap-1.5 rounded-md bg-red-500 px-3 py-1 text-[11px] font-bold text-white hover:bg-red-600 disabled:opacity-50 transition-colors"
        >
          <RefreshCw className="h-3 w-3" />
          <span>{resetting ? 'Resetting...' : "I'm Here — Reset Timer"}</span>
        </button>
        <button
          type="button"
          onClick={() => void window.browserAPI.tabs.create({ url: INTERNAL_URLS.vault, active: true })}
          className="rounded-md border border-red-400/35 px-2 py-1 text-[11px] text-red-200 hover:bg-red-500/20"
        >
          Configure
        </button>
      </div>
    </div>
  );
};

/**
 * Live countdown badge shown on the Lock Screen when the Dead Man's Switch is armed.
 */
export const DeadManLockBadge: React.FC = () => {
  const deadMan = useBrowserStore((s) => s.deadMan);
  const remainingMs = useLiveRemainingMs(deadMan.enabled, deadMan.expiresAt);

  if (!deadMan.enabled || remainingMs === null) return null;

  const urgent = remainingMs <= 60_000;

  return (
    <div
      className={[
        'flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs',
        urgent
          ? 'border-red-500/50 bg-red-500/15 text-red-200'
          : 'border-amber-500/35 bg-amber-500/10 text-amber-200',
      ].join(' ')}
    >
      <div className="flex items-center gap-2 min-w-0">
        <Timer
          className={
            urgent
              ? 'h-4 w-4 shrink-0 text-red-400 animate-pulse'
              : 'h-4 w-4 shrink-0 text-amber-400'
          }
        />
        <div className="min-w-0">
          <div className="font-semibold leading-tight">
            Dead Man&apos;s Switch Armed
          </div>
          <div className="text-[11px] opacity-80 truncate">
            Unlock SCRY before expiry to prevent Scorched Earth wipe
          </div>
        </div>
      </div>
      <span className="shrink-0 font-mono text-xs font-bold tabular-nums">
        {formatCountdownMs(remainingMs)}
      </span>
    </div>
  );
};

interface DeadManSwitchControlProps {
  onStatusMessage?: (message: string, tone?: 'info' | 'error') => void;
}

export const DeadManSwitchControl: React.FC<DeadManSwitchControlProps> = ({ onStatusMessage }) => {
  const deadMan = useBrowserStore((s) => s.deadMan);
  const showToast = useBrowserStore((s) => s.showToast);
  const remainingMs = useLiveRemainingMs(deadMan.enabled, deadMan.expiresAt);

  const initialParts = splitDurationMs(deadMan.durationMs || DEFAULT_DEADMAN_DURATION_MS);
  const [years, setYears] = useState(initialParts.years);
  const [days, setDays] = useState(initialParts.days);
  const [hours, setHours] = useState(initialParts.hours);
  const [minutes, setMinutes] = useState(initialParts.minutes);
  const [seconds, setSeconds] = useState(initialParts.seconds);
  const [checkInMode, setCheckInMode] = useState<DeadManCheckInMode>(deadMan.checkInMode);
  const [relaunchAfterNuke, setRelaunchAfterNuke] = useState(deadMan.relaunchAfterNuke);
  const [backgroundWatchdog, setBackgroundWatchdog] = useState(deadMan.backgroundWatchdog);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);

  // Sync local form whenever authoritative Main Process config changes
  useEffect(() => {
    const parts = splitDurationMs(deadMan.durationMs || DEFAULT_DEADMAN_DURATION_MS);
    setYears(parts.years);
    setDays(parts.days);
    setHours(parts.hours);
    setMinutes(parts.minutes);
    setSeconds(parts.seconds);
    setCheckInMode(deadMan.checkInMode);
    setRelaunchAfterNuke(deadMan.relaunchAfterNuke);
    setBackgroundWatchdog(deadMan.backgroundWatchdog);
  }, [
    deadMan.durationMs,
    deadMan.checkInMode,
    deadMan.relaunchAfterNuke,
    deadMan.backgroundWatchdog,
  ]);

  const notify = (msg: string, tone: 'info' | 'error' = 'info') => {
    if (onStatusMessage) onStatusMessage(msg, tone);
    else showToast(msg, tone);
  };

  const clampInt = (val: string, min: number, max: number) => {
    const parsed = Number.parseInt(val, 10);
    if (!Number.isFinite(parsed)) return min;
    return Math.min(max, Math.max(min, parsed));
  };

  const computedMs =
    (years * YEAR_SEC + days * 86400 + hours * 3600 + minutes * 60 + seconds) * 1000;
  const isDurationValid =
    computedMs >= MIN_DEADMAN_DURATION_MS && computedMs <= MAX_DEADMAN_DURATION_MS;

  const applyPreset = (ms: number) => {
    const p = splitDurationMs(ms);
    setYears(p.years);
    setDays(p.days);
    setHours(p.hours);
    setMinutes(p.minutes);
    setSeconds(p.seconds);
  };

  const handleArmOrUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isDurationValid) {
      notify('Duration must be between 10 seconds and 10 years.', 'error');
      return;
    }
    if (!deadMan.enabled && !confirmed) {
      notify("Check the confirmation box before arming the Dead Man's Switch.", 'error');
      return;
    }

    setBusy(true);
    try {
      const res = await window.browserAPI.deadMan.configure({
        enabled: true,
        durationMs: computedMs,
        checkInMode,
        relaunchAfterNuke,
        backgroundWatchdog: deadMan.watchdogSupported ? backgroundWatchdog : false,
        confirmed: true,
      });
      if (!res.ok) {
        notify(res.error ?? "Failed to arm Dead Man's Switch.", 'error');
        return;
      }
      setConfirmed(false);
      notify(
        deadMan.enabled
          ? "Dead Man's Switch updated and countdown reset."
          : `Dead Man's Switch armed for ${formatCountdownMs(computedMs)}.`
      );
    } finally {
      setBusy(false);
    }
  };

  const handleCheckIn = async () => {
    setBusy(true);
    try {
      const res = await window.browserAPI.deadMan.checkIn();
      if (!res.ok) {
        notify(res.error ?? 'Check-in failed.', 'error');
        return;
      }
      notify("Checked in — Dead Man's Switch countdown reset.");
    } finally {
      setBusy(false);
    }
  };

  const handleDisable = async () => {
    setBusy(true);
    try {
      const res = await window.browserAPI.deadMan.disable();
      if (!res.ok) {
        notify(res.error ?? "Failed to disarm Dead Man's Switch.", 'error');
        return;
      }
      setConfirmed(false);
      notify("Dead Man's Switch disarmed.");
    } finally {
      setBusy(false);
    }
  };

  const pctRemaining =
    deadMan.enabled && remainingMs !== null && deadMan.durationMs > 0
      ? Math.max(0, Math.min(100, (remainingMs / deadMan.durationMs) * 100))
      : 0;
  const isCritical = deadMan.enabled && remainingMs !== null && remainingMs <= 60_000;
  const isWarning = deadMan.enabled && pctRemaining <= 25 && !isCritical;

  const previewDeadline = isDurationValid
    ? new Date(Date.now() + computedMs).toLocaleString([], {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : null;

  return (
    <section className="rounded-2xl border border-amber-500/30 bg-chrome-surface p-6 space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div
            className={[
              'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border',
              deadMan.enabled
                ? isCritical
                  ? 'border-red-500/40 bg-red-500/15 text-red-400'
                  : 'border-amber-500/40 bg-amber-500/15 text-amber-400'
                : 'border-chrome-border bg-chrome-bg text-chrome-muted',
            ].join(' ')}
          >
            <Timer className={isCritical ? 'h-4 w-4 animate-pulse' : 'h-4 w-4'} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-chrome-text">
                Dead Man&apos;s Switch (Auto Scorched Earth)
              </h2>
              <span
                className={[
                  'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide',
                  deadMan.enabled
                    ? isCritical
                      ? 'bg-red-500/20 text-red-400'
                      : 'bg-amber-500/20 text-amber-400'
                    : 'bg-chrome-bg text-chrome-muted border border-chrome-border',
                ].join(' ')}
              >
                {deadMan.enabled ? 'Armed' : 'Off'}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-chrome-muted">
              Optional self-destruct timer. If you do not touch or check into SCRY before your
              custom countdown reaches zero, Scorched Earth automatically shreds all vault keys,
              history, bookmarks, notes, and browser caches.
            </p>
          </div>
        </div>
      </div>

      {/* Live Armed Countdown Panel */}
      {deadMan.enabled && remainingMs !== null && deadMan.expiresAt !== null && (
        <div
          className={[
            'rounded-xl border p-4 space-y-3',
            isCritical
              ? 'border-red-500/50 bg-red-950/25'
              : 'border-amber-500/35 bg-chrome-bg',
          ].join(' ')}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-chrome-muted">
                Time Remaining Until Automatic Nuke
              </div>
              <div
                className={[
                  'mt-0.5 font-mono text-2xl font-bold tabular-nums tracking-tight',
                  isCritical
                    ? 'text-red-400'
                    : isWarning
                      ? 'text-amber-400'
                      : 'text-chrome-text',
                ].join(' ')}
              >
                {formatCountdownMs(remainingMs)}
              </div>
              <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-chrome-muted">
                <Clock className="h-3 w-3" />
                <span>
                  Deadline:{' '}
                  {new Date(deadMan.expiresAt).toLocaleString([], {
                    dateStyle: 'medium',
                    timeStyle: 'medium',
                  })}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleCheckIn()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 transition-colors"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>I&apos;m Here — Reset Timer</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleDisable()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-chrome-border bg-chrome-surface px-3.5 py-2 text-xs font-medium text-chrome-muted hover:bg-chrome-hover hover:text-chrome-text disabled:opacity-50 transition-colors"
              >
                <ShieldOff className="h-3.5 w-3.5" />
                <span>Disarm</span>
              </button>
            </div>
          </div>

          {/* Progress Bar */}
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-chrome-surface">
            <div
              style={{ width: `${pctRemaining}%` }}
              className={[
                'h-full transition-all duration-700',
                isCritical ? 'bg-red-500' : isWarning ? 'bg-amber-400' : 'bg-emerald-400',
              ].join(' ')}
            />
          </div>
        </div>
      )}

      {/* Customization Form */}
      <form onSubmit={(e) => void handleArmOrUpdate(e)} className="space-y-4">
        {/* Quick Presets */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label className="text-[11px] font-semibold uppercase tracking-wider text-chrome-muted">
              Quick Presets
            </label>
            <span className="text-[11px] text-chrome-muted">
              Custom range: 10 seconds – 10 years
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {PRESETS.map((preset) => {
              const selected = computedMs === preset.ms;
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => applyPreset(preset.ms)}
                  className={[
                    'rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors',
                    selected
                      ? 'border-chrome-accent bg-chrome-accent-soft text-chrome-accent'
                      : 'border-chrome-border bg-chrome-bg text-chrome-muted hover:bg-chrome-hover hover:text-chrome-text',
                  ].join(' ')}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Custom Years / Days / Hours / Minutes / Seconds Inputs */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
          {[
            { label: 'Years', value: years, max: 10, set: setYears },
            { label: 'Days', value: days, max: 364, set: setDays },
            { label: 'Hours', value: hours, max: 23, set: setHours },
            { label: 'Minutes', value: minutes, max: 59, set: setMinutes },
            { label: 'Seconds', value: seconds, max: 59, set: setSeconds },
          ].map((field) => (
            <label
              key={field.label}
              className="flex flex-col rounded-xl border border-chrome-border bg-chrome-bg px-3 py-2"
            >
              <span className="text-[10px] font-semibold uppercase tracking-wider text-chrome-muted">
                {field.label}
              </span>
              <input
                type="number"
                min={0}
                max={field.max}
                value={field.value}
                onChange={(e) => field.set(clampInt(e.target.value, 0, field.max))}
                aria-label={`Dead Man's Switch ${field.label}`}
                className="mt-1 w-full bg-transparent font-mono text-base font-semibold text-chrome-text focus:outline-none"
              />
            </label>
          ))}
        </div>

        {!isDurationValid ? (
          <div className="flex items-center gap-1.5 text-xs text-red-400">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>Total duration must be at least 10 seconds and at most 10 years.</span>
          </div>
        ) : (
          <div className="text-[11px] text-chrome-muted">
            Selected window:{' '}
            <span className="font-mono font-semibold text-chrome-text">
              {formatCountdownMs(computedMs)}
            </span>
            {previewDeadline && (
              <>
                {' '}
                • Next trigger if set now:{' '}
                <span className="text-chrome-text">{previewDeadline}</span>
              </>
            )}
          </div>
        )}

        {/* Check-In Mode */}
        <div className="space-y-2 border-t border-chrome-border pt-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-chrome-muted">
            What Counts as Touching / Checking In
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {(
              [
                {
                  id: 'activity',
                  title: 'Unlock & Active Use (Recommended)',
                  desc: 'Unlocking SCRY or actively browsing while unlocked resets the countdown. Sitting locked never resets it.',
                },
                {
                  id: 'explicit',
                  title: 'Manual Check-In Button Only',
                  desc: 'Countdown keeps running even while SCRY is open until you explicitly press "I\'m Here — Reset Timer".',
                },
              ] as { id: DeadManCheckInMode; title: string; desc: string }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setCheckInMode(opt.id)}
                className={[
                  'rounded-xl border p-3 text-left transition-all',
                  checkInMode === opt.id
                    ? 'border-chrome-accent bg-chrome-accent-soft'
                    : 'border-chrome-border bg-chrome-bg hover:bg-chrome-hover',
                ].join(' ')}
              >
                <div className="text-xs font-semibold text-chrome-text">{opt.title}</div>
                <div className="mt-1 text-[11px] text-chrome-muted">{opt.desc}</div>
              </button>
            ))}
          </div>
        </div>

        {/* Post-Nuke & Offline Watchdog Options */}
        <div className="space-y-2.5 border-t border-chrome-border pt-4 text-xs">
          <label className="flex items-start gap-2.5 text-chrome-text cursor-pointer">
            <input
              type="checkbox"
              checked={relaunchAfterNuke}
              onChange={(e) => setRelaunchAfterNuke(e.target.checked)}
              className="mt-0.5 accent-amber-500"
            />
            <span>
              <span className="font-medium">Relaunch SCRY fresh after wipe</span>
              <span className="block text-[11px] text-chrome-muted">
                Uncheck to shred all data silently and keep SCRY closed after the switch triggers.
              </span>
            </span>
          </label>

          <label
            className={[
              'flex items-start gap-2.5',
              deadMan.watchdogSupported
                ? 'text-chrome-text cursor-pointer'
                : 'text-chrome-muted opacity-60 cursor-not-allowed',
            ].join(' ')}
          >
            <input
              type="checkbox"
              disabled={!deadMan.watchdogSupported}
              checked={deadMan.watchdogSupported ? backgroundWatchdog : false}
              onChange={(e) => setBackgroundWatchdog(e.target.checked)}
              className="mt-0.5 accent-amber-500"
            />
            <span>
              <span className="font-medium">
                Background OS Watchdog (Wipe even while SCRY stays closed)
              </span>
              <span className="block text-[11px] text-chrome-muted">
                {deadMan.watchdogSupported
                  ? 'Registers a per-user Windows Scheduled Task (SCRY-DeadManSwitch) checking every 5 minutes headlessly. Automatically removed when disarmed or triggered.'
                  : 'Available in the packaged SCRY.exe Windows build. Startup enforcement still wipes immediately whenever SCRY is next opened after expiry.'}
              </span>
            </span>
          </label>
        </div>

        {/* Safety Confirmation when initially arming */}
        {!deadMan.enabled && (
          <label className="flex items-start gap-2 rounded-xl border border-amber-500/35 bg-amber-500/5 p-3 text-[11px] text-chrome-text cursor-pointer">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
              className="mt-0.5 accent-amber-500"
            />
            <span>
              I understand that if I do not touch or check into SCRY before the countdown hits zero,
              all vault keys, encrypted notes, bookmarks, history, cookies, and browser caches will
              be permanently shredded.
            </span>
          </label>
        )}

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="submit"
            disabled={busy || !isDurationValid || (!deadMan.enabled && !confirmed)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-40 transition-colors"
          >
            <ShieldAlert className="h-3.5 w-3.5" />
            <span>
              {busy
                ? 'Saving...'
                : deadMan.enabled
                  ? 'Update Timer & Reset Countdown'
                  : "Arm Dead Man's Switch"}
            </span>
          </button>
        </div>
      </form>
    </section>
  );
};
