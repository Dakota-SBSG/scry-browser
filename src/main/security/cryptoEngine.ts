import crypto from 'node:crypto';
import { ARX_NONCE_LENGTH, arx512Decrypt, arx512Encrypt } from './arxChaoticStream';

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LENGTH = 32; // 256-bit key
const IV_LENGTH = 12; // 96-bit AEAD nonce (AES-GCM & ChaCha20-Poly1305)
const AUTH_TAG_LENGTH = 16; // 128-bit AEAD tag
const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 unambiguous symbols (5 bits each)
const FILE_MAGIC = Buffer.from('SCRY', 'ascii');
const LEGACY_FILE_MAGIC = Buffer.from('LGVT', 'ascii');
const FILE_VERSION_V1 = 1;
const FILE_VERSION_V2 = 2;

export const CASCADE_SUITE_ID = 'AES-256-GCM + ARX-512 + AES-256-GCM';

export interface CascadeCipherPayload {
  v: 2;
  suite: typeof CASCADE_SUITE_ID;
  cascadeSalt: string; // base64 (32B)
  ivInner: string; // base64 (12B inner AES-256-GCM nonce)
  arxNonce: string; // base64 (16B ARX-512 chaotic nonce)
  iv: string; // base64 (12B outer AES-256-GCM nonce)
  authTag: string; // base64 (16B outer GCM tag)
  ciphertext: string; // base64
}

export interface WrappedKeyBlob {
  v?: 1 | 2;
  suite?: typeof CASCADE_SUITE_ID;
  salt: string; // base64 (KDF salt)
  cascadeSalt?: string; // base64 (v2 cascade subkey salt)
  ivInner?: string; // base64 (v2 inner AES-GCM nonce)
  arxNonce?: string; // base64 (v2 ARX-512 nonce)
  iv: string; // base64
  authTag: string; // base64
  ciphertext: string; // base64
}

export interface AesGcmEnvelopeV1 {
  v: 1;
  iv: string;
  authTag: string;
  ciphertext: string;
}

export type VaultEnvelope = AesGcmEnvelopeV1 | CascadeCipherPayload;

export function generateMasterKey(): Buffer {
  return crypto.randomBytes(KEY_LENGTH);
}

export function generateRandomBytes(length: number): Buffer {
  return crypto.randomBytes(length);
}

export function zeroBuffer(buf: Buffer | null | undefined): void {
  if (buf && buf.length > 0) {
    buf.fill(0);
  }
}

export function generateRecoveryKey(): string {
  // 24 chars * 5 bits = 120 bits of cryptographic entropy, formatted XXXX-XXXX-XXXX-XXXX-XXXX-XXXX
  const bytes = crypto.randomBytes(24);
  const chars: string[] = [];
  for (let i = 0; i < 24; i++) {
    chars.push(RECOVERY_ALPHABET[bytes[i] & 31]);
  }
  const groups: string[] = [];
  for (let i = 0; i < 24; i += 4) {
    groups.push(chars.slice(i, i + 4).join(''));
  }
  return groups.join('-');
}

export function normalizeRecoveryKey(input: string): string {
  return input.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function deriveScryptKey(secret: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(
      secret,
      salt,
      KEY_LENGTH,
      { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P },
      (err, derivedKey) => {
        if (err) reject(err);
        else resolve(derivedKey);
      }
    );
  });
}

export function deriveUsbKey(usbSecret: Buffer, salt: Buffer): Buffer {
  return Buffer.from(
    crypto.hkdfSync('sha256', usbSecret, salt, Buffer.from('scry-usb-kek-v1'), KEY_LENGTH)
  );
}

export async function deriveCombined2faKey(
  passcode: string,
  usbSecret: Buffer,
  salt: Buffer
): Promise<Buffer> {
  const passDerived = await deriveScryptKey(passcode, salt);
  try {
    const combinedIkm = Buffer.concat([passDerived, usbSecret]);
    try {
      return Buffer.from(
        crypto.hkdfSync(
          'sha256',
          combinedIkm,
          salt,
          Buffer.from('scry-2fa-kek-v1'),
          KEY_LENGTH
        )
      );
    } finally {
      zeroBuffer(combinedIkm);
    }
  } finally {
    zeroBuffer(passDerived);
  }
}

// ---- Legacy v1 Primitive (kept for transparent v1 decryption) ----

