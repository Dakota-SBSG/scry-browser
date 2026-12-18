import { app, dialog, safeStorage, type BrowserWindow } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { VAULT_FILE_EXTENSION } from '@shared/constants';
import type {
  ActionResult,
  FidoDeviceInfo,
  RegisteredFidoKey,
  RegisteredUsbKey,
  UsbDriveInfo,
  VaultFileCryptoResult,
  VaultCredential,
  VaultNote,
  VaultSetupInput,
  VaultSetupResult,
  VaultStatus,
  VaultUnlockInput,
  VaultUnlockMode,
} from '@shared/types';
import { ProtectedKeySlot } from './arxChaoticStream';
import {
  CASCADE_SUITE_ID,
  decryptFilePayload,
  decryptJsonBlob,
  encryptFilePayload,
  encryptJsonBlob,
  generateMasterKey,
  generateRandomBytes,
  generateRecoveryKey,
  unwrapMasterKeyWith2fa,
  unwrapMasterKeyWithPasscode,
  unwrapMasterKeyWithRecovery,
  unwrapMasterKeyWithUsb,
  wrapMasterKeyWith2fa,
  wrapMasterKeyWithPasscode,
  wrapMasterKeyWithRecovery,
  wrapMasterKeyWithUsb,
  zeroBuffer,
  type WrappedKeyBlob,
} from './cryptoEngine';
import { Fido2Manager } from './fido2Manager';
import {
  readKeyfileAtPath,
  UsbKeyManager,
  writeKeyfileToPath,
  type ConnectedUsbKeyMatch,
} from './usbKeyManager';

interface StoredUsbSlot {
  keyId: string;
  label: string;
  driveHint: string;
  createdAt: number;
  lastUsedAt: number | null;
  wrappedKey: WrappedKeyBlob;
  wrapped2faKey: WrappedKeyBlob | null;
}

interface StoredFidoSlot {
  keyId: string;
  credentialId: string; // base64url
  publicKeySpkiBase64: string;
  label: string;
  deviceName: string;
  vendorId: string;
  productId: string;
  prfSaltBase64: string;
  hmacSecretBacked: boolean;
  wrappedKey: WrappedKeyBlob;
  dpapiSecretEncryptedBase64: string | null;
  wrapped2faKey: WrappedKeyBlob | null;
  signCount: number;
  createdAt: number;
  lastUsedAt: number | null;
}

interface VaultHeaderFile {
  version: 1;
  configured: boolean;
  setupDismissed: boolean;
  unlockMode: VaultUnlockMode;
  autoLockMinutes: number;
  lockOnUsbRemove: boolean;
  passcodeSlot: WrappedKeyBlob | null;
  recoverySlot: WrappedKeyBlob | null;
  usbSlots: StoredUsbSlot[];
  fidoSlots: StoredFidoSlot[];
}

type StatusListener = (status: VaultStatus) => void;
type LockLifecycleListener = (locked: boolean) => void;

const HEADER_FILENAME = 'scry-vault.json';
const NOTES_STORAGE_NAME = 'notes';
const PASSWORDS_STORAGE_NAME = 'passwords';

function createDefaultHeader(): VaultHeaderFile {
  return {
    version: 1,
    configured: false,
    setupDismissed: false,
    unlockMode: 'passcode',
    autoLockMinutes: 15,
    lockOnUsbRemove: false,
    passcodeSlot: null,
    recoverySlot: null,
    usbSlots: [],
    fidoSlots: [],
  };
}

function sealSecretWithOs(secret: Buffer): string {
  const b64 = secret.toString('base64');
  if (safeStorage.isEncryptionAvailable()) {
    return `dpapi:${safeStorage.encryptString(b64).toString('base64')}`;
  }
  return `raw:${b64}`;
}

function unsealSecretWithOs(encoded: string): Buffer {
  if (encoded.startsWith('dpapi:')) {
    const encrypted = Buffer.from(encoded.slice(6), 'base64');
    const decryptedB64 = safeStorage.decryptString(encrypted);
    return Buffer.from(decryptedB64, 'base64');
  }
  if (encoded.startsWith('raw:')) {
    return Buffer.from(encoded.slice(4), 'base64');
  }
  throw new Error('Malformed OS-sealed FIDO2 key blob.');
}

export class VaultManager {
  private readonly usbManager = new UsbKeyManager();
  private readonly fidoManager = new Fido2Manager();
  private readonly vaultDir: string;
  private readonly headerPath: string;

  private header: VaultHeaderFile;
  private readonly keySlot = new ProtectedKeySlot();
  private notesCache: VaultNote[] = [];
  private passwordsCache: VaultCredential[] = [];
  private failedAttempts = 0;
  private attemptWipeHook:
    | (() => { enabled: boolean; maxAttempts: number; onTriggerWipe: () => void })
    | null = null;
  private lockedUntil: number | null = null;
  private lastActivityAt = Date.now();
  private connectedUsbKeys = new Map<string, string>(); // keyId -> drive path
  private connectedValidKey: { keyId: string; label: string; path: string } | null = null;
  private connectedFidoDevices: FidoDeviceInfo[] = [];
  private suppressAutoUnlockUntilUnplug = false;

  private pollTimer: NodeJS.Timeout | null = null;
  private idleTimer: NodeJS.Timeout | null = null;
  private pollingInFlight = false;

  private statusListeners = new Set<StatusListener>();
  private lockListeners = new Set<LockLifecycleListener>();
  private onBeforeEnableVault: (() => void) | null = null;
  private onBeforeDisableVault: (() => void) | null = null;

  constructor(customVaultDir?: string) {
    this.vaultDir = customVaultDir ?? app.getPath('userData');
    this.headerPath = path.join(this.vaultDir, HEADER_FILENAME);
    this.header = this.loadHeader();
    this.startBackgroundMonitors();
    // Kick off immediate FIDO2 HID scan so connected keys like Thetis FIDO2 appear right away
    void this.refreshHardwareStatus(false);
  }

  setStorageMigrationHooks(hooks: {
    onEnableVault: () => void;
    onDisableVault: () => void;
  }): void {
    this.onBeforeEnableVault = hooks.onEnableVault;
    this.onBeforeDisableVault = hooks.onDisableVault;
  }

  isConfigured(): boolean {
    return this.header.configured;
  }

  isLocked(): boolean {
    return this.header.configured && !this.keySlot.isSet();
  }

  isUnlockedEncrypted(): boolean {
    return this.header.configured && this.keySlot.isSet();
  }

