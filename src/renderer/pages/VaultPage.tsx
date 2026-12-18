import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  FileLock2,
  Fingerprint,
  FolderOpen,
  HardDrive,
  KeyRound,
  Lock,
  LockOpen,
  NotebookPen,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Usb,
} from 'lucide-react';
import type { FidoDeviceInfo, UsbDriveInfo, VaultNote, VaultUnlockMode } from '@shared/types';
import { useScryIcon } from '../hooks/useScryIcon';
import { RecoveryKeyStep, SetupWizardView } from '../components/VaultGate';
import { VaultPasswordsPanel } from '../components/VaultPasswordsPanel';
import { useBrowserStore } from '../store/useBrowserStore';

type VaultTab = 'security' | 'passwords' | 'files' | 'notes';

export const VaultPage: React.FC = () => {
  const scryIcon = useScryIcon();
  const vault = useBrowserStore((s) => s.vault);
  const showToast = useBrowserStore((s) => s.showToast);

  const [inlineRecoveryKey, setInlineRecoveryKey] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<VaultTab>('security');

  // Keys & Config state
  const [fidoDevices, setFidoDevices] = useState<FidoDeviceInfo[]>(vault.connectedFidoDevices);
  const [newFidoLabel, setNewFidoLabel] = useState('');
  const [registeringFido, setRegisteringFido] = useState(false);
  const [drives, setDrives] = useState<UsbDriveInfo[]>([]);
  const [scanning, setScanning] = useState(false);
  const [newKeyDrive, setNewKeyDrive] = useState('');
  const [newKeyLabel, setNewKeyLabel] = useState('Backup USB Key');
  const [passcodeFor2fa, setPasscodeFor2fa] = useState('');
  const [currentPasscode, setCurrentPasscode] = useState('');
  const [newPasscode, setNewPasscode] = useState('');
  const [disableConfirm, setDisableConfirm] = useState('');
  const [showDisableConfirm, setShowDisableConfirm] = useState(false);

  // File Locker state
  const [useCustomPassphrase, setUseCustomPassphrase] = useState(false);
  const [filePassphrase, setFilePassphrase] = useState('');
  const [lastFileStatus, setLastFileStatus] = useState<string | null>(null);

  // Encrypted Notes state
  const [notes, setNotes] = useState<VaultNote[]>([]);
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [noteTitle, setNoteTitle] = useState('');
  const [noteBody, setNoteBody] = useState('');

  const refreshDrives = useCallback(async () => {
    setScanning(true);
    try {
      const [fidoList, driveList] = await Promise.all([
        window.browserAPI.vault.listFidoDevices(),
        window.browserAPI.vault.listDrives(),
      ]);
      setFidoDevices(fidoList);
      if (fidoList.length > 0) {
        setNewFidoLabel((prev) => prev || fidoList[0].name);
      }
      setDrives(driveList);
      setNewKeyDrive((prev) => prev || driveList[0]?.path || '');
    } finally {
      setScanning(false);
    }
  }, []);

  const refreshNotes = useCallback(async () => {
    if (!vault.configured || vault.locked) return;
    const list = await window.browserAPI.vault.listNotes();
    setNotes(list);
  }, [vault.configured, vault.locked]);

  useEffect(() => {
    if (vault.configured && !vault.locked) {
      void refreshDrives();
      void refreshNotes();
    }
  }, [vault.configured, vault.locked, refreshDrives, refreshNotes]);

  if (inlineRecoveryKey) {
    return (
      <div className="h-full w-full overflow-y-auto bg-chrome-bg p-4 sm:p-6 lg:p-10">
        <div className="flex min-h-full w-full items-center justify-center">
          <RecoveryKeyStep
            recoveryKey={inlineRecoveryKey}
            onDone={() => setInlineRecoveryKey(null)}
          />
        </div>
      </div>
    );
  }

  if (!vault.configured) {
    return (
      <div className="h-full w-full overflow-y-auto bg-chrome-bg p-4 sm:p-6 lg:p-10">
        <div className="flex min-h-full w-full items-center justify-center">
          <SetupWizardView
            allowSkip={false}
            onSetupComplete={(key) => setInlineRecoveryKey(key)}
          />
        </div>
      </div>
    );
  }

  const handleBrowseDrive = async () => {
    const res = await window.browserAPI.vault.pickKeyDirectory();
    if (res.ok && res.data) {
      const picked = res.data;
      setDrives((prev) => (prev.some((d) => d.path === picked.path) ? prev : [picked, ...prev]));
      setNewKeyDrive(picked.path);
    }
  };

  const handleProvisionUsb = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newKeyDrive) {
      showToast('Select a USB drive or folder first.', 'error');
      return;
    }
    const res = await window.browserAPI.vault.provisionUsbKey({
      drivePath: newKeyDrive,
      label: newKeyLabel.trim() || 'USB Key',
      passcodeFor2fa: passcodeFor2fa || undefined,
    });
    if (!res.ok) {
      showToast(res.error ?? 'Failed to activate USB key.', 'error');
      return;
    }
    setNewKeyLabel('Backup USB Key');
    setPasscodeFor2fa('');
    showToast('USB hardware key activated and written to drive.');
    void refreshDrives();
  };

  const handleRevokeUsb = async (keyId: string) => {
    const res = await window.browserAPI.vault.revokeUsbKey(keyId);
    if (!res.ok) {
      showToast(res.error ?? 'Could not revoke USB key.', 'error');
      return;
    }
    showToast('USB key revoked.');
    void refreshDrives();
  };

  const handleProvisionFido = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegisteringFido(true);
    try {
      const dev = fidoDevices[0];
      const res = await window.browserAPI.vault.provisionFidoKey({
        label: newFidoLabel.trim() || dev?.name || 'FIDO2 Security Key',
        deviceName: dev?.name,
        vendorId: dev?.vendorId,
        productId: dev?.productId,
        passcodeFor2fa: passcodeFor2fa || undefined,
      });
      if (!res.ok) {
        showToast(res.error ?? 'FIDO2 security key registration failed.', 'error');
        return;
      }
      setPasscodeFor2fa('');
      showToast('FIDO2 hardware security key registered!');
      void refreshDrives();
    } finally {
      setRegisteringFido(false);
    }
  };

  const handleRevokeFido = async (keyId: string) => {
    const res = await window.browserAPI.vault.revokeFidoKey(keyId);
    if (!res.ok) {
      showToast(res.error ?? 'Could not revoke FIDO2 key.', 'error');
      return;
    }
    showToast('FIDO2 security key revoked.');
    void refreshDrives();
  };

  const handleChangeMode = async (nextMode: VaultUnlockMode) => {
    const res = await window.browserAPI.vault.updateConfig({
      unlockMode: nextMode,
      passcodeFor2fa: passcodeFor2fa || undefined,
    });
    if (!res.ok) {
      showToast(res.error ?? 'Could not switch unlock mode.', 'error');
      return;
    }
    setPasscodeFor2fa('');
    showToast(`Unlock mode updated to ${nextMode}.`);
  };

  const handleChangePasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await window.browserAPI.vault.changePasscode({
      currentPasscode: currentPasscode || undefined,
      newPasscode,
    });
    if (!res.ok) {
      showToast(res.error ?? 'Failed to update passcode.', 'error');
      return;
    }
    setCurrentPasscode('');
    setNewPasscode('');
    showToast('Vault passcode updated.');
  };

  const handleDisableVault = async (e: React.FormEvent) => {
    e.preventDefault();
    const input = disableConfirm.trim();
    const looksLikeRecovery = input.replace(/-/g, '').length === 24;
    const res = await window.browserAPI.vault.disable(
      looksLikeRecovery ? { recoveryKey: input } : { passcode: input }
    );
    if (!res.ok) {
      showToast(res.error ?? 'Could not disable vault.', 'error');
      return;
    }
    setDisableConfirm('');
    setShowDisableConfirm(false);
    showToast('Encryption suite disabled and browser data decrypted.');
  };

  const handleEncryptFile = async () => {
    const res = await window.browserAPI.vault.encryptFile(
      useCustomPassphrase ? { customPassphrase: filePassphrase } : undefined
    );
    if (!res.ok || !res.data) {
      if (res.error !== 'Cancelled.') showToast(res.error ?? 'Encryption failed.', 'error');
      return;
    }
    setLastFileStatus(`Encrypted "${res.data.sourceName}" -> ${res.data.outputPath}`);
    showToast(`Encrypted ${res.data.sourceName} successfully.`);
  };

  const handleDecryptFile = async () => {
    const res = await window.browserAPI.vault.decryptFile(
      useCustomPassphrase ? { customPassphrase: filePassphrase } : undefined
    );
    if (!res.ok || !res.data) {
      if (res.error !== 'Cancelled.') showToast(res.error ?? 'Decryption failed.', 'error');
      return;
    }
    setLastFileStatus(`Decrypted "${res.data.sourceName}" -> ${res.data.outputPath}`);
    showToast(`Decrypted ${res.data.sourceName} (GCM verified).`);
  };

  const handleSaveNote = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await window.browserAPI.vault.saveNote({
      id: selectedNoteId ?? undefined,
      title: noteTitle,
      body: noteBody,
    });
    if (res.ok && res.data) {
      setSelectedNoteId(res.data.id);
      await refreshNotes();
      showToast('Encrypted note saved.');
    }
  };

  const handleDeleteNote = async (id: string) => {
    await window.browserAPI.vault.deleteNote(id);
    if (selectedNoteId === id) {
      setSelectedNoteId(null);
      setNoteTitle('');
      setNoteBody('');
    }
    await refreshNotes();
  };

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-chrome-bg">
      {/* Top Header */}
      <div className="border-b border-chrome-border bg-chrome-bg px-4 sm:px-6 lg:px-10 py-5">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <img
              src={scryIcon}
              alt="SCRY"
              className="h-10 w-10 rounded-xl object-contain"
            />
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-semibold text-chrome-text">
                  SCRY Encryption Suite
                </h1>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-400">
                  <ShieldCheck className="h-3 w-3" /> {vault.cipher} Active
                </span>
              </div>
              <p className="text-xs text-chrome-muted">
                History, Bookmarks, Quick Links, and Vault Notes are encrypted at rest.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void window.browserAPI.vault.lock()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-chrome-accent px-4 py-2 text-xs font-semibold text-white hover:opacity-90 transition-opacity"
          >
            <Lock className="h-3.5 w-3.5" />
            <span>Lock Now (Ctrl+Shift+L)</span>
          </button>
        </div>

        {/* Sub-Navigation Tabs */}
        <div className="mx-auto mt-4 flex max-w-6xl flex-wrap gap-1.5">
          {(
            [
              { id: 'security', label: 'Keys & Protection', icon: KeyRound },
              { id: 'passwords', label: 'Passwords', icon: Lock },
              { id: 'files', label: 'File Locker (.scryvault)', icon: FileLock2 },
              { id: 'notes', label: `Encrypted Notes (${notes.length})`, icon: NotebookPen },
            ] as { id: VaultTab; label: string; icon: React.ComponentType<{ className?: string }> }[]
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={[
                  'flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors',
                  active
                    ? 'bg-chrome-accent-soft text-chrome-accent'
                    : 'text-chrome-muted hover:bg-chrome-hover hover:text-chrome-text',
                ].join(' ')}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 lg:px-10 py-6">
        <div className="mx-auto max-w-6xl space-y-6 pb-10">
          {activeTab === 'security' && (
            <>
              {/* Cryptographic Cascade & Runtime Hardening Status */}
              <section className="rounded-2xl border border-chrome-border bg-chrome-surface p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-chrome-text">
                      Cryptographic Cascade &amp; Runtime Hardening
                    </h2>
                    <p className="text-xs text-chrome-muted">
                      Pure 32-bit integer ARX-512 chaotic stream mixer sandwiched between dual
                      authenticated ciphers with rotating RAM key masking.
                    </p>
                  </div>
                  <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-400">
                    v2 Triple-Layer Cascade
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-[11px]">
                  <div className="rounded-xl border border-chrome-border bg-chrome-bg p-3">
                    <div className="text-[10px] uppercase tracking-wider text-chrome-muted">
                      Cipher Pipeline
                    </div>
                    <div className="mt-1 font-mono font-semibold text-chrome-text">
                      AES-256-GCM → ARX-512 → AES-256-GCM
                    </div>
                  </div>
                  <div className="rounded-xl border border-chrome-border bg-chrome-bg p-3">
                    <div className="text-[10px] uppercase tracking-wider text-chrome-muted">
                      Key Derivation
                    </div>
                    <div className="mt-1 font-mono font-semibold text-chrome-text">
                      {vault.kdf}
                    </div>
                  </div>
                  <div className="rounded-xl border border-chrome-border bg-chrome-bg p-3">
                    <div className="text-[10px] uppercase tracking-wider text-chrome-muted">
                      RAM Key Shield
                    </div>
                    <div className="mt-1 font-mono font-semibold text-emerald-400">
                      {vault.hardening.ramKeyShieldActive
                        ? `ARX-Masked (${vault.hardening.ramMaskRotations} rotations)`
                        : 'Zeroed in RAM'}
                    </div>
                  </div>
                  <div className="rounded-xl border border-chrome-border bg-chrome-bg p-3">
                    <div className="text-[10px] uppercase tracking-wider text-chrome-muted">
                      Binary Integrity
                    </div>
                    <div className="mt-1 font-mono font-semibold text-chrome-text">
                      {vault.hardening.bytecodeProtected
                        ? 'V8 Bytecode + Fuses Locked'
                        : vault.hardening.packagedBinary
                          ? 'Packaged + Fuses Locked'
                          : 'Dev Bundle Mode'}
                    </div>
                  </div>
                </div>
              </section>

              {/* Unlock Mode & Auto-Lock */}
              <section className="rounded-2xl border border-chrome-border bg-chrome-surface p-6 space-y-4">
                <h2 className="text-sm font-semibold text-chrome-text">Unlock Policy</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {(
                    [
                      { id: 'passcode', label: 'Passcode Only' },
                      { id: 'usb', label: 'USB Key Only' },
                      { id: 'passcode-or-usb', label: 'Passcode or USB' },
                      { id: 'passcode-and-usb', label: 'Passcode + USB (2FA)' },
                    ] as { id: VaultUnlockMode; label: string }[]
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => void handleChangeMode(m.id)}
                      className={[
                        'rounded-xl border px-3 py-2.5 text-left text-xs font-medium transition-all',
                        vault.unlockMode === m.id
                          ? 'border-chrome-accent bg-chrome-accent-soft text-chrome-accent'
                          : 'border-chrome-border bg-chrome-bg text-chrome-text hover:bg-chrome-hover',
                      ].join(' ')}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-t border-chrome-border pt-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-chrome-muted">Auto-lock on inactivity</span>
                    <select
                      value={vault.autoLockMinutes}
                      onChange={(e) =>
                        void window.browserAPI.vault.updateConfig({
                          autoLockMinutes: Number(e.target.value),
                        })
                      }
                      className="rounded-lg border border-chrome-border bg-chrome-bg px-3 py-1.5 text-xs text-chrome-text"
                    >
                      <option value={0}>Never</option>
                      <option value={1}>1 min</option>
                      <option value={5}>5 min</option>
                      <option value={15}>15 min</option>
                      <option value={30}>30 min</option>
                      <option value={60}>1 hour</option>
                    </select>
                  </div>

                  <label className="flex items-center justify-between text-xs text-chrome-muted cursor-pointer">
                    <span>Auto-lock when hardware key is unplugged</span>
                    <input
                      type="checkbox"
                      checked={vault.lockOnUsbRemove}
                      disabled={vault.usbKeys.length === 0 && vault.fidoKeys.length === 0}
                      onChange={(e) =>
                        void window.browserAPI.vault.updateConfig({
                          lockOnUsbRemove: e.target.checked,
                        })
                      }
                      className="accent-indigo-500"
                    />
                  </label>
                </div>

                {/* Optional passcode input for switching into 2FA or provisioning 2FA keys */}
                <div className="flex items-center gap-2 border-t border-chrome-border pt-3 text-xs">
                  <span className="text-chrome-muted shrink-0">
                    Passcode (required when enabling/adding 2FA):
                  </span>
                  <input
                    type="password"
                    value={passcodeFor2fa}
                    onChange={(e) => setPasscodeFor2fa(e.target.value)}
                    placeholder="Enter passcode if switching to 2FA..."
                    className="flex-1 rounded-lg border border-chrome-border bg-chrome-bg px-3 py-1.5 text-xs text-chrome-text focus:border-chrome-accent focus:outline-none"
                  />
                </div>
              </section>

              {/* FIDO2 Hardware Security Keys (Thetis FIDO2, YubiKey, Titan, etc.) */}
              <section className="rounded-2xl border border-chrome-border bg-chrome-surface p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Fingerprint className="h-4 w-4 text-chrome-accent" />
                    <h2 className="text-sm font-semibold text-chrome-text">
                      FIDO2 Hardware Security Keys ({vault.fidoKeys.length})
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => void refreshDrives()}
                    className="flex items-center gap-1 rounded-lg border border-chrome-border bg-chrome-bg px-2.5 py-1.5 text-xs text-chrome-muted hover:text-chrome-text"
                  >
                    <RefreshCw className={`h-3 w-3 ${scanning ? 'animate-spin' : ''}`} />
                    Scan Hardware
                  </button>
                </div>

                {fidoDevices.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {fidoDevices.map((d) => (
                      <div
                        key={d.instanceId}
                        className="inline-flex items-center gap-2 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-300"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                        <span className="font-medium">{d.name}</span>
                        <span className="font-mono text-[10px] opacity-80">
                          VID_{d.vendorId}:PID_{d.productId}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {vault.fidoKeys.length > 0 && (
                  <div className="divide-y divide-chrome-border rounded-xl border border-chrome-border bg-chrome-bg">
                    {vault.fidoKeys.map((k) => (
                      <div
                        key={k.keyId}
                        className="flex items-center justify-between gap-3 px-4 py-3 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-chrome-text">{k.label}</span>
                            <span
                              className={[
                                'rounded-full px-2 py-0.5 text-[10px] font-medium',
                                k.connected
                                  ? 'bg-emerald-500/15 text-emerald-400'
                                  : 'bg-chrome-surface text-chrome-muted',
                              ].join(' ')}
                            >
                              {k.connected ? 'Connected' : 'Unplugged'}
                            </span>
                            <span className="rounded bg-chrome-surface px-1.5 py-0.5 font-mono text-[10px] text-chrome-accent border border-chrome-border">
                              {k.hmacSecretBacked ? 'CTAP2 HMAC-Secret' : 'ECDSA P-256 + DPAPI'}
                            </span>
                          </div>
                          <div className="mt-0.5 font-mono text-[11px] text-chrome-muted">
                            {k.deviceName} • VID_{k.vendorId}:PID_{k.productId}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleRevokeFido(k.keyId)}
                          className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs text-red-400 hover:bg-red-500/15"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Revoke
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <form
                  onSubmit={(e) => void handleProvisionFido(e)}
                  className="flex flex-wrap items-center gap-2.5 rounded-xl border border-chrome-border bg-chrome-bg p-3.5"
                >
                  <input
                    type="text"
                    value={newFidoLabel}
                    onChange={(e) => setNewFidoLabel(e.target.value)}
                    placeholder="Key nickname (e.g. Thetis FIDO2 Primary)"
                    className="flex-1 min-w-[200px] rounded-lg border border-chrome-border bg-chrome-surface px-3 py-2 text-xs text-chrome-text focus:border-chrome-accent focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={registeringFido}
                    className="flex items-center gap-1.5 rounded-lg bg-chrome-accent px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
                  >
                    <Fingerprint className="h-3.5 w-3.5" />
                    <span>
                      {registeringFido ? 'Touch Security Key Now...' : 'Activate FIDO2 Security Key'}
                    </span>
                  </button>
                </form>
              </section>

              {/* USB Flash Drive Keyfiles Manager */}
              <section className="rounded-2xl border border-chrome-border bg-chrome-surface p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Usb className="h-4 w-4 text-chrome-accent" />
                    <h2 className="text-sm font-semibold text-chrome-text">
                      USB Flash Drive Keys ({vault.usbKeys.length})
                    </h2>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void refreshDrives()}
                      className="flex items-center gap-1 rounded-lg border border-chrome-border bg-chrome-bg px-2.5 py-1.5 text-xs text-chrome-muted hover:text-chrome-text"
                    >
                      <RefreshCw className={`h-3 w-3 ${scanning ? 'animate-spin' : ''}`} />
                      Scan Drives
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleBrowseDrive()}
                      className="flex items-center gap-1 rounded-lg border border-chrome-border bg-chrome-bg px-2.5 py-1.5 text-xs text-chrome-text hover:bg-chrome-hover"
                    >
                      <FolderOpen className="h-3 w-3" />
                      Browse Drive / Folder
                    </button>
                  </div>
                </div>

                {vault.usbKeys.length > 0 && (
                  <div className="divide-y divide-chrome-border rounded-xl border border-chrome-border bg-chrome-bg">
                    {vault.usbKeys.map((k) => (
                      <div
                        key={k.keyId}
                        className="flex items-center justify-between gap-3 px-4 py-3 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-chrome-text">{k.label}</span>
                            <span
                              className={[
                                'rounded-full px-2 py-0.5 text-[10px] font-medium',
                                k.connected
                                  ? 'bg-emerald-500/15 text-emerald-400'
                                  : 'bg-chrome-surface text-chrome-muted',
                              ].join(' ')}
                            >
                              {k.connected ? `Connected (${k.connectedPath})` : 'Not inserted'}
                            </span>
                          </div>
                          <div className="mt-0.5 font-mono text-[11px] text-chrome-muted">
                            Drive: {k.driveHint} • Added {new Date(k.createdAt).toLocaleDateString()}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleRevokeUsb(k.keyId)}
                          className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs text-red-400 hover:bg-red-500/15"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Revoke
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <form
                  onSubmit={(e) => void handleProvisionUsb(e)}
                  className="grid grid-cols-1 md:grid-cols-3 gap-2.5 rounded-xl border border-chrome-border bg-chrome-bg p-3.5"
                >
                  <select
                    value={newKeyDrive}
                    onChange={(e) => setNewKeyDrive(e.target.value)}
                    className="rounded-lg border border-chrome-border bg-chrome-surface px-3 py-2 text-xs text-chrome-text"
                  >
                    <option value="">
                      {drives.length === 0 ? 'No USB drives detected — use Browse' : 'Select drive...'}
                    </option>
                    {drives.map((d) => (
                      <option key={d.path} value={d.path}>
                        {d.path} — {d.label} ({d.driveType})
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={newKeyLabel}
                    onChange={(e) => setNewKeyLabel(e.target.value)}
                    placeholder="Key label (e.g. Backup USB)"
                    className="rounded-lg border border-chrome-border bg-chrome-surface px-3 py-2 text-xs text-chrome-text"
                  />
                  <button
                    type="submit"
                    className="flex items-center justify-center gap-1.5 rounded-lg bg-chrome-accent px-4 py-2 text-xs font-semibold text-white hover:opacity-90"
                  >
                    <HardDrive className="h-3.5 w-3.5" />
                    Activate USB Key
                  </button>
                </form>
              </section>

              {/* Change Passcode & Disable Vault */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <form
                  onSubmit={(e) => void handleChangePasscode(e)}
                  className="rounded-2xl border border-chrome-border bg-chrome-surface p-6 space-y-3"
                >
                  <h2 className="text-sm font-semibold text-chrome-text">Change Passcode</h2>
                  {vault.hasPasscode && (
                    <input
                      type="password"
                      value={currentPasscode}
                      onChange={(e) => setCurrentPasscode(e.target.value)}
                      placeholder="Current passcode"
                      className="w-full rounded-lg border border-chrome-border bg-chrome-bg px-3 py-2 text-xs text-chrome-text"
                    />
                  )}
                  <input
                    type="password"
                    value={newPasscode}
                    onChange={(e) => setNewPasscode(e.target.value)}
                    placeholder="New passcode (4+ chars)"
                    required
                    className="w-full rounded-lg border border-chrome-border bg-chrome-bg px-3 py-2 text-xs text-chrome-text"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-chrome-accent px-4 py-2 text-xs font-semibold text-white hover:opacity-90"
                  >
                    Update Passcode
                  </button>
                </form>

                <div className="rounded-2xl border border-red-500/25 bg-chrome-surface p-6 space-y-3">
                  <h2 className="text-sm font-semibold text-red-400">Disable Encryption Suite</h2>
                  <p className="text-xs text-chrome-muted">
                    Decrypts History and Bookmarks back to standard local storage and removes lock
                    protection on open.
                  </p>
                  {!showDisableConfirm ? (
                    <button
                      type="button"
                      onClick={() => setShowDisableConfirm(true)}
                      className="rounded-lg border border-red-500/35 bg-red-500/10 px-4 py-2 text-xs font-semibold text-red-400 hover:bg-red-500/20"
                    >
                      Disable Vault...
                    </button>
                  ) : (
                    <form onSubmit={(e) => void handleDisableVault(e)} className="space-y-2">
                      <input
                        type="password"
                        value={disableConfirm}
                        onChange={(e) => setDisableConfirm(e.target.value)}
                        placeholder="Confirm with passcode or recovery key"
                        className="w-full rounded-lg border border-chrome-border bg-chrome-bg px-3 py-2 text-xs text-chrome-text"
                      />
                      <div className="flex gap-2">
                        <button
                          type="submit"
                          className="rounded-lg bg-red-500 px-3 py-1.5 text-xs font-semibold text-white"
                        >
                          Confirm Disable
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowDisableConfirm(false)}
                          className="rounded-lg px-3 py-1.5 text-xs text-chrome-muted hover:bg-chrome-hover"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              </div>
            </>
          )}

          {activeTab === 'passwords' && <VaultPasswordsPanel />}

          {activeTab === 'files' && (
            <section className="rounded-2xl border border-chrome-border bg-chrome-surface p-6 space-y-5">
              <div>
                <h2 className="text-sm font-semibold text-chrome-text">
                  Authenticated File Locker (.scryvault)
                </h2>
                <p className="mt-1 text-xs text-chrome-muted">
                  Encrypt any local file with the triple-layer{' '}
                  <span className="font-mono">AES-256-GCM ∘ ARX-512 ∘ AES-256-GCM</span>{' '}
                  cascade using your SCRY Vault Master Key or a custom passphrase. Any
                  bit-level tampering is automatically detected on decrypt (legacy v1/.lgvault
                  files remain supported).
                </p>
              </div>

              <div className="rounded-xl border border-chrome-border bg-chrome-bg p-4 space-y-3">
                <label className="flex items-center gap-2 text-xs text-chrome-text cursor-pointer">
                  <input
                    type="checkbox"
                    checked={useCustomPassphrase}
                    onChange={(e) => setUseCustomPassphrase(e.target.checked)}
                    className="accent-indigo-500"
                  />
                  <span>Use a custom passphrase instead of my Vault Master Key (for sharing)</span>
                </label>
                {useCustomPassphrase && (
                  <input
                    type="password"
                    value={filePassphrase}
                    onChange={(e) => setFilePassphrase(e.target.value)}
                    placeholder="Enter encryption / decryption passphrase..."
                    className="w-full max-w-md rounded-lg border border-chrome-border bg-chrome-surface px-3 py-2 text-xs text-chrome-text focus:border-chrome-accent focus:outline-none"
                  />
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <button
                  type="button"
                  onClick={() => void handleEncryptFile()}
                  className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-chrome-border bg-chrome-bg p-8 hover:border-chrome-accent hover:bg-chrome-accent-soft transition-all"
                >
                  <FileLock2 className="h-8 w-8 text-chrome-accent" />
                  <span className="text-sm font-semibold text-chrome-text">Encrypt a File</span>
                  <span className="text-xs text-chrome-muted">
                    Select any file → save as .scryvault
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleDecryptFile()}
                  className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-chrome-border bg-chrome-bg p-8 hover:border-emerald-500/60 hover:bg-emerald-500/10 transition-all"
                >
                  <LockOpen className="h-8 w-8 text-emerald-400" />
                  <span className="text-sm font-semibold text-chrome-text">Decrypt a .scryvault</span>
                  <span className="text-xs text-chrome-muted">
                    Verify authenticity &amp; restore original file
                  </span>
                </button>
              </div>

              {lastFileStatus && (
                <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-300">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span className="truncate font-mono">{lastFileStatus}</span>
                </div>
              )}
            </section>
          )}

          {activeTab === 'notes' && (
            <section className="grid grid-cols-1 md:grid-cols-3 gap-4 min-h-[420px]">
              <div className="rounded-2xl border border-chrome-border bg-chrome-surface p-4 flex flex-col gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedNoteId(null);
                    setNoteTitle('');
                    setNoteBody('');
                  }}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-chrome-accent py-2 text-xs font-semibold text-white hover:opacity-90"
                >
                  <Plus className="h-3.5 w-3.5" />
                  New Encrypted Note
                </button>
                <div className="flex-1 space-y-1 overflow-y-auto">
                  {notes.length === 0 ? (
                    <p className="py-8 text-center text-xs text-chrome-muted">
                      No encrypted notes yet.
                    </p>
                  ) : (
                    notes.map((n) => (
                      <div
                        key={n.id}
                        onClick={() => {
                          setSelectedNoteId(n.id);
                          setNoteTitle(n.title);
                          setNoteBody(n.body);
                        }}
                        className={[
                          'group flex items-center justify-between rounded-lg px-3 py-2 text-xs cursor-pointer transition-colors',
                          selectedNoteId === n.id
                            ? 'bg-chrome-accent-soft text-chrome-accent'
                            : 'text-chrome-text hover:bg-chrome-hover',
                        ].join(' ')}
                      >
                        <span className="truncate font-medium">{n.title}</span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleDeleteNote(n.id);
                          }}
                          className="text-chrome-muted opacity-0 group-hover:opacity-100 hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <form
                onSubmit={(e) => void handleSaveNote(e)}
                className="md:col-span-2 rounded-2xl border border-chrome-border bg-chrome-surface p-5 flex flex-col gap-3"
              >
                <input
                  type="text"
                  value={noteTitle}
                  onChange={(e) => setNoteTitle(e.target.value)}
                  placeholder="Note title..."
                  className="rounded-lg border border-chrome-border bg-chrome-bg px-3 py-2 text-sm font-semibold text-chrome-text focus:border-chrome-accent focus:outline-none"
                />
                <textarea
                  value={noteBody}
                  onChange={(e) => setNoteBody(e.target.value)}
                  placeholder="Write sensitive notes, API keys, or secrets (encrypted with AES-256-GCM)..."
                  rows={12}
                  className="flex-1 resize-none rounded-lg border border-chrome-border bg-chrome-bg p-3 font-mono text-xs text-chrome-text focus:border-chrome-accent focus:outline-none"
                />
                <div className="flex justify-end">
                  <button
                    type="submit"
                    className="rounded-lg bg-chrome-accent px-4 py-2 text-xs font-semibold text-white hover:opacity-90"
                  >
                    Save Encrypted Note
                  </button>
                </div>
              </form>
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
