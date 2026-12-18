import { app, session } from 'electron';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEADMAN_HEADLESS_FLAG, removeWindowsDeadManWatchdog } from './deadManSwitch';
import type { VaultManager } from './vaultManager';

const KNOWN_SENSITIVE_FILES = [
  'scry-vault.json',
  'scry-vault.json.tmp',
  'scry-deadman.json',
  'scry-deadman.json.tmp',
  'scry-history.enc',
  'scry-history.enc.tmp',
  'scry-bookmarks.enc',
  'scry-bookmarks.enc.tmp',
  'scry-notes.enc',
  'scry-notes.enc.tmp',
  'scry-passwords.enc',
  'scry-passwords.enc.tmp',
  'scry-settings.json',
  'scry-history.json',
  'scry-bookmarks.json',
  'scry-history.scrydat',
  'scry-bookmarks.scrydat',
  'scry-session.scrydat',
  'looking-glass-vault.json',
  'looking-glass-vault.json.tmp',
  'looking-glass-history.enc',
  'looking-glass-bookmarks.enc',
  'looking-glass-notes.enc',
  'aether-settings.json',
  'aether-history.json',
  'aether-bookmarks.json',
  'Preferences',
  'Local State',
];

/**
 * Strict path guard ensuring Scorched Earth can ONLY wipe an isolated browser userData directory
 * (never a drive root, user home directory, Desktop, Documents, or project source folder).
 */
export function isSafeUserDataDir(dirPath: string): boolean {
  if (!dirPath || typeof dirPath !== 'string') return false;
  const resolved = path.resolve(dirPath);
  const parsed = path.parse(resolved);
  // Reject drive roots (C:\, /)
  if (resolved === parsed.root) return false;

  const home = path.resolve(os.homedir());
  if (resolved.toLowerCase() === home.toLowerCase()) return false;

  const segments = resolved
    .slice(parsed.root.length)
    .split(path.sep)
    .filter(Boolean);
  if (segments.length < 2) return false;

  const normLower = resolved.toLowerCase();
  const tmpLower = path.resolve(os.tmpdir()).toLowerCase();
  const baseName = segments[segments.length - 1].toLowerCase();

  // Must live inside OS app-data root or OS temp dir (for isolated test profiles)
  const inWindowsAppData =
    process.platform === 'win32' &&
    (normLower.includes('\\appdata\\roaming\\') || normLower.includes('\\appdata\\local\\'));
  const inMacAppSupport =
    process.platform === 'darwin' && normLower.includes('/library/application support/');
  const inLinuxConfig =
    process.platform === 'linux' &&
    (normLower.includes('/.config/') || normLower.includes('/.local/share/'));
  const inTempDir = normLower.startsWith(tmpLower + path.sep);

  if (!inWindowsAppData && !inMacAppSupport && !inLinuxConfig && !inTempDir) {
    return false;
  }

  // Must not be the bare AppData/Roaming or tmpdir itself
  if (
    baseName === 'roaming' ||
    baseName === 'local' ||
    baseName === 'appdata' ||
    baseName === 'temp' ||
    baseName === 'tmp' ||
    baseName === 'application support' ||
    baseName === '.config'
  ) {
    return false;
  }

  return true;
}

/**
 * Overwrites a file with cryptographically random bytes, then zeroes, before unlinking.
 */
export function secureShredFile(filePath: string): void {
  try {
    if (!fs.existsSync(filePath)) return;
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) return;
    const size = stat.size;
    if (size > 0 && size <= 32 * 1024 * 1024) {
      const fd = fs.openSync(filePath, 'r+');
      try {
        const rand = crypto.randomBytes(size);
        fs.writeSync(fd, rand, 0, size, 0);
        fs.fsyncSync(fd);
        const zeros = Buffer.alloc(size, 0);
        fs.writeSync(fd, zeros, 0, size, 0);
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
    }
    fs.unlinkSync(filePath);
  } catch {
    // Best-effort shred; post-exit cleaner removes anything locked by Chromium
  }
}