  getStatus(): VaultStatus {
    const usbKeys: RegisteredUsbKey[] = this.header.usbSlots.map((slot) => ({
      keyId: slot.keyId,
      label: slot.label,
      driveHint: slot.driveHint,
      createdAt: slot.createdAt,
      lastUsedAt: slot.lastUsedAt,
      connected: this.connectedUsbKeys.has(slot.keyId),
      connectedPath: this.connectedUsbKeys.get(slot.keyId) ?? null,
    }));

    const fidoKeys: RegisteredFidoKey[] = this.header.fidoSlots.map((slot) => ({
      keyId: slot.keyId,
      credentialId: slot.credentialId,
      label: slot.label,
      deviceName: slot.deviceName,
      vendorId: slot.vendorId,
      productId: slot.productId,
      hmacSecretBacked: slot.hmacSecretBacked,
      createdAt: slot.createdAt,
      lastUsedAt: slot.lastUsedAt,
      connected: this.isFidoSlotConnected(slot),
    }));

    return {
      configured: this.header.configured,
      setupRequired: !this.header.configured && !this.header.setupDismissed,
      setupDismissed: this.header.setupDismissed,
      locked: this.isLocked(),
      unlockMode: this.header.unlockMode,
      autoLockMinutes: this.header.autoLockMinutes,
      lockOnUsbRemove: this.header.lockOnUsbRemove,
      hasPasscode: this.header.passcodeSlot !== null,
      usbKeys,
      connectedValidUsbKey: this.connectedValidKey ? { ...this.connectedValidKey } : null,
      fidoSupported: this.fidoManager.isSupported(),
      fidoKeys,
      connectedFidoDevices: this.connectedFidoDevices.map((d) => ({ ...d })),
      hasConnectedRegisteredFidoKey: fidoKeys.some((k) => k.connected),
      failedAttempts: this.failedAttempts,
      lockedUntil: this.lockedUntil && this.lockedUntil > Date.now() ? this.lockedUntil : null,
      cipher: CASCADE_SUITE_ID,
      kdf: 'scrypt + HKDF-SHA256',
      encryptedDataActive: this.header.configured,
      hardening: {
        arxCascadeActive: true,
        ramKeyShieldActive: this.keySlot.isSet(),
        ramMaskRotations: this.keySlot.getRotationCount(),
        packagedBinary: app.isPackaged,
        bytecodeProtected: fs.existsSync(path.join(app.getAppPath(), 'dist', 'main', 'main.scrybc')),
      },
    };
  }

  subscribeStatus(listener: StatusListener): () => void {
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  subscribeLockState(listener: LockLifecycleListener): () => void {
    this.lockListeners.add(listener);
    return () => {
      this.lockListeners.delete(listener);
    };
  }

  reportActivity(): void {
    this.lastActivityAt = Date.now();
  }

  async listDrives(): Promise<UsbDriveInfo[]> {
    const regIds = this.getRegisteredKeyIds();
    const hints = this.getDriveHints();
    const drives = await this.usbManager.listDrives(regIds, hints);
    this.updateConnectedCacheFromDrives(drives);
    return drives;
  }

  async listFidoDevices(): Promise<FidoDeviceInfo[]> {
    const devices = await this.fidoManager.listConnectedFidoDevices();
    const prev = JSON.stringify(this.connectedFidoDevices);
    this.connectedFidoDevices = devices;
    if (prev !== JSON.stringify(devices)) {
      this.emitStatus();
    }
    return devices;
  }

  async pickKeyDirectory(win: BrowserWindow | null): Promise<ActionResult<UsbDriveInfo>> {
    const dialogOpts: Electron.OpenDialogOptions = {
      title: 'Select USB Drive or Folder for SCRY Key',
      properties: ['openDirectory'],
    };
    const result = win
      ? await dialog.showOpenDialog(win, dialogOpts)
      : await dialog.showOpenDialog(dialogOpts);
    if (result.canceled || result.filePaths.length === 0) {
      return { ok: false, error: 'Selection cancelled.' };
    }
    const chosen = result.filePaths[0];
    const info = this.usbManager.inspectDirectory(chosen, this.getRegisteredKeyIds());
    return { ok: true, data: info };
  }

  dismissSetup(): VaultStatus {
    if (!this.header.configured) {
      this.header.setupDismissed = true;
      this.saveHeader();
      this.emitStatus();
    }
    return this.getStatus();
  }

  async setup(
    input: VaultSetupInput,
    win: BrowserWindow | null = null
  ): Promise<ActionResult<VaultSetupResult>> {
    const mode = input.unlockMode;
    const needsPasscode =
      mode === 'passcode' || mode === 'passcode-or-usb' || mode === 'passcode-and-usb';
    const needsHardwareKey =
      mode === 'usb' || mode === 'passcode-or-usb' || mode === 'passcode-and-usb';

    const passcode = input.passcode ?? '';
    if (needsPasscode && passcode.length < 4) {
      return { ok: false, error: 'Passcode must be at least 4 characters long.' };
    }

    const keyKind = input.keyKind ?? (input.usbDrivePath ? 'usb-drive' : 'fido2');
    if (needsHardwareKey && keyKind === 'usb-drive' && !input.usbDrivePath) {
      return { ok: false, error: 'Select a USB drive or folder to activate your hardware key.' };
    }

    const newMasterKey = generateMasterKey();
    const recoveryKey = generateRecoveryKey();
    let usbSecret: Buffer | null = null;

    try {
      const recoverySlot = await wrapMasterKeyWithRecovery(newMasterKey, recoveryKey);
      const passcodeSlot =
        passcode.length >= 4 && mode !== 'passcode-and-usb'
          ? await wrapMasterKeyWithPasscode(newMasterKey, passcode)
          : null;

      const usbSlots: StoredUsbSlot[] = [];
      const fidoSlots: StoredFidoSlot[] = [];

      if (needsHardwareKey && keyKind === 'fido2') {
        const devices = await this.listFidoDevices();
        const primaryDevice = input.fidoDevice ?? devices[0];
        const slot = await this.enrollFidoSlot(newMasterKey, win, {
          label: input.fidoLabel?.trim() || primaryDevice?.name || 'FIDO2 Security Key',
          deviceName: primaryDevice?.name || 'FIDO2 Hardware Security Key',
          vendorId: primaryDevice?.vendorId || 'FIDO',
          productId: primaryDevice?.productId || '0000',
          passcodeFor2fa: mode === 'passcode-and-usb' ? passcode : undefined,
        });
        fidoSlots.push(slot);
      } else if (needsHardwareKey && keyKind === 'usb-drive' && input.usbDrivePath) {
        const label = input.usbLabel?.trim() || 'Primary USB Key';
        const written = writeKeyfileToPath(input.usbDrivePath, label);
        usbSecret = written.secret;

        const wrappedKey = wrapMasterKeyWithUsb(newMasterKey, usbSecret);
        const wrapped2faKey =
          mode === 'passcode-and-usb'
            ? await wrapMasterKeyWith2fa(newMasterKey, passcode, usbSecret)
            : null;

        usbSlots.push({
          keyId: written.doc.keyId,
          label: written.doc.label,
          driveHint: input.usbDrivePath,
          createdAt: written.doc.createdAt,
          lastUsedAt: Date.now(),
          wrappedKey,
          wrapped2faKey,
        });
      }

      this.keySlot.setAndZero(newMasterKey);
      this.header = {
        version: 1,
        configured: true,
        setupDismissed: true,
        unlockMode: mode,
        autoLockMinutes: Math.max(0, Math.min(240, input.autoLockMinutes ?? 15)),
        lockOnUsbRemove: Boolean(
          input.lockOnUsbRemove && (usbSlots.length > 0 || fidoSlots.length > 0)
        ),
        passcodeSlot,
        recoverySlot,
        usbSlots,
        fidoSlots,
      };
      this.failedAttempts = 0;
      this.lockedUntil = null;
      this.lastActivityAt = Date.now();
      this.suppressAutoUnlockUntilUnplug = false;

      this.saveHeader();
      this.onBeforeEnableVault?.();
      this.saveNotesToDisk();
      await this.refreshHardwareStatus(false);

      this.emitLockState(false);
      this.emitStatus();
      return { ok: true, data: { recoveryKey, status: this.getStatus() } };
    } catch (err) {
      zeroBuffer(newMasterKey);
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to initialize encryption vault.',
      };
    } finally {
      zeroBuffer(usbSecret);
    }
  }

