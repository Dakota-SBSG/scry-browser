import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { app, dialog, session, type BrowserWindow } from 'electron';
import type { ActionResult, InstalledPlugin } from '@shared/types';

type PluginsListener = (plugins: InstalledPlugin[]) => void;

interface ExtensionManifest {
  name?: string;
  version?: string;
  description?: string;
  manifest_version?: number;
}

function findManifestDir(rootDir: string): string | null {
  if (fs.existsSync(path.join(rootDir, 'manifest.json'))) {
    return rootDir;
  }
  // Check one level deep (common when a zip wraps the extension in a folder)
  try {
    for (const entry of fs.readdirSync(rootDir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        const sub = path.join(rootDir, entry.name);
        if (fs.existsSync(path.join(sub, 'manifest.json'))) {
          return sub;
        }
      }
    }
  } catch {
    // Ignore
  }
  return null;
}

function readManifest(extDir: string): ExtensionManifest | null {
  try {
    const raw = fs.readFileSync(path.join(extDir, 'manifest.json'), 'utf8');
    return JSON.parse(raw) as ExtensionManifest;
  } catch {
    return null;
  }
}

export class PluginManager {
  private readonly pluginsRoot: string;
  private readonly registryPath: string;
  private plugins: InstalledPlugin[] = [];
  private listeners = new Set<PluginsListener>();

  constructor() {
    this.pluginsRoot = path.join(app.getPath('userData'), 'scry-plugins');
    this.registryPath = path.join(this.pluginsRoot, 'registry.json');
    fs.mkdirSync(this.pluginsRoot, { recursive: true });
    this.loadRegistry();
  }

  public list(): InstalledPlugin[] {
    return this.plugins.map((p) => ({ ...p }));
  }

  public subscribe(cb: PluginsListener): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  public async loadEnabledPlugins(): Promise<void> {
    let changed = false;
    for (const plugin of this.plugins) {
      if (!plugin.enabled) continue;
      if (!fs.existsSync(path.join(plugin.path, 'manifest.json'))) {
        plugin.error = 'Plugin files missing from disk.';
        plugin.electronId = null;
        changed = true;
        continue;
      }
      try {
        const loaded = await session.defaultSession.loadExtension(plugin.path, {
          allowFileAccess: false,
        });
        plugin.electronId = loaded.id;
        plugin.error = null;
        changed = true;
      } catch (err) {
        plugin.electronId = null;
        plugin.error = err instanceof Error ? err.message : String(err);
        changed = true;
      }
    }
    if (changed) {
      this.saveRegistry();
      this.emit();
    }
  }

  public async installFromFolder(
    parentWindow: BrowserWindow | null
  ): Promise<ActionResult<InstalledPlugin>> {
    const picker = parentWindow
      ? await dialog.showOpenDialog(parentWindow, {
          title: 'Select Unpacked Extension Folder (containing manifest.json)',
          properties: ['openDirectory'],
        })
      : await dialog.showOpenDialog({
          title: 'Select Unpacked Extension Folder (containing manifest.json)',
          properties: ['openDirectory'],
        });

    if (picker.canceled || picker.filePaths.length === 0) {
      return { ok: false, error: 'Cancelled.' };
    }

    const srcDir = picker.filePaths[0];
    const manifestDir = findManifestDir(srcDir);
    if (!manifestDir) {
      return {
        ok: false,
        error: 'Selected folder does not contain a valid manifest.json.',
      };
    }

    const id = randomUUID().slice(0, 12);
    const destDir = path.join(this.pluginsRoot, id);
    fs.mkdirSync(destDir, { recursive: true });
    fs.cpSync(manifestDir, destDir, { recursive: true });

    return this.registerAndLoadPlugin(id, destDir);
  }

  public async installFromZip(
    parentWindow: BrowserWindow | null
  ): Promise<ActionResult<InstalledPlugin>> {
    const picker = parentWindow
      ? await dialog.showOpenDialog(parentWindow, {
          title: 'Upload Plugin Archive (.zip)',
          filters: [{ name: 'Extension Archive', extensions: ['zip'] }],
          properties: ['openFile'],
        })
      : await dialog.showOpenDialog({
          title: 'Upload Plugin Archive (.zip)',
          filters: [{ name: 'Extension Archive', extensions: ['zip'] }],
          properties: ['openFile'],
        });

    if (picker.canceled || picker.filePaths.length === 0) {
      return { ok: false, error: 'Cancelled.' };
    }

    const zipPath = picker.filePaths[0];
    const id = randomUUID().slice(0, 12);
    const destDir = path.join(this.pluginsRoot, id);
    fs.mkdirSync(destDir, { recursive: true });

    try {
      // Zip Slip protection: inspect all archive entries before extracting
      const listing = execFileSync('tar.exe', ['-tf', zipPath], {
        windowsHide: true,
        encoding: 'utf8',
      });
      for (const rawEntry of listing.split(/\r?\n/)) {
        const entry = rawEntry.trim();
        if (!entry) continue;
        const normalized = entry.replace(/\\/g, '/');
        if (
          normalized.startsWith('/') ||
          /^[a-zA-Z]:/.test(normalized) ||
          normalized.split('/').includes('..')
        ) {
          fs.rmSync(destDir, { recursive: true, force: true });
          return {
            ok: false,
            error: `Blocked unsafe archive entry (path traversal detected): ${entry}`,
          };
        }
      }
      execFileSync('tar.exe', ['-xf', zipPath, '-C', destDir], { windowsHide: true });
    } catch (err) {
      fs.rmSync(destDir, { recursive: true, force: true });
      return {
        ok: false,
        error: `Failed to extract archive: ${err instanceof Error ? err.message : String(err)}`,
      };
    }

    const manifestDir = findManifestDir(destDir);
    if (!manifestDir) {
      fs.rmSync(destDir, { recursive: true, force: true });
      return {
        ok: false,
        error: 'Archive does not contain a valid Chromium manifest.json.',
      };
    }

    return this.registerAndLoadPlugin(id, manifestDir);
  }