export function aesGcmEncrypt(
  key: Buffer,
  plaintext: Buffer,
  aad: string
): { iv: string; authTag: string; ciphertext: string } {
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(aad, 'utf8'));
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
    ciphertext: encrypted.toString('base64'),
  };
}

export function aesGcmDecrypt(
  key: Buffer,
  payload: { iv: string; authTag: string; ciphertext: string },
  aad: string
): Buffer {
  const iv = Buffer.from(payload.iv, 'base64');
  const authTag = Buffer.from(payload.authTag, 'base64');
  const ciphertext = Buffer.from(payload.ciphertext, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAAD(Buffer.from(aad, 'utf8'));
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

// ---- v2 Triple-Layer Authenticated Cascade ----
// Layer 1 (Inner AEAD):  AES-256-GCM (kInner, ivInner, aad)
// Layer 2 (Dynamic Mix): ARX-512 Chaotic Stream Mixer (kArx, arxNonce, aad) — stateful per-byte/block 4x4 uint32 machine
// Layer 3 (Outer AEAD):  AES-256-GCM (kOuter, ivOuter, aad || cascadeSalt || ivInner || arxNonce)

function deriveCascadeSubkeys(
  baseKey: Buffer,
  cascadeSalt: Buffer,
  aad: string
): { kInner: Buffer; kArx: Buffer; kOuter: Buffer } {
  const kInner = Buffer.from(
    crypto.hkdfSync(
      'sha256',
      baseKey,
      cascadeSalt,
      Buffer.from(`scry-v2:inner-aes-gcm:${aad}`, 'utf8'),
      KEY_LENGTH
    )
  );
  const kArx = Buffer.from(
    crypto.hkdfSync(
      'sha256',
      baseKey,
      cascadeSalt,
      Buffer.from(`scry-v2:mid-arx512:${aad}`, 'utf8'),
      KEY_LENGTH
    )
  );
  const kOuter = Buffer.from(
    crypto.hkdfSync(
      'sha256',
      baseKey,
      cascadeSalt,
      Buffer.from(`scry-v2:outer-aes-gcm:${aad}`, 'utf8'),
      KEY_LENGTH
    )
  );
  return { kInner, kArx, kOuter };
}

function cascadeEncryptRaw(
  baseKey: Buffer,
  plaintext: Buffer,
  aad: string
): {
  cascadeSalt: Buffer;
  ivInner: Buffer;
  arxNonce: Buffer;
  ivOuter: Buffer;
  outerTag: Buffer;
  outerCiphertext: Buffer;
} {
  const cascadeSalt = crypto.randomBytes(32);
  const ivInner = crypto.randomBytes(IV_LENGTH);
  const arxNonce = crypto.randomBytes(ARX_NONCE_LENGTH);
  const ivOuter = crypto.randomBytes(IV_LENGTH);
  const aadBuf = Buffer.from(aad, 'utf8');

  const { kInner, kArx, kOuter } = deriveCascadeSubkeys(baseKey, cascadeSalt, aad);
  let innerCombined: Buffer | null = null;
  let mixedBytes: Buffer | null = null;

  try {
    // Stage 1: Inner AES-256-GCM
    const innerCipher = crypto.createCipheriv('aes-256-gcm', kInner, ivInner);
    innerCipher.setAAD(aadBuf);
    const innerCt = Buffer.concat([innerCipher.update(plaintext), innerCipher.final()]);
    const innerTag = innerCipher.getAuthTag();
    innerCombined = Buffer.concat([innerCt, innerTag]);
    zeroBuffer(innerCt);
    zeroBuffer(innerTag);

    // Stage 2: Dynamic ARX-512 Chaotic Stream Mixer (pure 32-bit integer state machine)
    mixedBytes = arx512Encrypt(kArx, arxNonce, innerCombined, aadBuf);

    // Stage 3: Outer AES-256-GCM binding AAD + all nonces & cascade salt (BoringSSL + OpenSSL native)
    const outerAad = Buffer.concat([aadBuf, cascadeSalt, ivInner, arxNonce]);
    const outerCipher = crypto.createCipheriv('aes-256-gcm', kOuter, ivOuter);
    outerCipher.setAAD(outerAad);
    const outerCiphertext = Buffer.concat([outerCipher.update(mixedBytes), outerCipher.final()]);
    const outerTag = outerCipher.getAuthTag();

    return {
      cascadeSalt,
      ivInner,
      arxNonce,
      ivOuter,
      outerTag,
      outerCiphertext,
    };
  } finally {
    zeroBuffer(kInner);
    zeroBuffer(kArx);
    zeroBuffer(kOuter);
    zeroBuffer(innerCombined);
    zeroBuffer(mixedBytes);
  }
}

function cascadeDecryptRaw(
  baseKey: Buffer,
  parts: {
    cascadeSalt: Buffer;
    ivInner: Buffer;
    arxNonce: Buffer;
    ivOuter: Buffer;
    outerTag: Buffer;
    outerCiphertext: Buffer;
  },
  aad: string
): Buffer {
  const aadBuf = Buffer.from(aad, 'utf8');
  const { kInner, kArx, kOuter } = deriveCascadeSubkeys(baseKey, parts.cascadeSalt, aad);
  let mixedBytes: Buffer | null = null;
  let innerCombined: Buffer | null = null;

  try {
    // Stage 3 (Reverse): Verify outer GCM tag & decrypt outer layer first (CCA2-safe)
    const outerAad = Buffer.concat([aadBuf, parts.cascadeSalt, parts.ivInner, parts.arxNonce]);
    const outerDecipher = crypto.createDecipheriv('aes-256-gcm', kOuter, parts.ivOuter);
    outerDecipher.setAAD(outerAad);
    outerDecipher.setAuthTag(parts.outerTag);
    mixedBytes = Buffer.concat([
      outerDecipher.update(parts.outerCiphertext),
      outerDecipher.final(),
    ]);

    // Stage 2 (Reverse): Unmix dynamic ARX-512 chaotic stream
    innerCombined = arx512Decrypt(kArx, parts.arxNonce, mixedBytes, aadBuf);
    if (innerCombined.length < AUTH_TAG_LENGTH) {
      throw new Error('Corrupted inner cascade ciphertext.');
    }

    // Stage 1 (Reverse): Verify inner AES-256-GCM tag & recover plaintext
    const splitAt = innerCombined.length - AUTH_TAG_LENGTH;
    const innerCt = innerCombined.subarray(0, splitAt);
    const innerTag = innerCombined.subarray(splitAt);
    const innerDecipher = crypto.createDecipheriv('aes-256-gcm', kInner, parts.ivInner);
    innerDecipher.setAAD(aadBuf);
    innerDecipher.setAuthTag(innerTag);
    return Buffer.concat([innerDecipher.update(innerCt), innerDecipher.final()]);
  } finally {
    zeroBuffer(kInner);
    zeroBuffer(kArx);
    zeroBuffer(kOuter);
    zeroBuffer(mixedBytes);
    zeroBuffer(innerCombined);
  }
}

export function cascadeEncrypt(
  baseKey: Buffer,
  plaintext: Buffer,
  aad: string
): CascadeCipherPayload {
  const raw = cascadeEncryptRaw(baseKey, plaintext, aad);
  return {
    v: 2,
    suite: CASCADE_SUITE_ID,
    cascadeSalt: raw.cascadeSalt.toString('base64'),
    ivInner: raw.ivInner.toString('base64'),
    arxNonce: raw.arxNonce.toString('base64'),
    iv: raw.ivOuter.toString('base64'),
    authTag: raw.outerTag.toString('base64'),
    ciphertext: raw.outerCiphertext.toString('base64'),
  };
}

export function cascadeDecrypt(
  baseKey: Buffer,
  payload: {
    cascadeSalt: string;
    ivInner: string;
    arxNonce: string;
    iv: string;
    authTag: string;
    ciphertext: string;
  },
  aad: string
): Buffer {
  return cascadeDecryptRaw(
    baseKey,
    {
      cascadeSalt: Buffer.from(payload.cascadeSalt, 'base64'),
      ivInner: Buffer.from(payload.ivInner, 'base64'),
      arxNonce: Buffer.from(payload.arxNonce, 'base64'),
      ivOuter: Buffer.from(payload.iv, 'base64'),
      outerTag: Buffer.from(payload.authTag, 'base64'),
      outerCiphertext: Buffer.from(payload.ciphertext, 'base64'),
    },
    aad
  );
}

function unwrapKeySlotBlob(kek: Buffer, blob: WrappedKeyBlob, aad: string): Buffer {
  if (blob.v === 2 && blob.cascadeSalt && blob.ivInner && blob.arxNonce) {
    return cascadeDecrypt(
      kek,
      {
        cascadeSalt: blob.cascadeSalt,
        ivInner: blob.ivInner,
        arxNonce: blob.arxNonce,
        iv: blob.iv,
        authTag: blob.authTag,
        ciphertext: blob.ciphertext,
      },
      aad
    );
  }
  return aesGcmDecrypt(kek, blob, aad);
}

export async function wrapMasterKeyWithPasscode(
  masterKey: Buffer,
  passcode: string
): Promise<WrappedKeyBlob> {
  const salt = crypto.randomBytes(32);
  const kek = await deriveScryptKey(passcode, salt);
  try {
    const enc = cascadeEncrypt(kek, masterKey, 'scry-slot:passcode');
    return { salt: salt.toString('base64'), ...enc };
  } finally {
    zeroBuffer(kek);
  }
}

export async function unwrapMasterKeyWithPasscode(
  blob: WrappedKeyBlob,
  passcode: string
): Promise<Buffer> {
  const salt = Buffer.from(blob.salt, 'base64');
  const kek = await deriveScryptKey(passcode, salt);
  try {
    return unwrapKeySlotBlob(kek, blob, 'scry-slot:passcode');
  } finally {
    zeroBuffer(kek);
  }
}

export function wrapMasterKeyWithUsb(masterKey: Buffer, usbSecret: Buffer): WrappedKeyBlob {
  const salt = crypto.randomBytes(32);
  const kek = deriveUsbKey(usbSecret, salt);
  try {
    const enc = cascadeEncrypt(kek, masterKey, 'scry-slot:usb');
    return { salt: salt.toString('base64'), ...enc };
  } finally {
    zeroBuffer(kek);
  }
}

export function unwrapMasterKeyWithUsb(blob: WrappedKeyBlob, usbSecret: Buffer): Buffer {
  const salt = Buffer.from(blob.salt, 'base64');
  const kek = deriveUsbKey(usbSecret, salt);
  try {
    return unwrapKeySlotBlob(kek, blob, 'scry-slot:usb');
  } finally {
    zeroBuffer(kek);
  }
}

export async function wrapMasterKeyWith2fa(
  masterKey: Buffer,
  passcode: string,
  usbSecret: Buffer
): Promise<WrappedKeyBlob> {
  const salt = crypto.randomBytes(32);
  const kek = await deriveCombined2faKey(passcode, usbSecret, salt);
  try {
    const enc = cascadeEncrypt(kek, masterKey, 'scry-slot:2fa');
    return { salt: salt.toString('base64'), ...enc };
  } finally {
    zeroBuffer(kek);
  }
}

export async function unwrapMasterKeyWith2fa(
  blob: WrappedKeyBlob,
  passcode: string,
  usbSecret: Buffer
): Promise<Buffer> {
  const salt = Buffer.from(blob.salt, 'base64');
  const kek = await deriveCombined2faKey(passcode, usbSecret, salt);
  try {
    return unwrapKeySlotBlob(kek, blob, 'scry-slot:2fa');
  } finally {
    zeroBuffer(kek);
  }
}

export async function wrapMasterKeyWithRecovery(
  masterKey: Buffer,
  recoveryKey: string
): Promise<WrappedKeyBlob> {
  const normalized = normalizeRecoveryKey(recoveryKey);
  const salt = crypto.randomBytes(32);
  const kek = await deriveScryptKey(normalized, salt);
  try {
    const enc = cascadeEncrypt(kek, masterKey, 'scry-slot:recovery');
    return { salt: salt.toString('base64'), ...enc };
  } finally {
    zeroBuffer(kek);
  }
}

export async function unwrapMasterKeyWithRecovery(
  blob: WrappedKeyBlob,
  recoveryKey: string
): Promise<Buffer> {
  const normalized = normalizeRecoveryKey(recoveryKey);
  const salt = Buffer.from(blob.salt, 'base64');
  const kek = await deriveScryptKey(normalized, salt);
  try {
    return unwrapKeySlotBlob(kek, blob, 'scry-slot:recovery');
  } finally {
    zeroBuffer(kek);
  }
}

export function encryptJsonBlob(masterKey: Buffer, value: unknown, aad: string): string {
  const plaintext = Buffer.from(JSON.stringify(value), 'utf8');
  try {
    const envelope = cascadeEncrypt(masterKey, plaintext, aad);
    return JSON.stringify(envelope);
  } finally {
    zeroBuffer(plaintext);
  }
}

export function decryptJsonBlob<T>(masterKey: Buffer, serialized: string, aad: string): T {
  const parsed = JSON.parse(serialized) as VaultEnvelope;
  if (!parsed || !parsed.iv || !parsed.authTag || !parsed.ciphertext) {
    throw new Error('Malformed encrypted vault envelope.');
  }

  let plain: Buffer;
  if (parsed.v === 2 && parsed.cascadeSalt && parsed.ivInner && parsed.arxNonce) {
    plain = cascadeDecrypt(masterKey, parsed, aad);
  } else if (parsed.v === 1) {
    plain = aesGcmDecrypt(masterKey, parsed, aad);
  } else {
    throw new Error('Unsupported or corrupted encrypted vault envelope version.');
  }

  try {
    return JSON.parse(plain.toString('utf8')) as T;
  } finally {
    zeroBuffer(plain);
  }
}

// ---- .scryvault File Locker Binary Format ----
// v1 (Legacy):
//   [4B Magic 'SCRY'/'LGVT'][1B Ver=1][1B KeyMode][2B SaltLen][Salt][12B IV][16B AuthTag][AES-GCM Ciphertext]
// v2 (Triple-Layer Cascade: AES-256-GCM + ARX-512 + AES-256-GCM):
//   [4B Magic 'SCRY'][1B Ver=2][1B KeyMode][2B SaltLen][Salt(32B)]
//   [32B CascadeSalt][12B ivInner][16B arxNonce][12B ivOuter][16B OuterTag][OuterCiphertext]
export async function encryptFilePayload(input: {
  fileBytes: Buffer;
  originalName: string;
  masterKey?: Buffer;
  customPassphrase?: string;
}): Promise<Buffer> {
  const salt = crypto.randomBytes(32);
  let keyMode: number;
  let derivedKey: Buffer;

  if (input.customPassphrase && input.customPassphrase.length > 0) {
    keyMode = 2;
    derivedKey = await deriveScryptKey(input.customPassphrase, salt);
  } else if (input.masterKey) {
    keyMode = 1;
    derivedKey = Buffer.from(
      crypto.hkdfSync(
        'sha256',
        input.masterKey,
        salt,
        Buffer.from('scry-file-key-v2'),
        KEY_LENGTH
      )
    );
  } else {
    throw new Error('Either an unlocked vault key or custom passphrase is required.');
  }

  let bodyPlain: Buffer | null = null;
  try {
    const metaBytes = Buffer.from(JSON.stringify({ originalName: input.originalName }), 'utf8');
    const metaLenBuf = Buffer.alloc(4);
    metaLenBuf.writeUInt32BE(metaBytes.length, 0);
    bodyPlain = Buffer.concat([metaLenBuf, metaBytes, input.fileBytes]);

    const cascade = cascadeEncryptRaw(derivedKey, bodyPlain, `scry-file-v2:${keyMode}`);

    const headerPrefix = Buffer.alloc(8);
    FILE_MAGIC.copy(headerPrefix, 0);
    headerPrefix.writeUInt8(FILE_VERSION_V2, 4);
    headerPrefix.writeUInt8(keyMode, 5);
    headerPrefix.writeUInt16BE(salt.length, 6);

    return Buffer.concat([
      headerPrefix,
      salt,
      cascade.cascadeSalt,
      cascade.ivInner,
      cascade.arxNonce,
      cascade.ivOuter,
      cascade.outerTag,
      cascade.outerCiphertext,
    ]);
  } finally {
    zeroBuffer(derivedKey);
    zeroBuffer(bodyPlain);
  }
}

export async function decryptFilePayload(input: {
  vaultFileBytes: Buffer;
  masterKey?: Buffer | null;
  customPassphrase?: string;
}): Promise<{ originalName: string; fileBytes: Buffer }> {
  const buf = input.vaultFileBytes;
  const magic = buf.subarray(0, 4);
  const isScryMagic = magic.equals(FILE_MAGIC);
  const isLegacyMagic = magic.equals(LEGACY_FILE_MAGIC);
  if (buf.length < 8 + 12 + 16 || (!isScryMagic && !isLegacyMagic)) {
    throw new Error('Not a valid SCRY (.scryvault) encrypted file.');
  }
  const version = buf.readUInt8(4);
  if (version !== FILE_VERSION_V1 && version !== FILE_VERSION_V2) {
    throw new Error(`Unsupported .scryvault format version: ${version}`);
  }
  const keyMode = buf.readUInt8(5);
  const saltLen = buf.readUInt16BE(6);

  const minHeaderLen =
    version === FILE_VERSION_V2
      ? 8 + saltLen + 32 + IV_LENGTH + ARX_NONCE_LENGTH + IV_LENGTH + AUTH_TAG_LENGTH
      : 8 + saltLen + IV_LENGTH + AUTH_TAG_LENGTH;
  if (buf.length < minHeaderLen) {
    throw new Error('Corrupted .scryvault file header.');
  }

  let offset = 8;
  const salt = buf.subarray(offset, offset + saltLen);
  offset += saltLen;

  let derivedKey: Buffer;
  if (keyMode === 2) {
    if (!input.customPassphrase) {
      throw new Error('This file was encrypted with a custom passphrase. Enter it to decrypt.');
    }
    derivedKey = await deriveScryptKey(input.customPassphrase, salt);
  } else if (keyMode === 1) {
    if (!input.masterKey) {
      throw new Error('Unlock the SCRY Vault to decrypt this file.');
    }
    const info = isLegacyMagic
      ? version === FILE_VERSION_V2
        ? 'looking-glass-file-key-v2'
        : 'looking-glass-file-key-v1'
      : version === FILE_VERSION_V2
        ? 'scry-file-key-v2'
        : 'scry-file-key-v1';
    derivedKey = Buffer.from(
      crypto.hkdfSync('sha256', input.masterKey, salt, Buffer.from(info), KEY_LENGTH)
    );
  } else {
    throw new Error('Unknown .scryvault key mode.');
  }

  let plain: Buffer | null = null;
  try {
    if (version === FILE_VERSION_V2) {
      const cascadeSalt = buf.subarray(offset, offset + 32);
      offset += 32;
      const ivInner = buf.subarray(offset, offset + IV_LENGTH);
      offset += IV_LENGTH;
      const arxNonce = buf.subarray(offset, offset + ARX_NONCE_LENGTH);
      offset += ARX_NONCE_LENGTH;
      const ivOuter = buf.subarray(offset, offset + IV_LENGTH);
      offset += IV_LENGTH;
      const outerTag = buf.subarray(offset, offset + AUTH_TAG_LENGTH);
      offset += AUTH_TAG_LENGTH;
      const outerCiphertext = buf.subarray(offset);

      const fileAad = isLegacyMagic
        ? `looking-glass-file-v2:${keyMode}`
        : `scry-file-v2:${keyMode}`;

      plain = cascadeDecryptRaw(
        derivedKey,
        { cascadeSalt, ivInner, arxNonce, ivOuter, outerTag, outerCiphertext },
        fileAad
      );
    } else {
      const iv = buf.subarray(offset, offset + IV_LENGTH);
      offset += IV_LENGTH;
      const authTag = buf.subarray(offset, offset + AUTH_TAG_LENGTH);
      offset += AUTH_TAG_LENGTH;
      const ciphertext = buf.subarray(offset);

      const fileAad = isLegacyMagic
        ? `looking-glass-file-v1:${keyMode}`
        : `scry-file-v1:${keyMode}`;

      const decipher = crypto.createDecipheriv('aes-256-gcm', derivedKey, iv);
      decipher.setAAD(Buffer.from(fileAad, 'utf8'));
      decipher.setAuthTag(authTag);
      plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    }

    if (plain.length < 4) throw new Error('Invalid decrypted payload.');
    const metaLen = plain.readUInt32BE(0);
    if (plain.length < 4 + metaLen) throw new Error('Invalid decrypted metadata.');
    const meta = JSON.parse(plain.subarray(4, 4 + metaLen).toString('utf8')) as {
      originalName?: string;
    };
    const fileBytes = Buffer.from(plain.subarray(4 + metaLen));
    return {
      originalName: meta.originalName || 'decrypted-file',
      fileBytes,
    };
  } finally {
    zeroBuffer(derivedKey);
    zeroBuffer(plain);
  }
}