  async unlock(
    input: VaultUnlockInput,
    win: BrowserWindow | null = null
  ): Promise<ActionResult<VaultStatus>> {
    if (!this.header.configured) {
      return { ok: true, data: this.getStatus() };
    }
    if (this.keySlot.isSet()) {
      return { ok: true, data: this.getStatus() };
    }

    const now = Date.now();
    if (this.lockedUntil && now < this.lockedUntil) {
      const waitSec = Math.ceil((this.lockedUntil - now) / 1000);
      return { ok: false, error: `Too many failed attempts. Try again in ${waitSec}s.` };
    }

    // 1. Recovery Key fallback always works regardless of mode
    if (input.recoveryKey && input.recoveryKey.trim() && this.header.recoverySlot) {
      try {
        const mk = await unwrapMasterKeyWithRecovery(this.header.recoverySlot, input.recoveryKey);
        this.completeUnlock(mk);
        return { ok: true, data: this.getStatus() };
      } catch {
        return this.recordUnlockFailure('Invalid Recovery Key.');
      }
    }

    const mode = this.header.unlockMode;
    const hasPasscodeInput = typeof input.passcode === 'string' && input.passcode.length > 0;

    // 2. FIDO2 Hardware Security Key Unlock (Thetis FIDO2 / YubiKey / etc.)
    if (
      (input.useFido2 && (mode === 'usb' || mode === 'passcode-or-usb')) ||
      (mode === 'usb' && this.header.fidoSlots.length > 0 && !input.usbPath && !this.connectedValidKey)
    ) {
      return this.unlockWithFido2(win, undefined);
    }

    // 3. USB Flash Drive Keyfile Unlock (for 'usb', or 'passcode-or-usb' ONLY when no passcode was explicitly submitted)
    if (mode === 'usb' || (mode === 'passcode-or-usb' && !hasPasscodeInput)) {
      const usbMatch = await this.resolveUsbForUnlock(input.usbPath);
      if (usbMatch) {
        try {
          const slot = this.header.usbSlots.find((s) => s.keyId === usbMatch.keyId);
          if (slot) {
            const mk = unwrapMasterKeyWithUsb(slot.wrappedKey, usbMatch.secret);
            slot.lastUsedAt = Date.now();
            slot.driveHint = usbMatch.path;
            this.saveHeader();
            this.completeUnlock(mk);
            return { ok: true, data: this.getStatus() };
          }
        } catch {
          return this.recordUnlockFailure('USB hardware key failed authentication.');
        } finally {
          zeroBuffer(usbMatch.secret);
        }
      }
      if (mode === 'usb' || input.usbPath) {
        return {
          ok: false,
          error:
            this.header.fidoSlots.length > 0
              ? 'Touch your registered FIDO2 security key or insert your USB drive key.'
              : 'No registered SCRY USB key detected. Insert your USB key or use your Recovery Key.',
        };
      }
    }

    // 4. 2FA Combined Mode ('passcode-and-usb') — requires BOTH Passcode AND physical key (FIDO2 or USB Drive)
    if (mode === 'passcode-and-usb') {
      if (!hasPasscodeInput) {
        return { ok: false, error: 'Enter your passcode alongside your hardware key.' };
      }

      if (input.useFido2 || (this.header.fidoSlots.length > 0 && !input.usbPath && !this.connectedValidKey)) {
        return this.unlockWithFido2(win, input.passcode);
      }

      const usbMatch = await this.resolveUsbForUnlock(input.usbPath);
      if (!usbMatch) {
        if (this.header.fidoSlots.length > 0) {
          return this.unlockWithFido2(win, input.passcode);
        }
        return {
          ok: false,
          error: 'Hardware security key required for 2FA unlock. Plug in your registered key.',
        };
      }
      try {
        const slot = this.header.usbSlots.find((s) => s.keyId === usbMatch.keyId);
        if (!slot?.wrapped2faKey) {
          return this.recordUnlockFailure('Connected USB key is not provisioned for 2FA.');
        }
        const mk = await unwrapMasterKeyWith2fa(slot.wrapped2faKey, input.passcode!, usbMatch.secret);
        slot.lastUsedAt = Date.now();
        slot.driveHint = usbMatch.path;
        this.saveHeader();
        this.completeUnlock(mk);
        return { ok: true, data: this.getStatus() };
      } catch {
        return this.recordUnlockFailure('Incorrect passcode for this USB hardware key.');
      } finally {
        zeroBuffer(usbMatch.secret);
      }
    }

    // 5. Passcode unlock ('passcode' or 'passcode-or-usb')
    if ((mode === 'passcode' || mode === 'passcode-or-usb') && this.header.passcodeSlot) {
      if (!hasPasscodeInput) {
        return { ok: false, error: 'Enter your passcode to unlock SCRY.' };
      }
      try {
        const mk = await unwrapMasterKeyWithPasscode(this.header.passcodeSlot, input.passcode!);
        this.completeUnlock(mk);
        return { ok: true, data: this.getStatus() };
      } catch {
        return this.recordUnlockFailure('Incorrect passcode.');
      }
    }

    return { ok: false, error: 'Unable to unlock with the provided credentials.' };
  }

  lock(fromManualAction = true): VaultStatus {
    if (!this.header.configured) return this.getStatus();
    this.keySlot.clear();
    this.notesCache = [];
    this.passwordsCache = [];
    if (fromManualAction && this.connectedValidKey) {
      this.suppressAutoUnlockUntilUnplug = true;
    }
    this.emitLockState(true);
    this.emitStatus();
    return this.getStatus();
  }

  async changePasscode(
    input: { currentPasscode?: string; newPasscode: string },
    win: BrowserWindow | null = null
  ): Promise<ActionResult<VaultStatus>> {
    if (!this.isUnlockedEncrypted()) {
      return { ok: false, error: 'Vault must be unlocked to change passcode.' };
    }
    if (input.newPasscode.length < 4) {
      return { ok: false, error: 'New passcode must be at least 4 characters.' };
    }

    if (this.header.passcodeSlot && input.currentPasscode !== undefined) {
      try {
        const check = await unwrapMasterKeyWithPasscode(
          this.header.passcodeSlot,
          input.currentPasscode
        );
        zeroBuffer(check);
      } catch {
        return { ok: false, error: 'Current passcode is incorrect.' };
      }
    }

    if (this.header.unlockMode === 'passcode-and-usb') {
      const usbMatch = await this.usbManager.findConnectedRegisteredKey(
        this.getRegisteredKeyIds(),
        this.getDriveHints()
      );
      if (usbMatch) {
        try {
          const slot = this.header.usbSlots.find((s) => s.keyId === usbMatch.keyId);
          if (slot) {
            slot.wrapped2faKey = await this.keySlot.withKeyAsync((mk) =>
              wrapMasterKeyWith2fa(mk, input.newPasscode, usbMatch.secret)
            );
          }
        } finally {
          zeroBuffer(usbMatch.secret);
        }
      } else if (this.header.fidoSlots.length > 0) {
        const rebind = await this.rebindFido2faSlot(win, input.newPasscode);
        if (!rebind.ok) return rebind;
      } else {
        return {
          ok: false,
          error: 'Insert your registered USB or FIDO2 key to update your 2FA passcode.',
        };
      }
      this.header.passcodeSlot = null;
    } else {
      this.header.passcodeSlot = await this.keySlot.withKeyAsync((mk) =>
        wrapMasterKeyWithPasscode(mk, input.newPasscode)
      );
    }

    this.saveHeader();
    this.emitStatus();
    return { ok: true, data: this.getStatus() };
  }

