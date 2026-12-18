import crypto from 'node:crypto';

// Fixed 26-byte X.509 SPKI DER prefix for uncompressed EC P-256 (prime256v1) public keys
const P256_SPKI_PREFIX = Buffer.from(
  '3059301306072a8648ce3d020106082a8648ce3d030107034200',
  'hex'
);

export interface ParsedAttestedAuthData {
  rpIdHash: Buffer;
  flags: number;
  userPresent: boolean;
  userVerified: boolean;
  signCount: number;
  aaguid: Buffer;
  credentialId: Buffer;
  cosePublicKeyBytes: Buffer;
  publicKeySpkiDer: Buffer;
  coseAlg: number;
}

export interface ParsedAssertionAuthData {
  rpIdHash: Buffer;
  flags: number;
  userPresent: boolean;
  userVerified: boolean;
  signCount: number;
}

// Minimal, zero-dependency RFC 8949 CBOR decoder sufficient for COSE public keys
interface CborReadResult {
  value: unknown;
  nextOffset: number;
}

function readCborItem(buf: Buffer, offset: number): CborReadResult {
  if (offset >= buf.length) throw new Error('Unexpected end of CBOR buffer');
  const initial = buf[offset];
  const major = initial >> 5;
  const additional = initial & 0x1f;
  let pos = offset + 1;

  const readUint = (ai: number): number => {
    if (ai < 24) return ai;
    if (ai === 24) {
      if (pos + 1 > buf.length) throw new Error('CBOR truncated uint8');
      const v = buf[pos];
      pos += 1;
      return v;
    }
    if (ai === 25) {
      if (pos + 2 > buf.length) throw new Error('CBOR truncated uint16');
      const v = buf.readUInt16BE(pos);
      pos += 2;
      return v;
    }
    if (ai === 26) {
      if (pos + 4 > buf.length) throw new Error('CBOR truncated uint32');
      const v = buf.readUInt32BE(pos);
      pos += 4;
      return v;
    }
    throw new Error(`Unsupported CBOR additional info: ${ai}`);
  };

  if (major === 0) {
    return { value: readUint(additional), nextOffset: pos };
  }
  if (major === 1) {
    return { value: -1 - readUint(additional), nextOffset: pos };
  }
  if (major === 2) {
    const len = readUint(additional);
    if (pos + len > buf.length) throw new Error('CBOR truncated byte string');
    const slice = Buffer.from(buf.subarray(pos, pos + len));
    return { value: slice, nextOffset: pos + len };
  }
  if (major === 3) {
    const len = readUint(additional);
    if (pos + len > buf.length) throw new Error('CBOR truncated text string');
    const str = buf.subarray(pos, pos + len).toString('utf8');
    return { value: str, nextOffset: pos + len };
  }
  if (major === 4) {
    const count = readUint(additional);
    const arr: unknown[] = [];
    for (let i = 0; i < count; i++) {
      const item = readCborItem(buf, pos);
      arr.push(item.value);
      pos = item.nextOffset;
    }
    return { value: arr, nextOffset: pos };
  }
  if (major === 5) {
    const count = readUint(additional);
    const map = new Map<unknown, unknown>();
    for (let i = 0; i < count; i++) {
      const k = readCborItem(buf, pos);
      pos = k.nextOffset;
      const v = readCborItem(buf, pos);
      pos = v.nextOffset;
      map.set(k.value, v.value);
    }
    return { value: map, nextOffset: pos };
  }

  throw new Error(`Unsupported CBOR major type: ${major}`);
}

export function coseKeyToSpkiDer(coseBytes: Buffer): { spkiDer: Buffer; alg: number } {
  const { value } = readCborItem(coseBytes, 0);
  if (!(value instanceof Map)) {
    throw new Error('COSE public key is not a CBOR map.');
  }

  const kty = value.get(1);
  const alg = value.get(3);

  // EC2 key (kty === 2), P-256 curve (crv === 1), ES256 (alg === -7)
  if (kty === 2) {
    const crv = value.get(-1);
    const x = value.get(-2);
    const y = value.get(-3);
    if (crv !== 1 || !Buffer.isBuffer(x) || !Buffer.isBuffer(y) || x.length !== 32 || y.length !== 32) {
      throw new Error('Only EC P-256 (ES256) COSE EC2 keys are supported.');
    }
    const uncompressedPoint = Buffer.concat([Buffer.from([0x04]), x, y]);
    const spkiDer = Buffer.concat([P256_SPKI_PREFIX, uncompressedPoint]);
    return { spkiDer, alg: typeof alg === 'number' ? alg : -7 };
  }

  // RSA key (kty === 3), RS256 (alg === -257)
  if (kty === 3) {
    const n = value.get(-1);
    const e = value.get(-2);
    if (!Buffer.isBuffer(n) || !Buffer.isBuffer(e)) {
      throw new Error('Invalid COSE RSA key parameters.');
    }
    const keyObj = crypto.createPublicKey({
      key: {
        kty: 'RSA',
        n: n.toString('base64url'),
        e: e.toString('base64url'),
      },
      format: 'jwk',
    });
    const spkiDer = keyObj.export({ type: 'spki', format: 'der' }) as Buffer;
    return { spkiDer, alg: typeof alg === 'number' ? alg : -257 };
  }

  throw new Error(`Unsupported COSE key type: ${String(kty)}`);
}

