import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  Fingerprint,
  FolderOpen,
  HardDrive,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldCheck,
  Unlock,
  Usb,
} from 'lucide-react';
import type {
  FidoDeviceInfo,
  HardwareKeyKind,
  UsbDriveInfo,
  VaultUnlockMode,
} from '@shared/types';
import { useScryIcon } from '../hooks/useScryIcon';
import { useBrowserStore } from '../store/useBrowserStore';
import { DeadManLockBadge } from './DeadManSwitchControl';
import { ScorchedEarthControl } from './ScorchedEarthControl';
import { WindowControls } from './WindowControls';

const MODE_OPTIONS: {
  id: VaultUnlockMode;
  title: string;
  desc: string;
  badge?: string;
}[] = [
  {
    id: 'passcode',
    title: 'Passcode',
    desc: 'Unlock SCRY on open with a PIN or passphrase.',
  },
  {
    id: 'usb',
    title: 'Hardware Security Key / USB',
    desc: 'Unlock with your FIDO2 security key (Thetis, YubiKey) or USB drive.',
  },
  {
    id: 'passcode-or-usb',
    title: 'Passcode or Hardware Key',
    desc: 'Touch your FIDO2 key / plug in USB drive, or enter your passcode anytime.',
    badge: 'Flexible',
  },
  {
    id: 'passcode-and-usb',
    title: 'Passcode + Hardware Key (2FA)',
    desc: 'Requires BOTH your passcode and physical FIDO2 / USB hardware key.',
    badge: 'Max Security',
  },
];

function getPasscodeStrength(pw: string): { label: string; pct: number; color: string } {
  if (!pw) return { label: '', pct: 0, color: 'bg-chrome-border' };
  let score = 0;
  if (pw.length >= 6) score += 1;
  if (pw.length >= 10) score += 1;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score += 1;
  if (/\d/.test(pw)) score += 1;
  if (/[^A-Za-z0-9]/.test(pw)) score += 1;
  if (score <= 1) return { label: 'Basic', pct: 30, color: 'bg-amber-400' };
  if (score <= 3) return { label: 'Good', pct: 68, color: 'bg-sky-400' };
  return { label: 'Strong', pct: 100, color: 'bg-emerald-400' };
}

export const VaultGate: React.FC = () => {
  const scryIcon = useScryIcon();
  const vault = useBrowserStore((s) => s.vault);
  const windowMeta = useBrowserStore((s) => s.windowMeta);
  const pendingRecoveryKey = useBrowserStore((s) => s.pendingRecoveryKey);
  const setPendingRecoveryKey = useBrowserStore((s) => s.setPendingRecoveryKey);

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-chrome-bg text-chrome-text">
      <header className="app-drag flex h-10 w-full shrink-0 items-center justify-between border-b border-chrome-border bg-chrome-bg pl-3">
        <div className="flex items-center gap-2">
          {windowMeta.platform === 'darwin' && <div className="w-[68px]" />}
          <img
            src={scryIcon}
            alt="SCRY"
            className="h-4 w-4 rounded-[4px] object-contain"
          />
          <span className="text-xs font-semibold tracking-wide text-chrome-muted">
            SCRY • Encryption Suite
          </span>
        </div>
        <WindowControls />
      </header>

      <div className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-10">
        <div className="flex min-h-full w-full items-center justify-center">
          {pendingRecoveryKey ? (
            <RecoveryKeyStep
              recoveryKey={pendingRecoveryKey}
              onDone={() => setPendingRecoveryKey(null)}
            />
          ) : vault.configured && vault.locked ? (
            <LockScreenView />
          ) : (
            <SetupWizardView
              allowSkip
              onSetupComplete={(recoveryKey) => setPendingRecoveryKey(recoveryKey)}
            />
          )}
        </div>
      </div>
    </div>
  );
};

