import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LEGACY_VAULT_KEY_FILENAME, VAULT_KEY_FILENAME } from '@shared/constants';
import type { UsbDriveInfo } from '@shared/types';

export interface UsbKeyfileDocument {
  version: 1;
  keyId: string;
  label: string;
  createdAt: number;
  secret: string; // base64url 64-byte hardware secret
}

export interface ConnectedUsbKeyMatch {
  keyId: string;
  label: string;
  path: string;
  secret: Buffer;
}

interface RawDriveRow {
  path: string;
  label: string;
  driveType: 'Removable' | 'Fixed' | 'Custom';
  totalBytes: number;
  freeBytes: number;
}

const MAX_KEYFILE_BYTES = 4096;

export function readKeyfileAtPath(dirPath: string): UsbKeyfileDocument | null {
  try {
    const primaryPath = path.join(dirPath, VAULT_KEY_FILENAME);
    const legacyPath = path.join(dirPath, LEGACY_VAULT_KEY_FILENAME);
    const fullPath = fs.existsSync(primaryPath) ? primaryPath : legacyPath;
    const stat = fs.statSync(fullPath);
    if (!stat.isFile() || stat.size === 0 || stat.size > MAX_KEYFILE_BYTES) {
      return null;
    }
    const raw = fs.readFileSync(fullPath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<UsbKeyfileDocument>;
    if (
      parsed.version !== 1 ||
      typeof parsed.keyId !== 'string' ||
      parsed.keyId.length < 8 ||
      typeof parsed.secret !== 'string' ||
      parsed.secret.length < 32
    ) {
      return null;
    }
    return {
      version: 1,
      keyId: parsed.keyId,
      label: typeof parsed.label === 'string' && parsed.label.trim() ? parsed.label.trim() : 'USB Key',
      createdAt: typeof parsed.createdAt === 'number' ? parsed.createdAt : Date.now(),
      secret: parsed.secret,
    };
  } catch {
    return null;
  }
}

export function writeKeyfileToPath(
  dirPath: string,
  label: string
): { doc: UsbKeyfileDocument; secret: Buffer; keyfilePath: string } {
  const stat = fs.statSync(dirPath);
  if (!stat.isDirectory()) {
    throw new Error('Selected path is not an accessible drive or directory.');
  }

  const secret = crypto.randomBytes(64);
  const doc: UsbKeyfileDocument = {
    version: 1,
    keyId: crypto.randomUUID(),
    label: label.trim() || 'SCRY USB Key',
    createdAt: Date.now(),
    secret: secret.toString('base64url'),
  };

  const keyfilePath = path.join(dirPath, VAULT_KEY_FILENAME);
  const tempPath = `${keyfilePath}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(doc, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tempPath, keyfilePath);

  return { doc, secret, keyfilePath };
}

function listWindowsDrives(): Promise<RawDriveRow[]> {
  return new Promise((resolve) => {
    const psScript =
      "$arr = @([System.IO.DriveInfo]::GetDrives() | Where-Object { $_.IsReady -and ($_.DriveType -eq 'Removable' -or $_.DriveType -eq 'Fixed') } | ForEach-Object { [pscustomobject]@{ path = $_.Name; label = $_.VolumeLabel; driveType = $_.DriveType.ToString(); totalBytes = [int64]$_.TotalSize; freeBytes = [int64]$_.AvailableFreeSpace } }); ConvertTo-Json -InputObject $arr -Compress";

    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', psScript],
      { timeout: 3000, windowsHide: true },
      (err, stdout) => {
        if (err || !stdout.trim()) {
          resolve([]);
          return;
        }
        try {
          const parsed = JSON.parse(stdout.trim()) as RawDriveRow[] | RawDriveRow;
          const rows = Array.isArray(parsed) ? parsed : [parsed];
          resolve(
            rows
              .filter((r) => r && typeof r.path === 'string')
              .map((r) => ({
                path: r.path,
                label: r.label?.trim() || (r.driveType === 'Removable' ? 'USB Drive' : 'Local Drive'),
                driveType: r.driveType === 'Removable' ? 'Removable' : 'Fixed',
                totalBytes: Number(r.totalBytes) || 0,
                freeBytes: Number(r.freeBytes) || 0,
              }))
          );
        } catch {
          resolve([]);
        }
      }
    );
  });
}

function listUnixVolumes(): RawDriveRow[] {
  const candidates: string[] = [];
  if (process.platform === 'darwin') {
    candidates.push('/Volumes');
  } else {
    const user = os.userInfo().username;
    candidates.push(`/media/${user}`, `/run/media/${user}`, '/mnt');
  }

  const results: RawDriveRow[] = [];
  for (const base of candidates) {
    try {
      if (!fs.existsSync(base)) continue;
      for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        if (process.platform === 'darwin' && entry.name === 'Macintosh HD') continue;
        results.push({
          path: path.join(base, entry.name),
          label: entry.name,
          driveType: 'Removable',
          totalBytes: 0,
          freeBytes: 0,
        });
      }
    } catch {
      // Ignore inaccessible mount roots
    }
  }
  return results;
}

export class UsbKeyManager {
  async listDrives(
    registeredKeyIds: ReadonlySet<string>,
    extraPaths: readonly string[] = []
  ): Promise<UsbDriveInfo[]> {
    const rawDrives =
      process.platform === 'win32' ? await listWindowsDrives() : listUnixVolumes();

    const byPath = new Map<string, UsbDriveInfo>();

    // Prioritize removable drives first; include non-system fixed drives only if they already hold a keyfile
    const systemDrive = (process.env.SystemDrive || 'C:').toUpperCase();

    for (const row of rawDrives) {
      const keyDoc = readKeyfileAtPath(row.path);
      const isRemovable = row.driveType === 'Removable';
      const isSystem =
        process.platform === 'win32' && row.path.toUpperCase().startsWith(systemDrive);

      // Show all Removable drives, plus any non-system drive that already has a keyfile
      if (!isRemovable && (!keyDoc || isSystem)) {
        continue;
      }

      const normKey = path.resolve(row.path).toLowerCase();
      byPath.set(normKey, {
        path: row.path,
        label: row.label,
        driveType: row.driveType,
        totalBytes: row.totalBytes,
        freeBytes: row.freeBytes,
        hasKeyfile: keyDoc !== null,
        keyId: keyDoc?.keyId ?? null,
        keyLabel: keyDoc?.label ?? null,
        isRegisteredKey: keyDoc !== null && registeredKeyIds.has(keyDoc.keyId),
      });
    }

    // Also include any remembered custom paths (e.g., external USB SSD mounted as Fixed or custom folder)
    for (const customPath of extraPaths) {
      if (!customPath) continue;
      try {
        if (!fs.existsSync(customPath) || !fs.statSync(customPath).isDirectory()) continue;
        const normKey = path.resolve(customPath).toLowerCase();
        if (byPath.has(normKey)) continue;
        const keyDoc = readKeyfileAtPath(customPath);
        byPath.set(normKey, {
          path: customPath,
          label: keyDoc?.label || path.basename(customPath) || customPath,
          driveType: 'Custom',
          totalBytes: 0,
          freeBytes: 0,
          hasKeyfile: keyDoc !== null,
          keyId: keyDoc?.keyId ?? null,
          keyLabel: keyDoc?.label ?? null,
          isRegisteredKey: keyDoc !== null && registeredKeyIds.has(keyDoc.keyId),
        });
      } catch {
        // Drive unplugged or inaccessible
      }
    }

    return Array.from(byPath.values()).sort((a, b) => {
      if (a.isRegisteredKey !== b.isRegisteredKey) return a.isRegisteredKey ? -1 : 1;
      if (a.driveType === 'Removable' && b.driveType !== 'Removable') return -1;
      if (b.driveType === 'Removable' && a.driveType !== 'Removable') return 1;
      return a.path.localeCompare(b.path);
    });
  }

  inspectDirectory(dirPath: string, registeredKeyIds: ReadonlySet<string>): UsbDriveInfo {
    const keyDoc = readKeyfileAtPath(dirPath);
    return {
      path: dirPath,
      label: keyDoc?.label || path.basename(dirPath) || dirPath,
      driveType: 'Custom',
      totalBytes: 0,
      freeBytes: 0,
      hasKeyfile: keyDoc !== null,
      keyId: keyDoc?.keyId ?? null,
      keyLabel: keyDoc?.label ?? null,
      isRegisteredKey: keyDoc !== null && registeredKeyIds.has(keyDoc.keyId),
    };
  }

  async findConnectedRegisteredKey(
    registeredKeyIds: ReadonlySet<string>,
    extraPaths: readonly string[] = []
  ): Promise<ConnectedUsbKeyMatch | null> {
    if (registeredKeyIds.size === 0) return null;
    const drives = await this.listDrives(registeredKeyIds, extraPaths);
    for (const drive of drives) {
      if (!drive.isRegisteredKey) continue;
      const doc = readKeyfileAtPath(drive.path);
      if (!doc || !registeredKeyIds.has(doc.keyId)) continue;
      return {
        keyId: doc.keyId,
        label: doc.label,
        path: drive.path,
        secret: Buffer.from(doc.secret, 'base64url'),
      };
    }
    return null;
  }
}