export function parseAttestedAuthData(authData: Buffer): ParsedAttestedAuthData {
  // WebAuthn authData layout:
  // [0..31]  rpIdHash (32B)
  // [32]     flags (1B) -> bit 0 = UP, bit 2 = UV, bit 6 = AT (attestedCredentialData)
  // [33..36] signCount (4B BE)
  // [37..52] aaguid (16B)
  // [53..54] credentialIdLength (2B BE)
  // [55..55+L-1] credentialId
  // [55+L..] credentialPublicKey (CBOR COSE)
  if (authData.length < 55) {
    throw new Error('Authenticator data is too short for attested credential.');
  }

  const rpIdHash = Buffer.from(authData.subarray(0, 32));
  const flags = authData[32];
  const hasAttestedCred = (flags & 0x40) !== 0;
  if (!hasAttestedCred) {
    throw new Error('Authenticator data missing AT (attested credential) flag.');
  }

  const signCount = authData.readUInt32BE(33);
  const aaguid = Buffer.from(authData.subarray(37, 53));
  const credIdLen = authData.readUInt16BE(53);
  if (authData.length < 55 + credIdLen + 4) {
    throw new Error('Truncated credential ID or public key in authData.');
  }

  const credentialId = Buffer.from(authData.subarray(55, 55 + credIdLen));
  const coseSlice = authData.subarray(55 + credIdLen);
  const parsedCbor = readCborItem(coseSlice, 0);
  const cosePublicKeyBytes = Buffer.from(coseSlice.subarray(0, parsedCbor.nextOffset));
  const { spkiDer, alg } = coseKeyToSpkiDer(cosePublicKeyBytes);

  return {
    rpIdHash,
    flags,
    userPresent: (flags & 0x01) !== 0,
    userVerified: (flags & 0x04) !== 0,
    signCount,
    aaguid,
    credentialId,
    cosePublicKeyBytes,
    publicKeySpkiDer: spkiDer,
    coseAlg: alg,
  };
}

export function parseAssertionAuthData(authData: Buffer): ParsedAssertionAuthData {
  if (authData.length < 37) {
    throw new Error('Assertion authenticator data is too short.');
  }
  const rpIdHash = Buffer.from(authData.subarray(0, 32));
  const flags = authData[32];
  const signCount = authData.readUInt32BE(33);
  return {
    rpIdHash,
    flags,
    userPresent: (flags & 0x01) !== 0,
    userVerified: (flags & 0x04) !== 0,
    signCount,
  };
}

export function verifyWebAuthnAssertion(input: {
  rpId: string;
  expectedChallenge: Buffer;
  clientDataJson: Buffer;
  authenticatorData: Buffer;
  signature: Buffer;
  publicKeySpkiDer: Buffer;
}): { ok: true; signCount: number } | { ok: false; error: string } {
  try {
    // 1. Verify clientDataJSON challenge & type
    const clientData = JSON.parse(input.clientDataJson.toString('utf8')) as {
      type?: string;
      challenge?: string;
    };
    if (clientData.type !== 'webauthn.get') {
      return { ok: false, error: 'Invalid WebAuthn clientData type.' };
    }
    if (clientData.challenge !== input.expectedChallenge.toString('base64url')) {
      return { ok: false, error: 'WebAuthn challenge mismatch.' };
    }

    // 2. Verify rpIdHash & User Present (UP) physical touch flag
    const parsed = parseAssertionAuthData(input.authenticatorData);
    const expectedRpHash = crypto.createHash('sha256').update(input.rpId, 'utf8').digest();
    if (!crypto.timingSafeEqual(parsed.rpIdHash, expectedRpHash)) {
      return { ok: false, error: 'WebAuthn RP ID hash mismatch.' };
    }
    if (!parsed.userPresent) {
      return { ok: false, error: 'Security key physical touch (UP) was not confirmed.' };
    }

    // 3. Verify cryptographic signature over authData || SHA-256(clientDataJSON)
    const clientDataHash = crypto.createHash('sha256').update(input.clientDataJson).digest();
    const signedPayload = Buffer.concat([input.authenticatorData, clientDataHash]);
    const publicKey = crypto.createPublicKey({
      key: input.publicKeySpkiDer,
      format: 'der',
      type: 'spki',
    });

    const valid = crypto.verify('sha256', signedPayload, publicKey, input.signature);
    if (!valid) {
      return { ok: false, error: 'Hardware security key signature verification failed.' };
    }

    return { ok: true, signCount: parsed.signCount };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'WebAuthn verification error.',
    };
  }
}