  async updateConfig(
    input: {
      unlockMode?: VaultUnlockMode;
      autoLockMinutes?: number;
      lockOnUsbRemove?: boolean;
      passcodeFor2fa?: string;
    },
    win: BrowserWindow | null = null
  ): Promise<ActionResult<VaultStatus>> {
    if (!this.isUnlockedEncrypted()) {
      return { ok: false, error: 'Unlock vault before changing security settings.' };
    }

    const totalHardwareKeys = this.header.usbSlots.length + this.header.fidoSlots.length;

    if (input.unlockMode && input.unlockMode !== this.header.unlockMode) {
      const nextMode = input.unlockMode;
      if (
        (nextMode === 'usb' || nextMode === 'passcode-or-usb' || nextMode === 'passcode-and-usb') &&
        totalHardwareKeys === 0
      ) {
        return {
          ok: false,
          error: 'Activate at least one FIDO2 security key or USB drive key first.',
        };
      }

      if (nextMode === 'passcode-and-usb') {
        if (!input.passcodeFor2fa || input.passcodeFor2fa.length < 4) {
          return { ok: false, error: 'Provide a passcode (4+ chars) to enable 2FA mode.' };
        }
        const usbMatch = await this.usbManager.findConnectedRegisteredKey(
          this.getRegisteredKeyIds(),
          this.getDriveHints()
        );
        if (usbMatch) {
          try {
            const slot = this.header.usbSlots.find((s) => s.keyId === usbMatch.keyId);
            if (slot) {
              const p2fa = input.passcodeFor2fa;
              slot.wrapped2faKey = await this.keySlot.withKeyAsync((mk) =>
                wrapMasterKeyWith2fa(mk, p2fa, usbMatch.secret)
              );
            }
          } finally {
            zeroBuffer(usbMatch.secret);
          }
        } else if (this.header.fidoSlots.length > 0) {
          const rebind = await this.rebindFido2faSlot(win, input.passcodeFor2fa);
          if (!rebind.ok) return rebind;
        } else {
          return {
            ok: false,
            error: 'Insert your registered USB or FIDO2 key to bind it for 2FA.',
          };
        }
        this.header.passcodeSlot = null;
      } else if (nextMode === 'passcode' || nextMode === 'passcode-or-usb') {
        if (!this.header.passcodeSlot) {
          if (!input.passcodeFor2fa || input.passcodeFor2fa.length < 4) {
            return {
              ok: false,
              error: 'Enter a passcode (4+ chars) to enable passcode unlock.',
            };
          }
          const p2fa = input.passcodeFor2fa;
          this.header.passcodeSlot = await this.keySlot.withKeyAsync((mk) =>
            wrapMasterKeyWithPasscode(mk, p2fa)
          );
        }
      }

      this.header.unlockMode = nextMode;
    }

    if (typeof input.autoLockMinutes === 'number' && Number.isFinite(input.autoLockMinutes)) {
      this.header.autoLockMinutes = Math.max(0, Math.min(240, Math.round(input.autoLockMinutes)));
    }
    if (typeof input.lockOnUsbRemove === 'boolean') {
      this.header.lockOnUsbRemove = input.lockOnUsbRemove && totalHardwareKeys > 0;
    }

    this.saveHeader();
    this.emitStatus();
    return { ok: true, data: this.getStatus() };
  }

