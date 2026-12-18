import Store from 'electron-store';
import { DEFAULT_SETTINGS } from '@shared/constants';
import type { BrowserSettings } from '@shared/types';
import { asHostname, asSettingsPatch } from '../ipc/validators';

type SettingsListener = (settings: BrowserSettings) => void;

export class SettingsStore {
  private store: Store<BrowserSettings>;
  private listeners = new Set<SettingsListener>();

  constructor() {
    this.store = new Store<BrowserSettings>({
      name: 'scry-settings',
      defaults: DEFAULT_SETTINGS,
    });
  }

  getAll(): BrowserSettings {
    const raw = this.store.store;
    return {
      ...DEFAULT_SETTINGS,
      ...asSettingsPatch(raw),
    };
  }

  update(rawPatch: unknown): BrowserSettings {
    const patch = asSettingsPatch(rawPatch);
    const next: BrowserSettings = {
      ...this.getAll(),
      ...patch,
    };
    this.store.store = next;
    this.emit(next);
    return next;
  }

  toggleSiteAllowlist(rawHostname: string): BrowserSettings {
    const hostname = asHostname(rawHostname);
    const current = this.getAll();
    if (!hostname) return current;

    const existing = new Set(current.adBlockerAllowlist);
    if (existing.has(hostname)) {
      existing.delete(hostname);
    } else {
      existing.add(hostname);
    }

    return this.update({ adBlockerAllowlist: Array.from(existing) });
  }

  subscribe(listener: SettingsListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(settings: BrowserSettings): void {
    for (const listener of this.listeners) {
      listener(settings);
    }
  }
}
