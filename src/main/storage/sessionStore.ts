import { isInternalUrl, isSafeNavigableUrl } from '@shared/urlParser';
import { ProtectedJsonStore } from './protectedJsonStore';

interface SessionSchema {
  urls: string[];
}

/**
 * Encrypted last-session tab store for "Continue where you left off".
 * Uses Windows DPAPI (ProtectedJsonStore) so saved session URLs are never
 * stored in plaintext on disk.
 */
export class SessionStore {
  private protectedStore: ProtectedJsonStore<SessionSchema>;

  constructor() {
    this.protectedStore = new ProtectedJsonStore<SessionSchema>('scry-session');
  }

  getUrls(): string[] {
    const raw = this.protectedStore.read(() => ({ urls: [] }));
    if (!Array.isArray(raw.urls)) return [];
    return raw.urls.filter((u) => typeof u === 'string' && isSafeNavigableUrl(u) && !isInternalUrl(u));
  }

  saveUrls(urls: string[]): void {
    const clean = urls
      .filter((u) => typeof u === 'string' && isSafeNavigableUrl(u) && !isInternalUrl(u))
      .slice(0, 30);
    this.protectedStore.write({ urls: clean });
  }

  clear(): void {
    this.protectedStore.purgeAll();
  }
}