  async provisionUsbKey(input: {
    drivePath: string;
    label: string;
    passcodeFor2fa?: string;
  }): Promise<ActionResult<VaultStatus>> {
    if (!this.isUnlockedEncrypted()) {
      return { ok: false, error: 'Unlock vault before activating a USB key.' };
    }
    if (
      this.header.unlockMode === 'passcode-and-usb' &&
      (!input.passcodeFor2fa || input.passcodeFor2fa.length < 4)
    ) {
      return {
        ok: false,
        error: 'Enter your current passcode to bind this new USB key for 2FA mode.',
      };
    }

    let secret: Buffer | null = null;
    try {
      const written = writeKeyfileToPath(input.drivePath, input.label || 'USB Key');
      secret = written.secret;
      const secretBuf = secret;

      const { wrappedKey, wrapped2faKey } = await this.keySlot.withKeyAsync(async (mk) => {
        const wk = wrapMasterKeyWithUsb(mk, secretBuf);
        const w2 =
          this.header.unlockMode === 'passcode-and-usb' && input.passcodeFor2fa
            ? await wrapMasterKeyWith2fa(mk, input.passcodeFor2fa, secretBuf)
            : null;
        return { wrappedKey: wk, wrapped2faKey: w2 };
      });

      this.header.usbSlots.push({
        keyId: written.doc.keyId,
        label: written.doc.label,
        driveHint: input.drivePath,
        createdAt: written.doc.createdAt,
        lastUsedAt: null,
        wrappedKey,
        wrapped2faKey,
      });

      this.saveHeader();
      await this.refreshHardwareStatus(false);
      this.emitStatus();
      return { ok: true, data: this.getStatus() };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to write USB keyfile.',
      };
    } finally {
      zeroBuffer(secret);
    }
  }

  async provisionFidoKey(
    win: BrowserWindow | null,
    input: {
      label: string;
      deviceName?: string;
      vendorId?: string;
      productId?: string;
      passcodeFor2fa?: string;
    }
  ): Promise<ActionResult<VaultStatus>> {
    if (!this.isUnlockedEncrypted()) {
      return { ok: false, error: 'Unlock vault before registering a FIDO2 security key.' };
    }
    if (
      this.header.unlockMode === 'passcode-and-usb' &&
      (!input.passcodeFor2fa || input.passcodeFor2fa.length < 4)
    ) {
      return {
        ok: false,
        error: 'Enter your current passcode to bind this FIDO2 key for 2FA mode.',
      };
    }

    try {
      const devices = await this.listFidoDevices();
      const matched = devices[0];
      const slot = await this.keySlot.withKeyAsync((mk) =>
        this.enrollFidoSlot(mk, win, {
          label: input.label.trim() || matched?.name || 'FIDO2 Security Key',
          deviceName: input.deviceName || matched?.name || 'FIDO2 Hardware Security Key',
          vendorId: input.vendorId || matched?.vendorId || 'FIDO',
          productId: input.productId || matched?.productId || '0000',
          passcodeFor2fa:
            this.header.unlockMode === 'passcode-and-usb' ? input.passcodeFor2fa : undefined,
        })
      );

      this.header.fidoSlots.push(slot);
      this.saveHeader();
      await this.refreshHardwareStatus(false);
      this.emitStatus();
      return { ok: true, data: this.getStatus() };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to register FIDO2 security key.',
      };
    }
  }

  revokeUsbKey(keyId: string): ActionResult<VaultStatus> {
    if (!this.isUnlockedEncrypted()) {
      return { ok: false, error: 'Unlock vault before revoking a USB key.' };
    }
    const remainingUsb = this.header.usbSlots.filter((s) => s.keyId !== keyId);
    const totalLeft = remainingUsb.length + this.header.fidoSlots.length;
    if (totalLeft === 0 && this.header.unlockMode !== 'passcode') {
      if (!this.header.passcodeSlot) {
        return {
          ok: false,
          error: 'Cannot revoke your only hardware key without a Passcode configured.',
        };
      }
      this.header.unlockMode = 'passcode';
      this.header.lockOnUsbRemove = false;
    }

    this.header.usbSlots = remainingUsb;
    this.connectedUsbKeys.delete(keyId);
    if (this.connectedValidKey?.keyId === keyId) {
      this.connectedValidKey = null;
    }
    this.saveHeader();
    this.emitStatus();
    return { ok: true, data: this.getStatus() };
  }

  revokeFidoKey(keyId: string): ActionResult<VaultStatus> {
    if (!this.isUnlockedEncrypted()) {
      return { ok: false, error: 'Unlock vault before revoking a FIDO2 key.' };
    }
    const remainingFido = this.header.fidoSlots.filter((s) => s.keyId !== keyId);
    const totalLeft = this.header.usbSlots.length + remainingFido.length;
    if (totalLeft === 0 && this.header.unlockMode !== 'passcode') {
      if (!this.header.passcodeSlot) {
        return {
          ok: false,
          error: 'Cannot revoke your only hardware key without a Passcode configured.',
        };
      }
      this.header.unlockMode = 'passcode';
      this.header.lockOnUsbRemove = false;
    }

    this.header.fidoSlots = remainingFido;
    this.saveHeader();
    this.emitStatus();
    return { ok: true, data: this.getStatus() };
  }

  async disableVault(input: {
    passcode?: string;
    recoveryKey?: string;
  }): Promise<ActionResult<VaultStatus>> {
    if (!this.header.configured) return { ok: true, data: this.getStatus() };
    if (!this.isUnlockedEncrypted()) {
      return { ok: false, error: 'Unlock the vault first before disabling encryption.' };
    }

    let verified = false;
    if (input.recoveryKey && this.header.recoverySlot) {
      try {
        const mk = await unwrapMasterKeyWithRecovery(this.header.recoverySlot, input.recoveryKey);
        zeroBuffer(mk);
        verified = true;
      } catch {
        verified = false;
      }
    } else if (input.passcode && this.header.passcodeSlot) {
      try {
        const mk = await unwrapMasterKeyWithPasscode(this.header.passcodeSlot, input.passcode);
        zeroBuffer(mk);
        verified = true;
      } catch {
        verified = false;
      }
    } else if (!this.header.passcodeSlot && this.header.unlockMode === 'usb') {
      verified = true;
    }

    if (!verified) {
      return { ok: false, error: 'Confirm with your passcode or recovery key to disable vault.' };
    }

    this.onBeforeDisableVault?.();

    this.deleteEncryptedBlob(NOTES_STORAGE_NAME);
    this.notesCache = [];
    this.passwordsCache = [];
    this.keySlot.clear();

    this.header = {
      ...createDefaultHeader(),
      setupDismissed: true,
    };
    this.saveHeader();
    this.emitLockState(false);
    this.emitStatus();
    return { ok: true, data: this.getStatus() };
  }

  // ---- Encrypted Storage Primitives for History, Bookmarks, and Notes ----
  saveEncryptedBlob(name: string, data: unknown): void {
    if (!this.keySlot.isSet()) {
      throw new Error('Vault is locked; cannot write encrypted data.');
    }
    const serialized = this.keySlot.withKey((mk) =>
      encryptJsonBlob(mk, data, `scry-data:${name}`)
    );
    const filePath = this.getEncryptedBlobPath(name);
    const tmpPath = `${filePath}.tmp`;
    fs.writeFileSync(tmpPath, serialized, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, filePath);
  }

  loadEncryptedBlob<T>(name: string): T | null {
    if (!this.keySlot.isSet()) return null;
    const filePath = this.getEncryptedBlobPath(name);
    if (!fs.existsSync(filePath)) return null;
    try {
      const raw = fs.readFileSync(filePath, 'utf8');
      return this.keySlot.withKey((mk) =>
        decryptJsonBlob<T>(mk, raw, `scry-data:${name}`)
      );
    } catch {
      return null;
    }
  }

  deleteEncryptedBlob(name: string): void {
    const filePath = this.getEncryptedBlobPath(name);
    try {
      if (fs.existsSync(filePath)) {
        const size = fs.statSync(filePath).size;
        if (size > 0 && size < 20_000_000) {
          fs.writeFileSync(filePath, Buffer.alloc(size, 0));
        }
        fs.unlinkSync(filePath);
      }
    } catch {
      // Ignore cleanup errors
    }
  }

  // ---- Encrypted Notes ----
  listNotes(): VaultNote[] {
    if (!this.isUnlockedEncrypted()) return [];
    return [...this.notesCache].sort((a, b) => b.updatedAt - a.updatedAt);
  }

  saveNote(input: { id?: string; title: string; body: string }): ActionResult<VaultNote> {
    if (!this.isUnlockedEncrypted()) {
      return { ok: false, error: 'Unlock vault to save encrypted notes.' };
    }
    const now = Date.now();
    const title = input.title.trim() || 'Untitled Note';
    let note: VaultNote;

    if (input.id) {
      const existing = this.notesCache.find((n) => n.id === input.id);
      if (existing) {
        existing.title = title;
        existing.body = input.body;
        existing.updatedAt = now;
        note = { ...existing };
      } else {
        note = { id: crypto.randomUUID(), title, body: input.body, updatedAt: now };
        this.notesCache.unshift(note);
      }
    } else {
      note = { id: crypto.randomUUID(), title, body: input.body, updatedAt: now };
      this.notesCache.unshift(note);
    }

    this.saveNotesToDisk();
    return { ok: true, data: note };
  }

  deleteNote(id: string): void {
    if (!this.isUnlockedEncrypted()) return;
    this.notesCache = this.notesCache.filter((n) => n.id !== id);
    this.saveNotesToDisk();
  }

  // ---- Encrypted Password Manager ----
  listPasswords(): VaultCredential[] {
    if (!this.isUnlockedEncrypted()) return [];
    return [...this.passwordsCache].sort((a, b) => b.updatedAt - a.updatedAt);
  }

  listPasswordsForHost(
    hostname: string
  ): Array<{ id: string; site: string; url: string; username: string }> {
    if (!this.isUnlockedEncrypted()) return [];
    const target = hostname.trim().toLowerCase();
    if (!target) return [];
    const baseDomain = (h: string): string => {
      const parts = h.toLowerCase().split('.').filter(Boolean);
      return parts.length >= 2 ? parts.slice(-2).join('.') : h.toLowerCase();
    };
    const targetBase = baseDomain(target);

    return this.passwordsCache
      .filter((c) => {
        const siteLower = c.site.toLowerCase();
        let urlHost = '';
        try {
          if (c.url) urlHost = new URL(c.url).hostname.toLowerCase();
        } catch {
          urlHost = '';
        }
        return (
          siteLower === target ||
          urlHost === target ||
          baseDomain(siteLower) === targetBase ||
          (urlHost && baseDomain(urlHost) === targetBase) ||
          siteLower.includes(targetBase.split('.')[0])
        );
      })
      .map((c) => ({
        id: c.id,
        site: c.site,
        url: c.url,
        username: c.username,
      }));
  }

  getPasswordById(id: string): VaultCredential | null {
    if (!this.isUnlockedEncrypted()) return null;
    const found = this.passwordsCache.find((p) => p.id === id);
    return found ? { ...found } : null;
  }

  savePassword(input: {
    id?: string;
    site: string;
    url?: string;
    username: string;
    password: string;
    notes?: string;
  }): ActionResult<VaultCredential> {
    if (!this.isUnlockedEncrypted()) {
      return { ok: false, error: 'Unlock vault to save encrypted passwords.' };
    }
    const site = input.site.trim();
    const username = input.username.trim();
    if (!site || !username || !input.password) {
      return { ok: false, error: 'Site, username, and password are required.' };
    }
    const now = Date.now();
    const url = (input.url ?? '').trim();
    const notes = (input.notes ?? '').trim() || undefined;
    let cred: VaultCredential;

    if (input.id) {
      const existing = this.passwordsCache.find((p) => p.id === input.id);
      if (existing) {
        existing.site = site;
        existing.url = url;
        existing.username = username;
        existing.password = input.password;
        existing.notes = notes;
        existing.updatedAt = now;
        cred = { ...existing };
      } else {
        cred = {
          id: crypto.randomUUID(),
          site,
          url,
          username,
          password: input.password,
          notes,
          updatedAt: now,
        };
        this.passwordsCache.unshift(cred);
      }
    } else {
      cred = {
        id: crypto.randomUUID(),
        site,
        url,
        username,
        password: input.password,
        notes,
        updatedAt: now,
      };
      this.passwordsCache.unshift(cred);
    }

    this.saveEncryptedBlob(PASSWORDS_STORAGE_NAME, this.passwordsCache);
    return { ok: true, data: cred };
  }

  deletePassword(id: string): void {
    if (!this.isUnlockedEncrypted()) return;
    this.passwordsCache = this.passwordsCache.filter((p) => p.id !== id);
    this.saveEncryptedBlob(PASSWORDS_STORAGE_NAME, this.passwordsCache);
  }

  /**
   * Re-verifies the user's Passcode, FIDO2 key, USB key, or Recovery Key
   * before revealing sensitive Vault sections (e.g., Password Manager).
   */
  async verifyAccess(
    input: VaultUnlockInput,
    win: BrowserWindow | null = null
  ): Promise<ActionResult<boolean>> {
    if (!this.isUnlockedEncrypted()) {
      return { ok: false, error: 'Vault is locked.' };
    }
    const res = await this.unlock(input, win);
    if (!res.ok) {
      return { ok: false, error: res.error ?? 'Verification failed.' };
    }
    return { ok: true, data: true };
  }

  // ---- Encrypted File Locker (.scryvault) ----
  async encryptFileWithDialog(
    win: BrowserWindow | null,
    customPassphrase?: string
  ): Promise<ActionResult<VaultFileCryptoResult>> {
    if (!customPassphrase && !this.keySlot.isSet()) {
      return {
        ok: false,
        error: 'Either unlock the SCRY Vault or enter a custom passphrase.',
      };
    }

    const openRes = win
      ? await dialog.showOpenDialog(win, {
          title: 'Select File to Encrypt with ARX-512 Cascade',
          properties: ['openFile'],
        })
      : await dialog.showOpenDialog({
          title: 'Select File to Encrypt with ARX-512 Cascade',
          properties: ['openFile'],
        });

    if (openRes.canceled || openRes.filePaths.length === 0) {
      return { ok: false, error: 'Cancelled.' };
    }

    const srcPath = openRes.filePaths[0];
    const stat = fs.statSync(srcPath);
    if (stat.size > 150 * 1024 * 1024) {
      return { ok: false, error: 'File exceeds the 150 MB inline locker limit.' };
    }

    const sourceName = path.basename(srcPath);
    const saveRes = win
      ? await dialog.showSaveDialog(win, {
          title: 'Save Encrypted SCRY Vault File',
          defaultPath: `${srcPath}${VAULT_FILE_EXTENSION}`,
          filters: [{ name: 'SCRY Vault File', extensions: ['scryvault'] }],
        })
      : await dialog.showSaveDialog({
          title: 'Save Encrypted SCRY Vault File',
          defaultPath: `${srcPath}${VAULT_FILE_EXTENSION}`,
          filters: [{ name: 'SCRY Vault File', extensions: ['scryvault'] }],
        });

    if (saveRes.canceled || !saveRes.filePath) {
      return { ok: false, error: 'Cancelled.' };
    }

    try {
      const fileBytes = fs.readFileSync(srcPath);
      const trimmedPass = customPassphrase?.trim() || undefined;
      const encrypted =
        !trimmedPass && this.keySlot.isSet()
          ? await this.keySlot.withKeyAsync((mk) =>
              encryptFilePayload({
                fileBytes,
                originalName: sourceName,
                masterKey: mk,
              })
            )
          : await encryptFilePayload({
              fileBytes,
              originalName: sourceName,
              customPassphrase: trimmedPass,
            });
      fs.writeFileSync(saveRes.filePath, encrypted);
      return {
        ok: true,
        data: {
          outputPath: saveRes.filePath,
          sourceName,
          bytesProcessed: fileBytes.length,
        },
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'File encryption failed.',
      };
    }
  }

  async decryptFileWithDialog(
    win: BrowserWindow | null,
    customPassphrase?: string
  ): Promise<ActionResult<VaultFileCryptoResult>> {
    const openRes = win
      ? await dialog.showOpenDialog(win, {
          title: 'Select Encrypted .scryvault File to Decrypt',
          properties: ['openFile'],
          filters: [{ name: 'SCRY Vault File', extensions: ['scryvault', 'lgvault'] }],
        })
      : await dialog.showOpenDialog({
          title: 'Select Encrypted .scryvault File to Decrypt',
          properties: ['openFile'],
          filters: [{ name: 'SCRY Vault File', extensions: ['scryvault', 'lgvault'] }],
        });

    if (openRes.canceled || openRes.filePaths.length === 0) {
      return { ok: false, error: 'Cancelled.' };
    }

    const srcPath = openRes.filePaths[0];
    try {
      const vaultFileBytes = fs.readFileSync(srcPath);
      const trimmedPass = customPassphrase?.trim() || undefined;
      const decrypted = this.keySlot.isSet()
        ? await this.keySlot.withKeyAsync((mk) =>
            decryptFilePayload({
              vaultFileBytes,
              masterKey: mk,
              customPassphrase: trimmedPass,
            })
          )
        : await decryptFilePayload({
            vaultFileBytes,
            masterKey: null,
            customPassphrase: trimmedPass,
          });

      const defaultDest = path.join(path.dirname(srcPath), decrypted.originalName);
      const saveRes = win
        ? await dialog.showSaveDialog(win, {
            title: 'Save Decrypted File',
            defaultPath: defaultDest,
          })
        : await dialog.showSaveDialog({
            title: 'Save Decrypted File',
            defaultPath: defaultDest,
          });

      if (saveRes.canceled || !saveRes.filePath) {
        return { ok: false, error: 'Cancelled.' };
      }

      fs.writeFileSync(saveRes.filePath, decrypted.fileBytes);
      return {
        ok: true,
        data: {
          outputPath: saveRes.filePath,
          sourceName: decrypted.originalName,
          bytesProcessed: decrypted.fileBytes.length,
        },
      };
    } catch (err) {
      return {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Decryption failed — wrong key/passphrase or file was tampered.',
      };
    }
  }

  dispose(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.idleTimer) {
      clearInterval(this.idleTimer);
      this.idleTimer = null;
    }
    this.keySlot.clear();
    this.notesCache = [];
    this.passwordsCache = [];
  }

  // ---- FIDO2 Internal Helpers ----
  private async enrollFidoSlot(
    masterKey: Buffer,
    win: BrowserWindow | null,
    opts: {
      label: string;
      deviceName: string;
      vendorId: string;
      productId: string;
      passcodeFor2fa?: string;
    }
  ): Promise<StoredFidoSlot> {
    const reg = await this.fidoManager.registerSecurityKey(win, opts.label);

    let keyMaterial: Buffer | null = reg.hmacSecretFirst;
    let hmacSecretBacked = keyMaterial !== null && keyMaterial.length >= 16;

    // If MakeCredential confirmed hmac-secret/PRF support but didn't return initial output inline,
    // perform one quick assertion to obtain the deterministic hardware HMAC-SHA256 secret
    if (!hmacSecretBacked && reg.hmacSecretEnabled) {
      try {
        const assertion = await this.fidoManager.authenticateSecurityKey(
          win,
          [
            {
              credentialId: reg.credentialId,
              publicKeySpkiBase64: reg.publicKeySpkiBase64,
            },
          ],
          reg.prfSaltBase64
        );
        if (assertion.hmacSecretFirst && assertion.hmacSecretFirst.length >= 16) {
          keyMaterial = assertion.hmacSecretFirst;
          hmacSecretBacked = true;
        }
      } catch {
        // Fall back gracefully to verified ECDSA P-256 + Windows DPAPI wrapping
        keyMaterial = null;
        hmacSecretBacked = false;
      }
    }

    let dpapiSecretEncryptedBase64: string | null = null;
    if (!keyMaterial) {
      keyMaterial = generateRandomBytes(32);
      dpapiSecretEncryptedBase64 = sealSecretWithOs(keyMaterial);
      hmacSecretBacked = false;
    }

    try {
      const wrappedKey = wrapMasterKeyWithUsb(masterKey, keyMaterial);
      const wrapped2faKey = opts.passcodeFor2fa
        ? await wrapMasterKeyWith2fa(masterKey, opts.passcodeFor2fa, keyMaterial)
        : null;

      return {
        keyId: crypto.randomUUID(),
        credentialId: reg.credentialId,
        publicKeySpkiBase64: reg.publicKeySpkiBase64,
        label: opts.label,
        deviceName: opts.deviceName,
        vendorId: opts.vendorId,
        productId: opts.productId,
        prfSaltBase64: reg.prfSaltBase64,
        hmacSecretBacked,
        wrappedKey,
        dpapiSecretEncryptedBase64,
        wrapped2faKey,
        signCount: reg.signCount,
        createdAt: Date.now(),
        lastUsedAt: Date.now(),
      };
    } finally {
      zeroBuffer(keyMaterial);
    }
  }

  private async unlockWithFido2(
    win: BrowserWindow | null,
    passcodeFor2fa?: string
  ): Promise<ActionResult<VaultStatus>> {
    if (this.header.fidoSlots.length === 0) {
      return { ok: false, error: 'No FIDO2 security keys are registered on this vault.' };
    }

    // Use the PRF salt from the first hmac-secret backed slot if present
    const saltSlot = this.header.fidoSlots.find((s) => s.hmacSecretBacked) ?? this.header.fidoSlots[0];
    let keyMaterial: Buffer | null = null;

    try {
      const assertion = await this.fidoManager.authenticateSecurityKey(
        win,
        this.header.fidoSlots.map((s) => ({
          credentialId: s.credentialId,
          publicKeySpkiBase64: s.publicKeySpkiBase64,
        })),
        saltSlot.hmacSecretBacked ? saltSlot.prfSaltBase64 : undefined
      );

      const slot = this.header.fidoSlots.find((s) => s.credentialId === assertion.credentialId);
      if (!slot) {
        return this.recordUnlockFailure('Security key credential does not match this vault.');
      }

      if (slot.hmacSecretBacked) {
        if (!assertion.hmacSecretFirst || assertion.hmacSecretFirst.length < 16) {
          return this.recordUnlockFailure(
            'Security key did not return expected hardware HMAC secret.'
          );
        }
        keyMaterial = assertion.hmacSecretFirst;
      } else if (slot.dpapiSecretEncryptedBase64) {
        keyMaterial = unsealSecretWithOs(slot.dpapiSecretEncryptedBase64);
      } else {
        return this.recordUnlockFailure('FIDO2 key slot is missing unlock material.');
      }

      let mk: Buffer;
      if (passcodeFor2fa) {
        if (!slot.wrapped2faKey) {
          return this.recordUnlockFailure('This FIDO2 security key is not bound for 2FA.');
        }
        mk = await unwrapMasterKeyWith2fa(slot.wrapped2faKey, passcodeFor2fa, keyMaterial);
      } else {
        mk = unwrapMasterKeyWithUsb(slot.wrappedKey, keyMaterial);
      }

      slot.signCount = assertion.signCount;
      slot.lastUsedAt = Date.now();
      this.saveHeader();
      this.completeUnlock(mk);
      return { ok: true, data: this.getStatus() };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'FIDO2 hardware unlock failed.';
      // Do not penalize rate-limit counter if user simply cancelled the Windows dialog
      if (msg.toLowerCase().includes('cancelled')) {
        return { ok: false, error: msg };
      }
      return this.recordUnlockFailure(msg);
    } finally {
      zeroBuffer(keyMaterial);
    }
  }

  private async rebindFido2faSlot(
    win: BrowserWindow | null,
    passcode: string
  ): Promise<ActionResult<VaultStatus>> {
    if (!this.keySlot.isSet() || this.header.fidoSlots.length === 0) {
      return { ok: false, error: 'No FIDO2 key registered.' };
    }
    const saltSlot = this.header.fidoSlots.find((s) => s.hmacSecretBacked) ?? this.header.fidoSlots[0];
    let keyMaterial: Buffer | null = null;
    try {
      const assertion = await this.fidoManager.authenticateSecurityKey(
        win,
        this.header.fidoSlots.map((s) => ({
          credentialId: s.credentialId,
          publicKeySpkiBase64: s.publicKeySpkiBase64,
        })),
        saltSlot.hmacSecretBacked ? saltSlot.prfSaltBase64 : undefined
      );
      const slot = this.header.fidoSlots.find((s) => s.credentialId === assertion.credentialId);
      if (!slot) return { ok: false, error: 'Unrecognized FIDO2 security key.' };

      if (slot.hmacSecretBacked && assertion.hmacSecretFirst) {
        keyMaterial = assertion.hmacSecretFirst;
      } else if (slot.dpapiSecretEncryptedBase64) {
        keyMaterial = unsealSecretWithOs(slot.dpapiSecretEncryptedBase64);
      } else {
        return { ok: false, error: 'Could not derive FIDO2 key material for 2FA binding.' };
      }

      const km = keyMaterial;
      slot.wrapped2faKey = await this.keySlot.withKeyAsync((mk) =>
        wrapMasterKeyWith2fa(mk, passcode, km)
      );
      return { ok: true, data: this.getStatus() };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to bind FIDO2 key for 2FA.',
      };
    } finally {
      zeroBuffer(keyMaterial);
    }
  }

  private isFidoSlotConnected(slot: StoredFidoSlot): boolean {
    if (this.connectedFidoDevices.length === 0) return false;
    return this.connectedFidoDevices.some(
      (d) =>
        (d.vendorId === slot.vendorId && d.productId === slot.productId) ||
        slot.vendorId === 'FIDO'
    );
  }

  private completeUnlock(mk: Buffer): void {
    this.keySlot.setAndZero(mk);
    this.failedAttempts = 0;
    this.lockedUntil = null;
    this.lastActivityAt = Date.now();
    this.suppressAutoUnlockUntilUnplug = false;
    this.notesCache = this.loadEncryptedBlob<VaultNote[]>(NOTES_STORAGE_NAME) ?? [];
    this.passwordsCache = this.loadEncryptedBlob<VaultCredential[]>(PASSWORDS_STORAGE_NAME) ?? [];
    this.emitLockState(false);
    this.emitStatus();
  }

  public setAttemptWipeHook(
    hook: () => { enabled: boolean; maxAttempts: number; onTriggerWipe: () => void }
  ): void {
    this.attemptWipeHook = hook;
  }

  private recordUnlockFailure(message: string): ActionResult<VaultStatus> {
    this.failedAttempts += 1;

    if (this.attemptWipeHook) {
      const cfg = this.attemptWipeHook();
      if (cfg.enabled && this.failedAttempts >= Math.max(1, cfg.maxAttempts)) {
        this.emitStatus();
        cfg.onTriggerWipe();
        return {
          ok: false,
          error: 'Maximum failed unlock attempts exceeded — initiating Scorched Earth wipe.',
        };
      }
    }

    if (this.failedAttempts >= 5) {
      const backoffSec = Math.min(60, 5 * Math.pow(2, this.failedAttempts - 5));
      this.lockedUntil = Date.now() + backoffSec * 1000;
    }
    this.emitStatus();
    return { ok: false, error: message };
  }

  private async resolveUsbForUnlock(explicitPath?: string): Promise<ConnectedUsbKeyMatch | null> {
    const regIds = this.getRegisteredKeyIds();
    if (explicitPath) {
      const doc = readKeyfileAtPath(explicitPath);
      if (doc && regIds.has(doc.keyId)) {
        return {
          keyId: doc.keyId,
          label: doc.label,
          path: explicitPath,
          secret: Buffer.from(doc.secret, 'base64url'),
        };
      }
    }
    return this.usbManager.findConnectedRegisteredKey(regIds, this.getDriveHints());
  }

  private saveNotesToDisk(): void {
    if (!this.keySlot.isSet()) return;
    this.saveEncryptedBlob(NOTES_STORAGE_NAME, this.notesCache);
  }

  private getEncryptedBlobPath(name: string): string {
    return path.join(this.vaultDir, `scry-${name}.enc`);
  }

  private getRegisteredKeyIds(): Set<string> {
    return new Set(this.header.usbSlots.map((s) => s.keyId));
  }

  private getDriveHints(): string[] {
    return this.header.usbSlots.map((s) => s.driveHint).filter(Boolean);
  }

  private updateConnectedCacheFromDrives(drives: UsbDriveInfo[]): boolean {
    const nextMap = new Map<string, string>();
    let nextValid: { keyId: string; label: string; path: string } | null = null;

    for (const d of drives) {
      if (d.isRegisteredKey && d.keyId) {
        nextMap.set(d.keyId, d.path);
        if (!nextValid) {
          nextValid = { keyId: d.keyId, label: d.keyLabel || d.label, path: d.path };
        }
      }
    }

    const prevKeys = Array.from(this.connectedUsbKeys.entries()).sort().join('|');
    const nextKeys = Array.from(nextMap.entries()).sort().join('|');
    const changed = prevKeys !== nextKeys;

    this.connectedUsbKeys = nextMap;
    this.connectedValidKey = nextValid;
    return changed;
  }

  private startBackgroundMonitors(): void {
    this.pollTimer = setInterval(() => {
      const needsPoll =
        !this.header.configured ||
        this.header.usbSlots.length > 0 ||
        this.header.fidoSlots.length > 0;
      if (!needsPoll) return;
      void this.refreshHardwareStatus(true);
    }, 2000);

    this.idleTimer = setInterval(() => {
      if (!this.isUnlockedEncrypted() || this.header.autoLockMinutes <= 0) return;
      const idleMs = Date.now() - this.lastActivityAt;
      if (idleMs >= this.header.autoLockMinutes * 60_000) {
        this.lock(false);
      }
    }, 10_000);
  }

  private async refreshHardwareStatus(allowAutoActions: boolean): Promise<void> {
    if (this.pollingInFlight) return;
    this.pollingInFlight = true;
    try {
      let changed = false;

      // 1. Poll FIDO2 HID security keys (fast pnputil check)
      if (this.fidoManager.isSupported()) {
        const fidoDevices = await this.fidoManager.listConnectedFidoDevices();
        const prevFido = JSON.stringify(this.connectedFidoDevices);
        this.connectedFidoDevices = fidoDevices;
        if (prevFido !== JSON.stringify(fidoDevices)) {
          changed = true;
        }
      }

      // 2. Poll USB mass-storage key drives if any are registered
      if (this.header.usbSlots.length > 0) {
        const drives = await this.usbManager.listDrives(
          this.getRegisteredKeyIds(),
          this.getDriveHints()
        );
        if (this.updateConnectedCacheFromDrives(drives)) {
          changed = true;
        }
      }

      if (!this.connectedValidKey) {
        this.suppressAutoUnlockUntilUnplug = false;
      }

      if (allowAutoActions && this.header.configured) {
        // Auto-unlock on USB drive insertion in 'usb' or 'passcode-or-usb' mode
        if (
          this.isLocked() &&
          this.connectedValidKey &&
          !this.suppressAutoUnlockUntilUnplug &&
          (this.header.unlockMode === 'usb' || this.header.unlockMode === 'passcode-or-usb')
        ) {
          await this.unlock({ usbPath: this.connectedValidKey.path });
          return;
        }

        // Auto-lock on hardware removal when enabled (checks both USB drives and FIDO2 keys!)
        const anyRegisteredHardwarePresent =
          this.connectedValidKey !== null ||
          this.header.fidoSlots.some((slot) => this.isFidoSlotConnected(slot));

        if (
          this.isUnlockedEncrypted() &&
          this.header.lockOnUsbRemove &&
          !anyRegisteredHardwarePresent
        ) {
          this.lock(false);
          return;
        }
      }

      if (changed) {
        this.emitStatus();
      }
    } finally {
      this.pollingInFlight = false;
    }
  }

  private loadHeader(): VaultHeaderFile {
    try {
      if (!fs.existsSync(this.headerPath)) return createDefaultHeader();
      const parsed = JSON.parse(fs.readFileSync(this.headerPath, 'utf8')) as Partial<VaultHeaderFile>;
      if (parsed.version !== 1) return createDefaultHeader();
      return {
        ...createDefaultHeader(),
        ...parsed,
        usbSlots: Array.isArray(parsed.usbSlots) ? parsed.usbSlots : [],
        fidoSlots: Array.isArray(parsed.fidoSlots) ? parsed.fidoSlots : [],
      };
    } catch {
      return createDefaultHeader();
    }
  }

  private saveHeader(): void {
    fs.mkdirSync(this.vaultDir, { recursive: true });
    const tmpPath = `${this.headerPath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.header, null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });
    fs.renameSync(tmpPath, this.headerPath);
  }

  private emitStatus(): void {
    const status = this.getStatus();
    for (const listener of this.statusListeners) {
      listener(status);
    }
  }

  private emitLockState(locked: boolean): void {
    for (const listener of this.lockListeners) {
      listener(locked);
    }
  }
}