export const RecoveryKeyStep: React.FC<{ recoveryKey: string; onDone: () => void }> = ({
  recoveryKey,
  onDone,
}) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(recoveryKey);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="w-full max-w-[min(92vw,38rem)] rounded-2xl border border-chrome-border bg-chrome-surface p-6 sm:p-8 shadow-2xl space-y-6">
      <div className="flex flex-col items-center text-center">
        <div className="flex h-14 w-14 sm:h-16 sm:w-16 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
          <ShieldCheck className="h-7 w-7 sm:h-8 sm:w-8" />
        </div>
        <h1 className="mt-4 text-lg sm:text-xl font-semibold text-chrome-text">
          Encryption Suite Activated
        </h1>
        <p className="mt-1.5 text-xs sm:text-[13px] text-chrome-muted max-w-md">
          Save this one-time Recovery Key somewhere offline. If you ever forget your passcode or lose
          your hardware security key, this is the only way to recover your encrypted vault.
        </p>
      </div>

      <div className="rounded-xl border border-chrome-accent/40 bg-chrome-bg p-4 sm:p-5 text-center space-y-3">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-chrome-muted">
          24-Character Master Recovery Key
        </div>
        <div className="select-text break-all font-mono text-sm sm:text-base lg:text-lg font-bold tracking-wider text-chrome-text">
          {recoveryKey}
        </div>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-chrome-border bg-chrome-surface px-3 py-1.5 text-xs font-medium text-chrome-text hover:bg-chrome-hover transition-colors"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-400" />
              <span>Copied to Clipboard</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" />
              <span>Copy Recovery Key</span>
            </>
          )}
        </button>
      </div>

      <button
        type="button"
        onClick={onDone}
        className="w-full rounded-xl bg-chrome-accent py-2.5 text-xs font-semibold text-white hover:opacity-90 transition-opacity"
      >
        I&apos;ve Saved My Recovery Key — Open SCRY
      </button>
    </div>
  );
};

