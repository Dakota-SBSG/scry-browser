import { app } from 'electron';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_DEADMAN_DURATION_MS,
  MAX_DEADMAN_DURATION_MS,
  MIN_DEADMAN_DURATION_MS,
} from '@shared/constants';
import type {
  ActionResult,
  DeadManCheckInMode,
  DeadManSwitchConfigInput,
  DeadManSwitchStatus,
} from '@shared/types';

export const DEADMAN_STATE_FILENAME = 'scry-deadman.json';
export const DEADMAN_WATCHDOG_TASK_NAME = 'SCRY-DeadManSwitch';
export const DEADMAN_HEADLESS_FLAG = '--scry-deadman-check';

export interface PersistedDeadManState {
  version: 1;
  enabled: boolean;
  durationMs: number;
  lastCheckInAt: number | null;
  checkInMode: DeadManCheckInMode;
  relaunchAfterNuke: boolean;
  backgroundWatchdog: boolean;
}

type StatusListener = (status: DeadManSwitchStatus) => void;
type TriggerCallback = (options: { relaunchAfterNuke: boolean; reason: 'startup' | 'timer' }) => void;

export function createDefaultDeadManState(): PersistedDeadManState {
  return {
    version: 1,
    enabled: false,
    durationMs: DEFAULT_DEADMAN_DURATION_MS,
    lastCheckInAt: null,
    checkInMode: 'activity',
    relaunchAfterNuke: true,
    backgroundWatchdog: false,
  };
}

/**
 * Pure expiration evaluation helper (deterministic & unit-testable without Electron app).
 */
export function evaluateDeadManState(
  state: PersistedDeadManState,
  now = Date.now()
): {
  expired: boolean;
  expiresAt: number | null;
  remainingMs: number | null;
} {
  if (!state.enabled || state.lastCheckInAt === null) {
    return { expired: false, expiresAt: null, remainingMs: null };
  }
  const expiresAt = state.lastCheckInAt + state.durationMs;
  const remainingMs = Math.max(0, expiresAt - now);
  return {
    expired: now >= expiresAt,
    expiresAt,
    remainingMs,
  };
}

export function readDeadManStateFromDir(dirPath: string): PersistedDeadManState {
  const filePath = path.join(dirPath, DEADMAN_STATE_FILENAME);
  try {
    if (!fs.existsSync(filePath)) return createDefaultDeadManState();
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedDeadManState>;
    const durationMs =
      typeof parsed.durationMs === 'number' &&
      Number.isFinite(parsed.durationMs) &&
      parsed.durationMs >= MIN_DEADMAN_DURATION_MS &&
      parsed.durationMs <= MAX_DEADMAN_DURATION_MS
        ? Math.round(parsed.durationMs)
        : DEFAULT_DEADMAN_DURATION_MS;
    const lastCheckInAt =
      typeof parsed.lastCheckInAt === 'number' && Number.isFinite(parsed.lastCheckInAt)
        ? parsed.lastCheckInAt
        : null;
    const checkInMode: DeadManCheckInMode =
      parsed.checkInMode === 'explicit' ? 'explicit' : 'activity';
    const enabled = Boolean(parsed.enabled) && lastCheckInAt !== null;
    return {
      version: 1,
      enabled,
      durationMs,
      lastCheckInAt,
      checkInMode,
      relaunchAfterNuke: parsed.relaunchAfterNuke !== false,
      backgroundWatchdog: Boolean(parsed.backgroundWatchdog),
    };
  } catch {
    return createDefaultDeadManState();
  }
}

function runSchtasks(args: string[]): Promise<{ ok: boolean; stderr: string }> {
  return new Promise((resolve) => {
    execFile('schtasks.exe', args, { timeout: 6000, windowsHide: true }, (err, _stdout, stderr) => {
      if (err) {
        resolve({ ok: false, stderr: (stderr || err.message || '').trim() });
      } else {
        resolve({ ok: true, stderr: '' });
      }
    });
  });
}

export async function removeWindowsDeadManWatchdog(): Promise<void> {
  if (process.platform !== 'win32') return;
  await runSchtasks(['/Delete', '/TN', DEADMAN_WATCHDOG_TASK_NAME, '/F']);
}

