import { app, safeStorage } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

/**
 * OS-bound encrypted JSON store (Windows DPAPI via Electron safeStorage).
 * Guarantees that history and bookmarks are NEVER written as plaintext JSON
 * on disk even before the user configures the ARX-512 Encryption Suite.
 *
 * Once the Encryption Suite (Vault) is enabled, these files are migrated into
 * the ARX-512 Cascade Vault blobs and purged from disk.
 */
export class ProtectedJsonStore<T> {
  private readonly encryptedPath: string;
  private readonly legacyPlainPaths: string[];

  constructor(name: string, legacyNames: string[] = []) {
    const userData = app.getPath('userData');
    this.encryptedPath = path.join(userData, `${name}.scrydat`);
    this.legacyPlainPaths = [name, ...legacyNames].map((n) =>
      path.join(userData, `${n}.json`)
    );
  }

  public read(fallback: () => T): T {
    // 1. Prefer OS-encrypted .scrydat file
    if (fs.existsSync(this.encryptedPath)) {
      try {
        const raw = fs.readFileSync(this.encryptedPath);
        if (safeStorage.isEncryptionAvailable()) {
          const json = safeStorage.decryptString(raw);
          return JSON.parse(json) as T;
        }
      } catch {
        // Fall through to fallback
      }
      return fallback();
    }

    // 2. One-time transparent migration from any legacy plaintext .json file
    for (const legacyPath of this.legacyPlainPaths) {
      if (!fs.existsSync(legacyPath)) continue;
      try {
        const raw = fs.readFileSync(legacyPath, 'utf8');
        const parsed = JSON.parse(raw) as T;
        this.write(parsed);
        this.secureDeleteFile(legacyPath);
        return parsed;
      } catch {
        this.secureDeleteFile(legacyPath);
      }
    }

    return fallback();
  }

  public write(value: T): void {
    const json = JSON.stringify(value);
    if (!safeStorage.isEncryptionAvailable()) {
      // Fail closed: never dump plaintext history/bookmarks if OS encryption is unavailable
      return;
    }
    const encrypted = safeStorage.encryptString(json);
    const tmp = `${this.encryptedPath}.tmp`;
    fs.writeFileSync(tmp, encrypted);
    fs.renameSync(tmp, this.encryptedPath);
    this.purgeLegacyPlaintext();
  }

  public purgeLegacyPlaintext(): void {
    for (const legacyPath of this.legacyPlainPaths) {
      this.secureDeleteFile(legacyPath);
    }
  }

  public purgeAll(): void {
    this.secureDeleteFile(this.encryptedPath);
    this.purgeLegacyPlaintext();
  }

  private secureDeleteFile(filePath: string): void {
    try {
      if (!fs.existsSync(filePath)) return;
      const stat = fs.statSync(filePath);
      if (stat.isFile() && stat.size > 0) {
        fs.writeFileSync(filePath, Buffer.alloc(stat.size, 0));
      }
      fs.unlinkSync(filePath);
    } catch {
      // Ignore cleanup race
    }
  }
}