function escapeBatchLiteral(value: string): string {
  return value.replace(/%/g, '%%').replace(/"/g, '');
}

function spawnWindowsPostExitNuke(options: {
  pid: number;
  userDataDir: string;
  relaunch: boolean;
  execPath: string;
  execArgs: string[];
}): Promise<void> {
  const safeTarget = escapeBatchLiteral(options.userDataDir);
  const safeExec = escapeBatchLiteral(options.execPath);
  const quotedArgs = options.execArgs
    .map((arg) => `"${escapeBatchLiteral(arg)}"`)
    .join(' ');

  const relaunchLine = options.relaunch
    ? `start "" "${safeExec}" ${quotedArgs}`
    : '';

  const batPath = path.join(
    os.tmpdir(),
    `scry-scorched-${options.pid}-${crypto.randomBytes(4).toString('hex')}.cmd`
  );

  // Retry rd /s /q directly until Chromium exits and releases every file lock — no tasklist/WMI needed
  const batContent = [
    '@echo off',
    `set "TARGET=${safeTarget}"`,
    `ping -n 2 127.0.0.1 >nul`,
    `:wipe`,
    `for /L %%i in (1,1,40) do (`,
    `  if not exist "%TARGET%" goto :recreate`,
    `  rd /s /q "%TARGET%" >nul 2>&1`,
    `  if not exist "%TARGET%" goto :recreate`,
    `  ping -n 2 127.0.0.1 >nul`,
    `)`,
    `:recreate`,
    `mkdir "%TARGET%" >nul 2>&1`,
    relaunchLine,
    `del /f /q "%~f0" >nul 2>&1`,
  ]
    .filter((line) => line !== '')
    .join('\r\n');

  fs.writeFileSync(batPath, batContent, 'utf8');

  return new Promise((resolve) => {
    const child = spawn('cmd.exe', ['/d', '/c', batPath], {
      cwd: os.tmpdir(),
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      child.unref();
      resolve();
    };
    child.once('spawn', () => setTimeout(finish, 100));
    child.once('error', finish);
    setTimeout(finish, 800);
  });
}

function spawnUnixPostExitNuke(options: {
  pid: number;
  userDataDir: string;
  relaunch: boolean;
  execPath: string;
  execArgs: string[];
}): Promise<void> {
  const sq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
  const relaunchCmd = options.relaunch
    ? `${sq(options.execPath)} ${options.execArgs.map(sq).join(' ')} >/dev/null 2>&1 &`
    : '';

  const script = `
i=0
while kill -0 ${options.pid} 2>/dev/null && [ $i -lt 50 ]; do
  sleep 0.2
  i=$((i+1))
done
rm -rf -- ${sq(options.userDataDir)}
mkdir -p -- ${sq(options.userDataDir)}
${relaunchCmd}
`;

  return new Promise((resolve) => {
    const child = spawn('/bin/sh', ['-c', script], {
      cwd: os.tmpdir(),
      detached: true,
      stdio: 'ignore',
    });
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      child.unref();
      resolve();
    };
    child.once('spawn', () => setTimeout(finish, 100));
    child.once('error', finish);
    setTimeout(finish, 800);
  });
}

export async function executeScorchedEarth(options: {
  vaultManager: VaultManager | null;
  closeAllWindows: () => void;
  relaunch?: boolean;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const userDataDir = app.getPath('userData');
  if (!isSafeUserDataDir(userDataDir)) {
    return {
      ok: false,
      error: `Refusing Scorched Earth on unsafe data path: ${userDataDir}`,
    };
  }

  // 0. Remove any registered background Dead Man's Switch OS watchdog
  try {
    await removeWindowsDeadManWatchdog();
  } catch {
    // Best-effort cleanup
  }

  // 1. Immediately zero RAM master key and stop background monitors
  options.vaultManager?.dispose();

  // 2. Cryptographically shred all sensitive vault headers, encrypted blobs, and stores
  for (const filename of KNOWN_SENSITIVE_FILES) {
    secureShredFile(path.join(userDataDir, filename));
  }

  // Also shred any other *.enc or *.json files in top-level userData
  try {
    if (fs.existsSync(userDataDir)) {
      for (const entry of fs.readdirSync(userDataDir, { withFileTypes: true })) {
        if (entry.isFile() && /\.(enc|json|key|tmp)$/i.test(entry.name)) {
          secureShredFile(path.join(userDataDir, entry.name));
        }
      }
    }
  } catch {
    // Proceed to Chromium wipe & full post-exit delete
  }

  // 3. Flush & wipe all Chromium defaultSession caches, cookies, and web storage
  try {
    await Promise.allSettled([
      session.defaultSession.clearCache(),
      session.defaultSession.clearCodeCaches({}),
      session.defaultSession.clearAuthCache(),
      session.defaultSession.clearHostResolverCache(),
      session.defaultSession.clearStorageData(),
    ]);
  } catch {
    // Best-effort before exit
  }

  // 4. Spawn detached post-exit nuker FIRST (while Electron is still alive!) so it waits on our PID
  const relaunch = options.relaunch ?? true;
  const relaunchArgs = process.argv
    .slice(1)
    .filter(
      (arg) =>
        !arg.startsWith('--remote-debugging-port') &&
        arg !== DEADMAN_HEADLESS_FLAG
    );

  const payload = {
    pid: process.pid,
    userDataDir,
    relaunch,
    execPath: process.execPath,
    execArgs: relaunchArgs,
  };

  if (process.platform === 'win32') {
    await spawnWindowsPostExitNuke(payload);
  } else {
    await spawnUnixPostExitNuke(payload);
  }

  // 5. Return IPC reply, then destroy all windows & exit cleanly so the detached cleaner wipes 100% of userData
  setTimeout(() => {
    options.closeAllWindows();
    app.exit(0);
  }, 100);

  return { ok: true };
}