export async function installWindowsDeadManWatchdog(execPath: string): Promise<ActionResult> {
  if (process.platform !== 'win32') {
    return { ok: false, error: 'Background OS watchdog is currently supported on Windows.' };
  }
  const taskCmd = `"${execPath}" ${DEADMAN_HEADLESS_FLAG}`;
  const res = await runSchtasks([
    '/Create',
    '/F',
    '/SC',
    'MINUTE',
    '/MO',
    '5',
    '/TN',
    DEADMAN_WATCHDOG_TASK_NAME,
    '/TR',
    taskCmd,
  ]);
  if (!res.ok) {
    return {
      ok: false,
      error: res.stderr || 'Could not register Windows background watchdog task.',
    };
  }
  return { ok: true };
}

export class DeadManSwitchManager {
  private readonly stateDir: string;
  private readonly statePath: string;
  private state: PersistedDeadManState;
  private triggered = false;
  private tickTimer: NodeJS.Timeout | null = null;
  private lastEmitAt = 0;
  private listeners = new Set<StatusListener>();
  private onTrigger: TriggerCallback | null = null;

  constructor(customDir?: string) {
    this.stateDir = customDir ?? app.getPath('userData');
    this.statePath = path.join(this.stateDir, DEADMAN_STATE_FILENAME);
    this.state = readDeadManStateFromDir(this.stateDir);
  }

  isWatchdogSupported(): boolean {
    return process.platform === 'win32' && app.isPackaged;
  }

  isExpiredNow(now = Date.now()): boolean {
    return evaluateDeadManState(this.state, now).expired;
  }

  getRelaunchAfterNuke(): boolean {
    return this.state.relaunchAfterNuke;
  }

  getStatus(now = Date.now()): DeadManSwitchStatus {
    const evalRes = evaluateDeadManState(this.state, now);
    return {
      enabled: this.state.enabled,
      durationMs: this.state.durationMs,
      lastCheckInAt: this.state.lastCheckInAt,
      expiresAt: evalRes.expiresAt,
      remainingMs: evalRes.remainingMs,
      checkInMode: this.state.checkInMode,
      relaunchAfterNuke: this.state.relaunchAfterNuke,
      backgroundWatchdog: this.state.backgroundWatchdog,
      watchdogSupported: this.isWatchdogSupported(),
      triggered: this.triggered,
    };
  }