export const SetupWizardView: React.FC<{
  allowSkip?: boolean;
  onSetupComplete: (recoveryKey: string) => void;
}> = ({ allowSkip = false, onSetupComplete }) => {
  const scryIcon = useScryIcon();
  const vault = useBrowserStore((s) => s.vault);

  const [unlockMode, setUnlockMode] = useState<VaultUnlockMode>('passcode-or-usb');
  const [keyKind, setKeyKind] = useState<HardwareKeyKind>('fido2');
  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [showPasscode, setShowPasscode] = useState(false);

  const [fidoDevices, setFidoDevices] = useState<FidoDeviceInfo[]>(vault.connectedFidoDevices);
  const [selectedFidoIdx, setSelectedFidoIdx] = useState(0);
  const [fidoLabel, setFidoLabel] = useState('');

  const [drives, setDrives] = useState<UsbDriveInfo[]>([]);
  const [scanning, setScanning] = useState(false);
  const [selectedDrivePath, setSelectedDrivePath] = useState('');
  const [usbLabel, setUsbLabel] = useState('Primary USB Key');
  const [autoLockMinutes, setAutoLockMinutes] = useState(15);
  const [lockOnUsbRemove, setLockOnUsbRemove] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const needsPasscode =
    unlockMode === 'passcode' ||
    unlockMode === 'passcode-or-usb' ||
    unlockMode === 'passcode-and-usb';
  const needsHardware =
    unlockMode === 'usb' ||
    unlockMode === 'passcode-or-usb' ||
    unlockMode === 'passcode-and-usb';

  const scanHardware = useCallback(async () => {
    setScanning(true);
    try {
      const [fidoList, driveList] = await Promise.all([
        window.browserAPI.vault.listFidoDevices(),
        window.browserAPI.vault.listDrives(),
      ]);
      setFidoDevices(fidoList);
      setDrives(driveList);
      if (fidoList.length > 0) {
        setFidoLabel((prev) => prev || fidoList[0].name);
      }
      setSelectedDrivePath((prev) => prev || driveList[0]?.path || '');
    } finally {
      setScanning(false);
    }
  }, []);

  useEffect(() => {
    if (!needsHardware) return;
    void scanHardware();
    const timer = window.setInterval(() => void scanHardware(), 2500);
    return () => window.clearInterval(timer);
  }, [needsHardware, scanHardware]);

  const handleBrowseDrive = async () => {
    const res = await window.browserAPI.vault.pickKeyDirectory();
    if (res.ok && res.data) {
      const picked = res.data;
      setDrives((prev) => (prev.some((d) => d.path === picked.path) ? prev : [picked, ...prev]));
      setSelectedDrivePath(picked.path);
    }
  };

  const handleActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (needsPasscode) {
      if (passcode.length < 4) {
        setError('Passcode must be at least 4 characters long.');
        return;
      }
      if (passcode !== confirmPasscode) {
        setError('Passcodes do not match.');
        return;
      }
    }

    if (needsHardware && keyKind === 'usb-drive' && !selectedDrivePath) {
      setError('Insert a USB drive or browse to a drive/folder to activate your USB keyfile.');
      return;
    }

    const chosenFido = fidoDevices[selectedFidoIdx] ?? fidoDevices[0];

    setSubmitting(true);
    try {
      const res = await window.browserAPI.vault.setup({
        unlockMode,
        keyKind: needsHardware ? keyKind : undefined,
        passcode: needsPasscode ? passcode : undefined,
        usbDrivePath: needsHardware && keyKind === 'usb-drive' ? selectedDrivePath : undefined,
        usbLabel: needsHardware && keyKind === 'usb-drive' ? usbLabel : undefined,
        fidoLabel:
          needsHardware && keyKind === 'fido2'
            ? fidoLabel.trim() || chosenFido?.name || 'FIDO2 Security Key'
            : undefined,
        fidoDevice:
          needsHardware && keyKind === 'fido2' && chosenFido
            ? {
                name: chosenFido.name,
                vendorId: chosenFido.vendorId,
                productId: chosenFido.productId,
              }
            : undefined,
        autoLockMinutes,
        lockOnUsbRemove: needsHardware ? lockOnUsbRemove : false,
      });
      if (!res.ok || !res.data) {
        setError(res.error ?? 'Failed to set up encryption suite.');
        return;
      }
      onSetupComplete(res.data.recoveryKey);
    } finally {
      setSubmitting(false);
    }
  };

  const strength = getPasscodeStrength(passcode);

  return (
    <form
      onSubmit={(e) => void handleActivate(e)}
      className="w-full max-w-[min(94vw,60rem)] rounded-2xl border border-chrome-border bg-chrome-surface p-5 sm:p-7 lg:p-8 shadow-2xl space-y-6"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-chrome-border pb-5">
        <div className="flex items-center gap-4">
          <img
            src={scryIcon}
            alt="SCRY"
            className="h-12 w-12 sm:h-14 sm:w-14 rounded-xl object-contain shrink-0 shadow"
          />
          <div>
            <h1 className="text-base sm:text-lg lg:text-xl font-semibold text-chrome-text">
              Set Up SCRY Encryption Suite
            </h1>
            <p className="mt-0.5 text-xs sm:text-[13px] text-chrome-muted">
              Encrypt History, Bookmarks, Quick Links, and Vault Notes with a triple-layer{' '}
              <span className="font-mono text-chrome-text">
                AES-256-GCM ∘ ARX-512 ∘ AES-256-GCM
              </span>{' '}
              cascade using a Passcode, FIDO2 Security Key, or USB Drive.
            </p>
          </div>
        </div>
        <span className="hidden md:inline-flex items-center gap-1.5 rounded-full border border-chrome-border bg-chrome-bg px-3 py-1 font-mono text-[11px] text-chrome-accent">
          <ShieldCheck className="h-3.5 w-3.5" /> ARX-512 Cascade • scrypt
        </span>
      </div>

      {/* Responsive 2-column grid on desktop (stacks cleanly on narrow windows) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start">
        {/* Left Column: Unlock Mode Selection + Auto-Lock Policy */}
        <div className="lg:col-span-5 space-y-4">
          <div className="space-y-2">
            <label className="text-[11px] font-semibold uppercase tracking-wider text-chrome-muted">
              1. Choose Unlock Method
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2">
              {MODE_OPTIONS.map((opt) => {
                const active = unlockMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setUnlockMode(opt.id);
                      setError(null);
                    }}
                    className={[
                      'flex flex-col items-start rounded-xl border p-3.5 text-left transition-all',
                      active
                        ? 'border-chrome-accent bg-chrome-accent-soft'
                        : 'border-chrome-border bg-chrome-bg hover:bg-chrome-hover',
                    ].join(' ')}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-xs font-semibold text-chrome-text">
                        {opt.id === 'usb' ? (
                          <Fingerprint className="h-3.5 w-3.5 text-chrome-accent" />
                        ) : (
                          <KeyRound className="h-3.5 w-3.5 text-chrome-accent" />
                        )}
                        {opt.title}
                      </span>
                      {opt.badge && (
                        <span className="rounded-full bg-chrome-surface px-2 py-0.5 text-[10px] font-medium text-chrome-accent border border-chrome-border">
                          {opt.badge}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-chrome-muted">{opt.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl border border-chrome-border bg-chrome-bg px-3.5 py-2.5 text-xs">
            <span className="text-chrome-muted">Auto-lock on inactivity</span>
            <select
              value={autoLockMinutes}
              onChange={(e) => setAutoLockMinutes(Number(e.target.value))}
              className="rounded-lg border border-chrome-border bg-chrome-surface px-2.5 py-1 text-xs text-chrome-text focus:border-chrome-accent focus:outline-none"
            >
              <option value={0}>Never</option>
              <option value={1}>1 minute</option>
              <option value={5}>5 minutes</option>
              <option value={15}>15 minutes</option>
              <option value={30}>30 minutes</option>
              <option value={60}>1 hour</option>
            </select>
          </div>
        </div>

        {/* Right Column: Active Credentials & Hardware Configurator */}
        <div className="lg:col-span-7 space-y-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-chrome-muted">
            2. Configure Credentials
          </div>

          {/* Passcode Inputs */}
          {needsPasscode && (
            <div className="rounded-xl border border-chrome-border bg-chrome-bg p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-chrome-text">Passcode / PIN</span>
                {passcode && (
                  <span className="text-[11px] text-chrome-muted">Strength: {strength.label}</span>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="relative flex items-center">
                  <input
                    type={showPasscode ? 'text' : 'password'}
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    placeholder="Enter passcode (4+ chars)"
                    autoComplete="new-password"
                    className="w-full rounded-lg border border-chrome-border bg-chrome-surface px-3 py-2 pr-9 text-xs text-chrome-text focus:border-chrome-accent focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPasscode((v) => !v)}
                    aria-label={showPasscode ? 'Hide passcode' : 'Show passcode'}
                    className="absolute right-2.5 text-chrome-muted hover:text-chrome-text"
                  >
                    {showPasscode ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>
                <input
                  type={showPasscode ? 'text' : 'password'}
                  value={confirmPasscode}
                  onChange={(e) => setConfirmPasscode(e.target.value)}
                  placeholder="Confirm passcode"
                  autoComplete="new-password"
                  className="w-full rounded-lg border border-chrome-border bg-chrome-surface px-3 py-2 text-xs text-chrome-text focus:border-chrome-accent focus:outline-none"
                />
              </div>
              {passcode && (
                <div className="h-1 w-full overflow-hidden rounded-full bg-chrome-surface">
                  <div
                    className={`h-full transition-all duration-200 ${strength.color}`}
                    style={{ width: `${strength.pct}%` }}
                  />
                </div>
              )}
            </div>
          )}

          {/* Hardware Key Section (FIDO2 Security Key OR USB Flash Drive) */}
          {needsHardware && (
            <div className="rounded-xl border border-chrome-border bg-chrome-bg p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex rounded-lg border border-chrome-border bg-chrome-surface p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setKeyKind('fido2')}
                    className={[
                      'flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition-colors',
                      keyKind === 'fido2'
                        ? 'bg-chrome-accent text-white'
                        : 'text-chrome-muted hover:text-chrome-text',
                    ].join(' ')}
                  >
                    <Fingerprint className="h-3.5 w-3.5" />
                    <span>FIDO2 Key (Thetis / YubiKey)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setKeyKind('usb-drive')}
                    className={[
                      'flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition-colors',
                      keyKind === 'usb-drive'
                        ? 'bg-chrome-accent text-white'
                        : 'text-chrome-muted hover:text-chrome-text',
                    ].join(' ')}
                  >
                    <Usb className="h-3.5 w-3.5" />
                    <span>USB Flash Drive</span>
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void scanHardware()}
                    className="flex items-center gap-1 rounded-md border border-chrome-border bg-chrome-surface px-2 py-1 text-[11px] text-chrome-muted hover:text-chrome-text"
                  >
                    <RefreshCw className={`h-3 w-3 ${scanning ? 'animate-spin' : ''}`} />
                    Scan
                  </button>
                  {keyKind === 'usb-drive' && (
                    <button
                      type="button"
                      onClick={() => void handleBrowseDrive()}
                      className="flex items-center gap-1 rounded-md border border-chrome-border bg-chrome-surface px-2 py-1 text-[11px] text-chrome-text hover:bg-chrome-hover"
                    >
                      <FolderOpen className="h-3 w-3" />
                      Browse Drive
                    </button>
                  )}
                </div>
              </div>

              {keyKind === 'fido2' ? (
                <div className="space-y-2.5">
                  {fidoDevices.length > 0 ? (
                    <div className="space-y-1.5 max-h-36 overflow-y-auto">
                      {fidoDevices.map((dev, idx) => (
                        <button
                          key={dev.instanceId}
                          type="button"
                          onClick={() => {
                            setSelectedFidoIdx(idx);
                            setFidoLabel(dev.name);
                          }}
                          className={[
                            'flex w-full items-center justify-between rounded-lg border px-3 py-2.5 text-left text-xs transition-colors',
                            selectedFidoIdx === idx
                              ? 'border-emerald-500/50 bg-emerald-500/10 text-chrome-text'
                              : 'border-chrome-border bg-chrome-surface text-chrome-text hover:bg-chrome-hover',
                          ].join(' ')}
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                            <span className="min-w-0">
                              <span className="block font-semibold truncate">{dev.name}</span>
                              <span className="block font-mono text-[10px] text-chrome-muted">
                                VID_{dev.vendorId}:PID_{dev.productId} • FIDO2 / CTAP2 WebAuthn
                              </span>
                            </span>
                          </span>
                          <span className="shrink-0 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-400">
                            Connected
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="rounded-lg border border-dashed border-chrome-border bg-chrome-surface/50 px-4 py-3 text-center text-xs text-chrome-muted">
                      Plug in your FIDO2 hardware key (Thetis, YubiKey, Titan, Feitian) — or click{' '}
                      <strong>Activate</strong> to trigger the Windows Security Key prompt directly.
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-3">
                    <input
                      type="text"
                      value={fidoLabel}
                      onChange={(e) => setFidoLabel(e.target.value)}
                      placeholder="Security key nickname (e.g. My Thetis FIDO2)"
                      className="flex-1 min-w-[180px] rounded-lg border border-chrome-border bg-chrome-surface px-3 py-1.5 text-xs text-chrome-text focus:border-chrome-accent focus:outline-none"
                    />
                    <label className="flex items-center gap-2 text-xs text-chrome-muted cursor-pointer">
                      <input
                        type="checkbox"
                        checked={lockOnUsbRemove}
                        onChange={(e) => setLockOnUsbRemove(e.target.checked)}
                        className="accent-indigo-500"
                      />
                      <span>Auto-lock if key is unplugged</span>
                    </label>
                  </div>
                  <p className="text-[11px] text-chrome-muted">
                    When you click Activate, Windows will prompt you to physically touch your FIDO2 key.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {drives.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-chrome-border bg-chrome-surface/50 px-4 py-3 text-center text-xs text-chrome-muted">
                      No removable USB flash drives detected. Insert a USB flash drive or click{' '}
                      <strong>Browse Drive</strong>.
                    </div>
                  ) : (
                    <div className="space-y-1.5 max-h-36 overflow-y-auto">
                      {drives.map((drive) => {
                        const selected = selectedDrivePath === drive.path;
                        return (
                          <button
                            key={drive.path}
                            type="button"
                            onClick={() => setSelectedDrivePath(drive.path)}
                            className={[
                              'flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-xs transition-colors',
                              selected
                                ? 'border-chrome-accent bg-chrome-accent-soft text-chrome-text'
                                : 'border-chrome-border bg-chrome-surface text-chrome-text hover:bg-chrome-hover',
                            ].join(' ')}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <HardDrive className="h-3.5 w-3.5 shrink-0 text-chrome-accent" />
                              <span className="font-mono font-semibold">{drive.path}</span>
                              <span className="truncate text-chrome-muted">{drive.label}</span>
                            </span>
                            <span className="shrink-0 rounded bg-chrome-bg px-1.5 py-0.5 text-[10px] text-chrome-muted border border-chrome-border">
                              {drive.driveType}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-3">
                    <input
                      type="text"
                      value={usbLabel}
                      onChange={(e) => setUsbLabel(e.target.value)}
                      placeholder="Key name (e.g. Primary USB Key)"
                      className="flex-1 min-w-[180px] rounded-lg border border-chrome-border bg-chrome-surface px-3 py-1.5 text-xs text-chrome-text focus:border-chrome-accent focus:outline-none"
                    />
                    <label className="flex items-center gap-2 text-xs text-chrome-muted cursor-pointer">
                      <input
                        type="checkbox"
                        checked={lockOnUsbRemove}
                        onChange={(e) => setLockOnUsbRemove(e.target.checked)}
                        className="accent-indigo-500"
                      />
                      <span>Auto-lock if USB is unplugged</span>
                    </label>
                  </div>
                </div>
              )}
            </div>
          )}

          {error && (
            <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-400">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex flex-col gap-2.5 pt-1">
            <button
              type="submit"
              disabled={submitting}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-chrome-accent py-2.5 text-xs sm:text-[13px] font-semibold text-white hover:opacity-90 disabled:opacity-50 transition-opacity"
            >
              {needsHardware && keyKind === 'fido2' ? (
                <Fingerprint className="h-4 w-4" />
              ) : (
                <Lock className="h-3.5 w-3.5" />
              )}
              <span>
                {submitting
                  ? needsHardware && keyKind === 'fido2'
                    ? 'Touch your FIDO2 Security Key when prompted...'
                    : 'Encrypting Vault...'
                  : needsHardware && keyKind === 'fido2'
                    ? 'Activate Encryption Suite with FIDO2 Key'
                    : 'Activate Encryption Suite'}
              </span>
            </button>

            {allowSkip && (
              <button
                type="button"
                onClick={() => void window.browserAPI.vault.dismissSetup()}
                className="w-full rounded-lg py-1.5 text-center text-[11px] text-chrome-muted hover:text-chrome-text transition-colors"
              >
                Skip for now — configure later in Encryption Vault
              </button>
            )}
          </div>
        </div>
      </div>
    </form>
  );
};

const LockScreenView: React.FC = () => {
  const scryIcon = useScryIcon();
  const vault = useBrowserStore((s) => s.vault);
  const [passcode, setPasscode] = useState('');
  const [showPasscode, setShowPasscode] = useState(false);
  const [useRecovery, setUseRecovery] = useState(false);
  const [recoveryInput, setRecoveryInput] = useState('');
  const [customUsbPath, setCustomUsbPath] = useState<string | undefined>(undefined);
  const [submitting, setSubmitting] = useState(false);
  const [waitingFido, setWaitingFido] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mode = vault.unlockMode;
  const usesHardware = mode === 'usb' || mode === 'passcode-or-usb' || mode === 'passcode-and-usb';
  const usesPasscode =
    mode === 'passcode' || mode === 'passcode-or-usb' || mode === 'passcode-and-usb';
  const hasFidoKeys = vault.fidoKeys.length > 0;
  const hasUsbDriveKeys = vault.usbKeys.length > 0;

  const handleUnlock = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setError(null);
    setSubmitting(true);
    const willPromptFido = !useRecovery && mode === 'passcode-and-usb' && hasFidoKeys;
    if (willPromptFido) setWaitingFido(true);
    try {
      const res = useRecovery
        ? await window.browserAPI.vault.unlock({ recoveryKey: recoveryInput })
        : mode === 'passcode-and-usb'
          ? await window.browserAPI.vault.unlock({
              passcode,
              useFido2: hasFidoKeys && !customUsbPath && !vault.connectedValidUsbKey,
              usbPath: customUsbPath ?? vault.connectedValidUsbKey?.path,
            })
          : await window.browserAPI.vault.unlock({
              passcode: usesPasscode ? passcode : undefined,
            });
      if (!res.ok) {
        setError(res.error ?? 'Unlock failed.');
      } else {
        setPasscode('');
        setRecoveryInput('');
      }
    } finally {
      setSubmitting(false);
      setWaitingFido(false);
    }
  };

  const handleUnlockWithFido = async () => {
    setError(null);
    setSubmitting(true);
    setWaitingFido(true);
    try {
      const res = await window.browserAPI.vault.unlock({ useFido2: true });
      if (!res.ok) {
        setError(res.error ?? 'FIDO2 security key unlock failed.');
      }
    } finally {
      setSubmitting(false);
      setWaitingFido(false);
    }
  };

  const handleUnlockWithUsbDrive = async () => {
    setError(null);
    setSubmitting(true);
    try {
      const res = await window.browserAPI.vault.unlock({
        usbPath: customUsbPath ?? vault.connectedValidUsbKey?.path,
      });
      if (!res.ok) {
        setError(res.error ?? 'USB key unlock failed.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleBrowseKey = async () => {
    const res = await window.browserAPI.vault.pickKeyDirectory();
    if (!res.ok || !res.data) return;
    if (!res.data.isRegisteredKey) {
      setError('No registered .scry.key file found in that folder.');
      return;
    }
    setCustomUsbPath(res.data.path);
    setError(null);
    if (mode === 'usb' || mode === 'passcode-or-usb') {
      const unlockRes = await window.browserAPI.vault.unlock({ usbPath: res.data.path });
      if (!unlockRes.ok) {
        setError(unlockRes.error ?? 'Failed to unlock with selected key.');
      }
    }
  };

  const connectedFidoLabel =
    vault.fidoKeys.find((k) => k.connected)?.label ||
    vault.connectedFidoDevices[0]?.name ||
    vault.fidoKeys[0]?.label ||
    'FIDO2 Security Key';

  return (
    <div className="w-full max-w-[min(92vw,34rem)] rounded-2xl border border-chrome-border bg-chrome-surface p-6 sm:p-8 lg:p-9 shadow-2xl space-y-6">
      <div className="flex flex-col items-center text-center">
        <div className="relative">
          <img
            src={scryIcon}
            alt="SCRY"
            className="h-16 w-16 sm:h-20 sm:w-20 rounded-2xl object-contain shadow-lg"
          />
          <div className="absolute -bottom-1.5 -right-1.5 flex h-7 w-7 sm:h-8 sm:w-8 items-center justify-center rounded-full border border-chrome-border bg-chrome-bg text-chrome-accent shadow">
            <Lock className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
          </div>
        </div>
        <h1 className="mt-4 text-lg sm:text-xl font-semibold text-chrome-text">
          SCRY is Locked
        </h1>
        <p className="mt-1 text-xs sm:text-[13px] text-chrome-muted">
          Vault encrypted with <span className="font-mono text-chrome-text">{vault.cipher}</span>
        </p>
      </div>

      <DeadManLockBadge />

      {!useRecovery ? (
        <form onSubmit={(e) => void handleUnlock(e)} className="space-y-4">
          {/* FIDO2 Hardware Security Key Sensor & Touch Unlock */}
          {usesHardware && hasFidoKeys && (
            <div
              className={[
                'rounded-xl border p-3.5 text-xs space-y-2.5',
                vault.hasConnectedRegisteredFidoKey
                  ? 'border-emerald-500/40 bg-emerald-500/10'
                  : 'border-chrome-border bg-chrome-bg',
              ].join(' ')}
            >
              <div className="flex items-center gap-2.5">
                {vault.hasConnectedRegisteredFidoKey ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                ) : (
                  <Fingerprint className="h-4 w-4 shrink-0 text-chrome-accent animate-pulse" />
                )}
                <div className="min-w-0">
                  <div className="font-semibold text-chrome-text truncate">
                    {vault.hasConnectedRegisteredFidoKey
                      ? `${connectedFidoLabel} Ready`
                      : 'Insert Your FIDO2 Security Key'}
                  </div>
                  <div className="text-[11px] text-chrome-muted">
                    {mode === 'passcode-and-usb'
                      ? 'Enter passcode below, then touch your FIDO2 key to verify 2FA'
                      : 'Click below and touch your security key button'}
                  </div>
                </div>
              </div>

              {(mode === 'usb' || mode === 'passcode-or-usb') && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleUnlockWithFido()}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-500 py-2 text-xs font-semibold text-white hover:bg-emerald-600 disabled:opacity-50 transition-colors"
                >
                  <Fingerprint className="h-4 w-4" />
                  <span>
                    {waitingFido
                      ? 'Touch your FIDO2 Security Key now...'
                      : 'Touch FIDO2 Security Key to Unlock'}
                  </span>
                </button>
              )}
            </div>
          )}

          {/* USB Flash Drive Keyfile Sensor */}
          {usesHardware && hasUsbDriveKeys && (
            <div
              className={[
                'rounded-xl border p-3.5 text-xs space-y-2.5',
                vault.connectedValidUsbKey || customUsbPath
                  ? 'border-emerald-500/35 bg-emerald-500/10'
                  : 'border-chrome-border bg-chrome-bg',
              ].join(' ')}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  {vault.connectedValidUsbKey || customUsbPath ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                  ) : (
                    <Usb className="h-4 w-4 shrink-0 text-chrome-accent animate-pulse" />
                  )}
                  <div className="min-w-0">
                    <div className="font-semibold text-chrome-text truncate">
                      {vault.connectedValidUsbKey
                        ? `USB Drive Key Detected: ${vault.connectedValidUsbKey.label}`
                        : customUsbPath
                          ? `Key Selected: ${customUsbPath}`
                          : 'Waiting for USB Drive Key...'}
                    </div>
                    <div className="text-[11px] text-chrome-muted truncate">
                      {vault.connectedValidUsbKey
                        ? `Mounted at ${vault.connectedValidUsbKey.path}`
                        : 'Insert your registered USB drive'}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleBrowseKey()}
                  className="shrink-0 rounded-md border border-chrome-border bg-chrome-surface px-2 py-1 text-[11px] text-chrome-muted hover:text-chrome-text"
                >
                  Browse
                </button>
              </div>

              {(mode === 'usb' || mode === 'passcode-or-usb') &&
                (vault.connectedValidUsbKey || customUsbPath) && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleUnlockWithUsbDrive()}
                    className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-500 py-2 text-xs font-semibold text-white hover:bg-emerald-600 transition-colors"
                  >
                    <Unlock className="h-3.5 w-3.5" />
                    <span>Unlock with USB Drive Key</span>
                  </button>
                )}
            </div>
          )}

          {/* Passcode Input */}
          {usesPasscode && (
            <div className="space-y-2.5">
              <div className="relative flex items-center">
                <KeyRound className="pointer-events-none absolute left-3 h-4 w-4 text-chrome-muted" />
                <input
                  type={showPasscode ? 'text' : 'password'}
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder={
                    mode === 'passcode-and-usb'
                      ? 'Enter 2FA passcode...'
                      : 'Enter your passcode...'
                  }
                  autoFocus
                  autoComplete="current-password"
                  className="w-full rounded-xl border border-chrome-border bg-chrome-bg py-2.5 pl-9 pr-10 text-sm text-chrome-text placeholder:text-chrome-muted/70 focus:border-chrome-accent focus:ring-2 focus:ring-chrome-accent/25 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPasscode((v) => !v)}
                  aria-label={showPasscode ? 'Hide passcode' : 'Show passcode'}
                  className="absolute right-3 text-chrome-muted hover:text-chrome-text"
                >
                  {showPasscode ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>

              <button
                type="submit"
                disabled={submitting || !passcode}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-chrome-accent py-2.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-45 transition-opacity"
              >
                {waitingFido ? (
                  <Fingerprint className="h-4 w-4" />
                ) : (
                  <Unlock className="h-3.5 w-3.5" />
                )}
                <span>
                  {waitingFido
                    ? 'Touch your FIDO2 Security Key now...'
                    : submitting
                      ? 'Decrypting...'
                      : mode === 'passcode-and-usb'
                        ? hasFidoKeys
                          ? 'Unlock with Passcode + FIDO2 Touch (2FA)'
                          : 'Unlock with Passcode + USB (2FA)'
                        : 'Unlock SCRY'}
                </span>
              </button>
            </div>
          )}
        </form>
      ) : (
        <form onSubmit={(e) => void handleUnlock(e)} className="space-y-3">
          <label className="text-xs font-medium text-chrome-text">
            Enter 24-Character Recovery Key
          </label>
          <input
            type="text"
            value={recoveryInput}
            onChange={(e) => setRecoveryInput(e.target.value)}
            placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
            autoFocus
            className="w-full rounded-xl border border-chrome-border bg-chrome-bg px-3.5 py-2.5 font-mono text-xs uppercase tracking-wider text-chrome-text focus:border-chrome-accent focus:outline-none"
          />
          <button
            type="submit"
            disabled={submitting || !recoveryInput.trim()}
            className="w-full rounded-xl bg-chrome-accent py-2.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-45"
          >
            {submitting ? 'Recovering Vault...' : 'Unlock with Recovery Key'}
          </button>
        </form>
      )}

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-400">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="border-t border-chrome-border pt-3 space-y-3 text-center">
        <button
          type="button"
          onClick={() => {
            setUseRecovery((v) => !v);
            setError(null);
          }}
          className="text-[11px] text-chrome-muted hover:text-chrome-accent transition-colors"
        >
          {useRecovery ? 'Back to normal unlock' : 'Lost your passcode or security key? Use Recovery Key'}
        </button>

        {/* Panic / No-Key Full Reset directly accessible on the Lock Screen */}
        <ScorchedEarthControl variant="compact" onError={(msg) => setError(msg)} />
      </div>
    </div>
  );
};