  public async toggle(id: string, enabled: boolean): Promise<ActionResult<InstalledPlugin[]>> {
    const plugin = this.plugins.find((p) => p.id === id);
    if (!plugin) {
      return { ok: false, error: 'Plugin not found.' };
    }

    if (enabled) {
      try {
        const loaded = await session.defaultSession.loadExtension(plugin.path, {
          allowFileAccess: false,
        });
        plugin.electronId = loaded.id;
        plugin.enabled = true;
        plugin.error = null;
      } catch (err) {
        plugin.enabled = false;
        plugin.electronId = null;
        plugin.error = err instanceof Error ? err.message : String(err);
        this.saveRegistry();
        this.emit();
        return { ok: false, error: plugin.error };
      }
    } else {
      if (plugin.electronId) {
        try {
          session.defaultSession.removeExtension(plugin.electronId);
        } catch {
          // Ignore if already unloaded
        }
      }
      plugin.electronId = null;
      plugin.enabled = false;
    }

    this.saveRegistry();
    this.emit();
    return { ok: true, data: this.list() };
  }

  public async remove(id: string): Promise<ActionResult<InstalledPlugin[]>> {
    const idx = this.plugins.findIndex((p) => p.id === id);
    if (idx === -1) {
      return { ok: false, error: 'Plugin not found.' };
    }
    const [plugin] = this.plugins.splice(idx, 1);
    if (plugin.electronId) {
      try {
        session.defaultSession.removeExtension(plugin.electronId);
      } catch {
        // Ignore
      }
    }
    const pluginRootDir = path.join(this.pluginsRoot, plugin.id);
    try {
      fs.rmSync(pluginRootDir, { recursive: true, force: true });
    } catch {
      // Ignore
    }

    this.saveRegistry();
    this.emit();
    return { ok: true, data: this.list() };
  }

  private async registerAndLoadPlugin(
    id: string,
    extDir: string
  ): Promise<ActionResult<InstalledPlugin>> {
    const manifest = readManifest(extDir);
    if (!manifest) {
      fs.rmSync(path.join(this.pluginsRoot, id), { recursive: true, force: true });
      return { ok: false, error: 'Could not parse manifest.json.' };
    }

    try {
      const loaded = await session.defaultSession.loadExtension(extDir, {
        allowFileAccess: false,
      });
      const entry: InstalledPlugin = {
        id,
        electronId: loaded.id,
        name: manifest.name?.trim() || loaded.name || 'Custom Plugin',
        version: manifest.version?.trim() || '1.0.0',
        description: manifest.description?.trim() || 'User-installed Chromium extension',
        path: extDir,
        enabled: true,
        installedAt: Date.now(),
        error: null,
      };
      this.plugins.unshift(entry);
      this.saveRegistry();
      this.emit();
      return { ok: true, data: { ...entry } };
    } catch (err) {
      fs.rmSync(path.join(this.pluginsRoot, id), { recursive: true, force: true });
      return {
        ok: false,
        error: `Electron failed to load extension: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }

  private loadRegistry(): void {
    if (!fs.existsSync(this.registryPath)) {
      this.plugins = [];
      return;
    }
    try {
      const raw = JSON.parse(fs.readFileSync(this.registryPath, 'utf8'));
      this.plugins = Array.isArray(raw) ? (raw as InstalledPlugin[]) : [];
    } catch {
      this.plugins = [];
    }
  }

  private saveRegistry(): void {
    try {
      fs.mkdirSync(this.pluginsRoot, { recursive: true });
      fs.writeFileSync(this.registryPath, JSON.stringify(this.plugins, null, 2), 'utf8');
    } catch {
      // Ignore
    }
  }

  private emit(): void {
    const snap = this.list();
    for (const cb of this.listeners) {
      try {
        cb(snap);
      } catch {
        // Ignore
      }
    }
  }
}
