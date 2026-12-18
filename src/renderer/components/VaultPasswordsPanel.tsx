import React, { useEffect, useMemo, useState } from 'react';
import {
  Copy,
  Eye,
  EyeOff,
  Fingerprint,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Usb,
} from 'lucide-react';
import type { VaultCredential } from '@shared/types';
import { useBrowserStore } from '../store/useBrowserStore';

function generateStrongPassword(length = 20): string {
  const chars =
    'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$%^&*()-_=+[]{}';
  const buf = new Uint32Array(length);
  crypto.getRandomValues(buf);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += chars[buf[i] % chars.length];
  }
  return out;
}

export const VaultPasswordsPanel: React.FC = () => {
  const vault = useBrowserStore((s) => s.vault);
  const clipboardClearSeconds = useBrowserStore((s) => s.settings.clipboardClearSeconds);
  const showToast = useBrowserStore((s) => s.showToast);

  const [verified, setVerified] = useState(false);
  const [verifyPasscode, setVerifyPasscode] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  const [items, setItems] = useState<VaultCredential[]>([]);
  const [query, setQuery] = useState('');
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});

  // Add / Edit form
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [site, setSite] = useState('');
  const [url, setUrl] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showDraftPass, setShowDraftPass] = useState(false);

  const loadPasswords = async () => {
    const list = await window.browserAPI.vault.listPasswords();
    setItems(list);
  };

  useEffect(() => {
    if (verified) {
      void loadPasswords();
    }
  }, [verified]);

  const handleVerify = async (opts: { passcode?: string; useFido2?: boolean; useUsb?: boolean }) => {
    setVerifying(true);
    setVerifyError(null);
    try {
      const res = await window.browserAPI.vault.verifyAccess({
        passcode: opts.passcode,
        useFido2: opts.useFido2,
        usbPath: opts.useUsb ? vault.connectedValidUsbKey?.path : undefined,
      });
      if (res.ok) {
        setVerified(true);
        setVerifyPasscode('');
      } else {
        setVerifyError(res.error ?? 'Verification failed.');
      }
    } finally {
      setVerifying(false);
    }
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (c) =>
        c.site.toLowerCase().includes(q) ||
        c.url.toLowerCase().includes(q) ||
        c.username.toLowerCase().includes(q)
    );
  }, [items, query]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await window.browserAPI.vault.savePassword({
      id: editingId,
      site,
      url,
      username,
      password,
    });
    if (res.ok) {
      setEditingId(undefined);
      setSite('');
      setUrl('');
      setUsername('');
      setPassword('');
      await loadPasswords();
      showToast('Login saved & encrypted in ARX-512 Vault.');
    } else {
      showToast(res.error ?? 'Failed to save login.', 'error');
    }
  };

  const handleDelete = async (id: string) => {
    await window.browserAPI.vault.deletePassword(id);
    await loadPasswords();
    showToast('Login removed from Vault.');
  };

  const handleCopy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      if (label === 'password' && clipboardClearSeconds > 0) {
        showToast(`Copied password (auto-clears clipboard in ${clipboardClearSeconds}s).`);
        window.setTimeout(() => {
          void navigator.clipboard
            .readText()
            .then((current) => {
              if (current === text) {
                void navigator.clipboard.writeText('');
              }
            })
            .catch(() => {});
        }, clipboardClearSeconds * 1000);
      } else {
        showToast(`Copied ${label} to clipboard.`);
      }
    } catch {
      showToast(`Could not copy ${label}.`, 'error');
    }
  };

  const handleAutofill = async (id: string) => {
    const res = await window.browserAPI.vault.autofillPassword(id);
    if (res.ok) {
      showToast('Autofilled login into open web tab.');
    } else {
      showToast(res.error ?? 'Autofill failed.', 'error');
    }
  };

  if (!verified) {
    const hasPasscode = vault.hasPasscode;
    const hasFido = vault.fidoKeys.length > 0;
    const hasUsb = vault.usbKeys.length > 0;
    return (
      <section className="mx-auto max-w-md rounded-2xl border border-chrome-border bg-chrome-surface p-6 space-y-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-chrome-accent-soft text-chrome-accent">
            <Lock className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-chrome-text">Verify Access to Passwords</h2>
            <p className="text-[11px] text-chrome-muted">
              Re-authenticate with your Vault passcode or security key before viewing saved logins.
            </p>
          </div>
        </div>

        {verifyError && (
          <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
            {verifyError}
          </div>
        )}

        {hasPasscode && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleVerify({ passcode: verifyPasscode });
            }}
            className="space-y-2.5"
          >
            <input
              type="password"
              value={verifyPasscode}
              onChange={(e) => setVerifyPasscode(e.target.value)}
              placeholder="Enter Vault passcode"
              autoFocus
              className="w-full rounded-lg border border-chrome-border bg-chrome-bg px-3 py-2 text-xs text-chrome-text focus:border-chrome-accent focus:outline-none"
            />
            <button
              type="submit"
              disabled={verifying || !verifyPasscode}
              className="w-full rounded-lg bg-chrome-accent py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
            >
              {verifying ? 'Verifying...' : 'Unlock Passwords'}
            </button>
          </form>
        )}

        {(hasFido || hasUsb) && (
          <div className="flex flex-wrap gap-2 pt-1">
            {hasFido && (
              <button
                type="button"
                disabled={verifying}
                onClick={() => void handleVerify({ useFido2: true })}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-chrome-border bg-chrome-bg px-3 py-2 text-xs font-medium text-chrome-text hover:bg-chrome-hover disabled:opacity-50"
              >
                <Fingerprint className="h-3.5 w-3.5 text-chrome-accent" />
                <span>Verify with FIDO2 Key</span>
              </button>
            )}
            {hasUsb && (
              <button
                type="button"
                disabled={verifying || !vault.connectedValidUsbKey}
                onClick={() => void handleVerify({ useUsb: true })}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-chrome-border bg-chrome-bg px-3 py-2 text-xs font-medium text-chrome-text hover:bg-chrome-hover disabled:opacity-50"
              >
                <Usb className="h-3.5 w-3.5 text-emerald-400" />
                <span>
                  {vault.connectedValidUsbKey ? 'Verify with USB Key' : 'Insert USB Key'}
                </span>
              </button>
            )}
          </div>
        )}
      </section>
    );
  }

  return (
    <div className="space-y-6">
      {/* Add / Generate Login Form */}
      <form
        onSubmit={(e) => void handleSave(e)}
        className="rounded-2xl border border-chrome-border bg-chrome-surface p-5 space-y-3.5"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-chrome-accent" />
            <h2 className="text-sm font-semibold text-chrome-text">
              {editingId ? 'Edit Saved Login' : 'Add Encrypted Login'}
            </h2>
          </div>
          <span className="rounded bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-400">
            AES-256-GCM ∘ ARX-512
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <input
            type="text"
            value={site}
            onChange={(e) => setSite(e.target.value)}
            placeholder="Site name (e.g. GitHub)"
            required
            className="rounded-lg border border-chrome-border bg-chrome-bg px-3 py-2 text-xs text-chrome-text focus:border-chrome-accent focus:outline-none"
          />
          <input
            type="text"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="URL (optional, e.g. https://github.com)"
            className="rounded-lg border border-chrome-border bg-chrome-bg px-3 py-2 text-xs text-chrome-text focus:border-chrome-accent focus:outline-none"
          />
          <input
            type="text"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="Username or email"
            required
            className="rounded-lg border border-chrome-border bg-chrome-bg px-3 py-2 text-xs text-chrome-text focus:border-chrome-accent focus:outline-none"
          />
          <div className="flex gap-1.5">
            <div className="relative flex-1">
              <input
                type={showDraftPass ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Password"
                required
                className="w-full rounded-lg border border-chrome-border bg-chrome-bg py-2 pl-3 pr-8 font-mono text-xs text-chrome-text focus:border-chrome-accent focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowDraftPass((v) => !v)}
                aria-label={showDraftPass ? 'Hide password' : 'Show password'}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-chrome-muted hover:text-chrome-text"
              >
                {showDraftPass ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                setPassword(generateStrongPassword(20));
                setShowDraftPass(true);
              }}
              title="Generate 20-character strong password"
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-chrome-border bg-chrome-bg px-2.5 py-2 text-xs font-medium text-chrome-text hover:bg-chrome-hover transition-colors"
            >
              <RefreshCw className="h-3.5 w-3.5 text-chrome-accent" />
              <span>Generate</span>
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-lg bg-chrome-accent px-4 py-2 text-xs font-medium text-white hover:opacity-90 transition-opacity"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{editingId ? 'Update Login' : 'Save to Vault'}</span>
          </button>
          {editingId && (
            <button
              type="button"
              onClick={() => {
                setEditingId(undefined);
                setSite('');
                setUrl('');
                setUsername('');
                setPassword('');
              }}
              className="rounded-lg border border-chrome-border px-3 py-2 text-xs text-chrome-muted hover:text-chrome-text"
            >
              Cancel
            </button>
          )}
        </div>
      </form>

      {/* Saved Logins List */}
      <section className="rounded-2xl border border-chrome-border bg-chrome-surface p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-chrome-text">
            Saved Logins ({items.length})
          </h3>
          <div className="relative w-56">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-chrome-muted" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search logins..."
              className="w-full rounded-lg border border-chrome-border bg-chrome-bg py-1.5 pl-8 pr-2.5 text-xs text-chrome-text focus:border-chrome-accent focus:outline-none"
            />
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="rounded-xl border border-dashed border-chrome-border bg-chrome-bg/50 px-4 py-6 text-center text-xs text-chrome-muted">
            {items.length === 0
              ? 'No passwords saved yet. Add a login above — it is encrypted with your ARX-512 Vault key.'
              : 'No saved logins match your search.'}
          </div>
        ) : (
          <ul className="space-y-2">
            {filtered.map((c) => {
              const revealed = Boolean(revealedIds[c.id]);
              return (
                <li
                  key={c.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-chrome-border bg-chrome-bg px-3.5 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-xs font-semibold text-chrome-text">
                        {c.site}
                      </span>
                      {c.url && (
                        <span className="truncate font-mono text-[10px] text-chrome-muted">
                          {c.url}
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-3 text-[11px] text-chrome-muted">
                      <span className="font-mono">{c.username}</span>
                      <span className="font-mono text-chrome-text">
                        {revealed ? c.password : '••••••••••••••••'}
                      </span>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void handleAutofill(c.id)}
                      title="Autofill into open web tab"
                      className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 border border-emerald-500/35 px-2 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/25 transition-colors"
                    >
                      <Sparkles className="h-3 w-3" />
                      <span>Autofill</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopy(c.username, 'username')}
                      title="Copy username"
                      className="rounded-md px-2 py-1 text-[11px] text-chrome-muted hover:bg-chrome-hover hover:text-chrome-text"
                    >
                      User
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopy(c.password, 'password')}
                      title="Copy password"
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-chrome-muted hover:bg-chrome-hover hover:text-chrome-text"
                    >
                      <Copy className="h-3 w-3" />
                      <span>Pass</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setRevealedIds((prev) => ({ ...prev, [c.id]: !prev[c.id] }))
                      }
                      aria-label={revealed ? 'Hide password' : 'Show password'}
                      className="rounded-md p-1.5 text-chrome-muted hover:bg-chrome-hover hover:text-chrome-text"
                    >
                      {revealed ? (
                        <EyeOff className="h-3.5 w-3.5" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(c.id)}
                      aria-label={`Delete ${c.site}`}
                      className="rounded-md p-1.5 text-chrome-muted hover:bg-chrome-hover hover:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
};