  subscribe(listener: StatusListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Checks whether the switch already expired while SCRY was closed and starts
   * the live countdown monitor. Returns true if an immediate startup nuke was triggered.
   */
  startMonitor(onTrigger: TriggerCallback): boolean {
    this.onTrigger = onTrigger;

    if (this.state.enabled && this.isExpiredNow()) {
      this.fireTrigger('startup');
      return true;
    }

    if (!this.tickTimer) {
      this.tickTimer = setInterval(() => {
        this.onTick();
      }, 1000);
      this.tickTimer.unref?.();
    }

    return false;
  }

  /**
   * Called automatically when the Vault unlocks. In 'activity' mode, proving owner
   * presence via unlock immediately resets the countdown.
   */
  onVaultUnlocked(): void {
    if (!this.state.enabled || this.triggered) return;
    if (this.state.checkInMode === 'activity') {
      this.state.lastCheckInAt = Date.now();
      this.saveState();
      this.emitStatus();
    }
  }

  /**
   * Called on active unlocked browser interaction. Throttled to avoid disk thrash,
   * while remaining responsive when close to expiration.
   */
  recordActivity(isVaultLocked: boolean): void {
    if (!this.state.enabled || this.triggered || isVaultLocked) return;
    if (this.state.checkInMode !== 'activity') return;

    const now = Date.now();
    const evalRes = evaluateDeadManState(this.state, now);
    if (evalRes.expired) {
      this.fireTrigger('timer');
      return;
    }

    const elapsedSinceCheckIn =
      this.state.lastCheckInAt !== null ? now - this.state.lastCheckInAt : Infinity;
    const isNearDeadline = evalRes.remainingMs !== null && evalRes.remainingMs <= 30_000;

    if (elapsedSinceCheckIn >= 10_000 || (isNearDeadline && elapsedSinceCheckIn >= 2_000)) {
      this.state.lastCheckInAt = now;
      this.saveState();
      this.emitStatus();
    }
  }

  checkIn(isVaultLocked: boolean): ActionResult<DeadManSwitchStatus> {
    if (isVaultLocked) {
      return {
        ok: false,
        error: "Unlock SCRY Vault before resetting the Dead Man's Switch.",
      };
    }
    if (!this.state.enabled) {
      return { ok: false, error: "Dead Man's Switch is not currently armed." };
    }
    if (this.triggered) {
      return { ok: false, error: "Dead Man's Switch has already triggered." };
    }

    this.state.lastCheckInAt = Date.now();
    this.saveState();
    this.emitStatus();
    return { ok: true, data: this.getStatus() };
  }

  async configure(
    input: DeadManSwitchConfigInput,
    isVaultLocked: boolean
  ): Promise<ActionResult<DeadManSwitchStatus>> {
    if (isVaultLocked) {
      return {
        ok: false,
        error: "Unlock SCRY Vault before configuring the Dead Man's Switch.",
      };
    }
    if (this.triggered) {
      return { ok: false, error: "Dead Man's Switch has already triggered." };
    }

    if (
      !Number.isFinite(input.durationMs) ||
      input.durationMs < MIN_DEADMAN_DURATION_MS ||
      input.durationMs > MAX_DEADMAN_DURATION_MS
    ) {
      return {
        ok: false,
        error: 'Duration must be between 10 seconds and 10 years.',
      };
    }

    if (input.enabled && !this.state.enabled && !input.confirmed) {
      return {
        ok: false,
        error: "Explicit confirmation is required before arming the Dead Man's Switch.",
      };
    }

    const wantWatchdog = Boolean(input.enabled && input.backgroundWatchdog);
    if (wantWatchdog) {
      if (!this.isWatchdogSupported()) {
        return {
          ok: false,
          error: 'Background OS watchdog requires the packaged Windows SCRY executable.',
        };
      }
      const installRes = await installWindowsDeadManWatchdog(process.execPath);
      if (!installRes.ok) {
        return { ok: false, error: installRes.error };
      }
    } else if (this.state.backgroundWatchdog) {
      await removeWindowsDeadManWatchdog();
    }

    this.state = {
      version: 1,
      enabled: input.enabled,
      durationMs: Math.round(input.durationMs),
      lastCheckInAt: input.enabled ? Date.now() : null,
      checkInMode: input.checkInMode ?? this.state.checkInMode,
      relaunchAfterNuke: input.relaunchAfterNuke ?? this.state.relaunchAfterNuke,
      backgroundWatchdog: wantWatchdog,
    };

    this.saveState();
    this.emitStatus();
    return { ok: true, data: this.getStatus() };
  }

  async disable(isVaultLocked: boolean): Promise<ActionResult<DeadManSwitchStatus>> {
    if (isVaultLocked) {
      return {
        ok: false,
        error: "Unlock SCRY Vault before disarming the Dead Man's Switch.",
      };
    }
    if (this.triggered) {
      return { ok: false, error: "Dead Man's Switch has already triggered." };
    }

    if (this.state.backgroundWatchdog) {
      await removeWindowsDeadManWatchdog();
    }

    this.state.enabled = false;
    this.state.lastCheckInAt = null;
    this.state.backgroundWatchdog = false;
    this.saveState();
    this.emitStatus();
    return { ok: true, data: this.getStatus() };
  }

  dispose(): void {
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }

  private onTick(): void {
    if (!this.state.enabled || this.triggered) return;
    const now = Date.now();
    const evalRes = evaluateDeadManState(this.state, now);

    if (evalRes.expired) {
      this.fireTrigger('timer');
      return;
    }

    // Push frequent live ticks when imminent (< 2 min), otherwise every 15s
    const emitInterval =
      evalRes.remainingMs !== null && evalRes.remainingMs <= 120_000 ? 1000 : 15_000;
    if (now - this.lastEmitAt >= emitInterval) {
      this.emitStatus();
    }
  }

  private fireTrigger(reason: 'startup' | 'timer'): void {
    if (this.triggered) return;
    this.triggered = true;
    this.dispose();
    this.emitStatus();
    this.onTrigger?.({
      relaunchAfterNuke: this.state.relaunchAfterNuke,
      reason,
    });
  }

  private saveState(): void {
    try {
      fs.mkdirSync(this.stateDir, { recursive: true });
      const tmpPath = `${this.statePath}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(this.state, null, 2), {
        encoding: 'utf8',
        mode: 0o600,
      });
      fs.renameSync(tmpPath, this.statePath);
    } catch {
      // Best-effort atomic save
    }
  }

  private emitStatus(): void {
    this.lastEmitAt = Date.now();
    const snapshot = this.getStatus();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }
}
