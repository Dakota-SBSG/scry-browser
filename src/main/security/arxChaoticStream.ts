import crypto from 'node:crypto';

/**
 * SCRY ARX-512 Chaotic Dynamic Stream Mixer
 *
 * Pure 32-bit unsigned fixed-point integer state machine (zero floating-point math):
 *  - 4x4 matrix of 32-bit unsigned integers (512-bit internal state), inspired by ChaCha20
 *  - Key-dependent dynamic rotation schedules derived via SHA-256 per record
 *  - 20-round ARX quarter-round permutation interleaved with Klimov-Shamir single-cycle
 *    integer quadratic T-function chaotic perturbation: x -> x + (x^2 | 5) mod 2^32
 *  - Byte-level ciphertext-autokey feedback mutating the chaotic accumulator on every byte
 *  - Block-level 64-bit counter tick + ciphertext-fold injection mutating the 4x4 matrix
 *    on every 64-byte block processed
 *  - Explicit zeroization of all state, working matrices, and keystream buffers in finally
 */

export const ARX_KEY_LENGTH = 32;
export const ARX_NONCE_LENGTH = 16;

// Domain constants ("scry", "eye!", "arx5", "12v2")
const BASE_CONST_0 = 0x73637279;
const BASE_CONST_1 = 0x65796521;
const BASE_CONST_2 = 0x61727835;
const BASE_CONST_3 = 0x31327632;

// High-diffusion rotation banks (key-selected per message/record)
const ROT_BANK_1 = [16, 15, 17, 14] as const;
const ROT_BANK_2 = [12, 11, 13, 10] as const;
const ROT_BANK_3 = [8, 7, 9, 6] as const;
const ROT_BANK_4 = [7, 5, 11, 3] as const;

function rotl32(value: number, shift: number): number {
  return ((value << shift) | (value >>> (32 - shift))) >>> 0;
}

/**
 * Pure 32-bit integer chaotic map:
 * Combines Klimov-Shamir's provably single-cycle T-function (x -> x + (x^2 | 5) mod 2^32)
 * with SplitMix32 odd-constant avalanche. Bijective mod 2^32, zero floats, 100% deterministic.
 */
function integerChaos32(x: number, inject: number): number {
  let v = (x + ((Math.imul(x, x) | 5) >>> 0)) >>> 0;
  v = Math.imul((v ^ (v >>> 16)) >>> 0, 0x85ebca6b) >>> 0;
  v = (v ^ inject) >>> 0;
  v = Math.imul((v ^ (v >>> 13)) >>> 0, 0xc2b2ae35) >>> 0;
  return (v ^ (v >>> 16)) >>> 0;
}

function quarterRound(
  s: Uint32Array,
  a: number,
  b: number,
  c: number,
  d: number,
  r1: number,
  r2: number,
  r3: number,
  r4: number
): void {
  let va = s[a];
  let vb = s[b];
  let vc = s[c];
  let vd = s[d];

  va = (va + vb) >>> 0;
  vd = rotl32(vd ^ va, r1);
  vc = (vc + vd) >>> 0;
  vb = rotl32(vb ^ vc, r2);
  va = (va + vb) >>> 0;
  vd = rotl32(vd ^ va, r3);
  vc = (vc + vd) >>> 0;
  vb = rotl32(vb ^ vc, r4);

  s[a] = va;
  s[b] = vb;
  s[c] = vc;
  s[d] = vd;
}

function deriveDynamicRotations(key: Buffer, nonce: Buffer): Uint8Array {
  const digest = crypto
    .createHash('sha256')
    .update(key)
    .update(nonce)
    .update('SCRY-ARX512-ROT-v2')
    .digest();

  const rots = new Uint8Array(8);
  // Column quarter-round dynamic rotations
  rots[0] = ROT_BANK_1[digest[0] & 3];
  rots[1] = ROT_BANK_2[digest[1] & 3];
  rots[2] = ROT_BANK_3[digest[2] & 3];
  rots[3] = ROT_BANK_4[digest[3] & 3];
  // Diagonal quarter-round dynamic rotations
  rots[4] = ROT_BANK_1[digest[4] & 3];
  rots[5] = ROT_BANK_2[digest[5] & 3];
  rots[6] = ROT_BANK_3[digest[6] & 3];
  rots[7] = ROT_BANK_4[digest[7] & 3];

  digest.fill(0);
  return rots;
}

function permuteArxBlock(
  state: Uint32Array,
  working: Uint32Array,
  rots: Uint8Array,
  chaosSalt: number
): void {
  for (let i = 0; i < 16; i++) {
    working[i] = state[i];
  }

  const r0 = rots[0];
  const r1 = rots[1];
  const r2 = rots[2];
  const r3 = rots[3];
  const r4 = rots[4];
  const r5 = rots[5];
  const r6 = rots[6];
  const r7 = rots[7];

  let salt = chaosSalt >>> 0;

  // 10 double-rounds (= 20 ARX quarter-round layers) + nonlinear integer chaotic map ticks
  for (let round = 0; round < 10; round++) {
    // 4 Column quarter-rounds
    quarterRound(working, 0, 4, 8, 12, r0, r1, r2, r3);
    quarterRound(working, 1, 5, 9, 13, r0, r1, r2, r3);
    quarterRound(working, 2, 6, 10, 14, r0, r1, r2, r3);
    quarterRound(working, 3, 7, 11, 15, r0, r1, r2, r3);

    // 4 Diagonal quarter-rounds
    quarterRound(working, 0, 5, 10, 15, r4, r5, r6, r7);
    quarterRound(working, 1, 6, 11, 12, r4, r5, r6, r7);
    quarterRound(working, 2, 7, 8, 13, r4, r5, r6, r7);
    quarterRound(working, 3, 4, 9, 14, r4, r5, r6, r7);

    // Interleaved integer chaotic perturbation on the matrix diagonal
    if (round === 2 || round === 5 || round === 8) {
      salt = integerChaos32(salt ^ Math.imul(round + 1, 0x9e3779b1), working[12] ^ working[13]);
      working[0] = (working[0] ^ integerChaos32(working[0], salt)) >>> 0;
      working[5] = (working[5] ^ integerChaos32(working[5], rotl32(salt, 7))) >>> 0;
      working[10] = (working[10] ^ integerChaos32(working[10], rotl32(salt, 15))) >>> 0;
      working[15] = (working[15] ^ integerChaos32(working[15], rotl32(salt, 23))) >>> 0;
    }
  }

  // Feed-forward addition (non-invertible block output, identical principle to ChaCha20)
  for (let i = 0; i < 16; i++) {
    working[i] = (working[i] + state[i]) >>> 0;
  }
}

function arx512Transform(
  key: Buffer,
  nonce: Buffer,
  input: Buffer,
  aad: Buffer,
  mode: 'encrypt' | 'decrypt'
): Buffer {
  if (key.length !== ARX_KEY_LENGTH) {
    throw new Error(`ARX-512 requires a ${ARX_KEY_LENGTH}-byte key.`);
  }
  if (nonce.length !== ARX_NONCE_LENGTH) {
    throw new Error(`ARX-512 requires a ${ARX_NONCE_LENGTH}-byte nonce.`);
  }

  const state = new Uint32Array(16);
  const working = new Uint32Array(16);
  const ksBytes = new Uint8Array(64);
  const rots = deriveDynamicRotations(key, nonce);

  const constDigest = crypto
    .createHash('sha256')
    .update(key)
    .update('SCRY-ARX512-CONST-v2')
    .digest();
  const aadDigest = crypto
    .createHash('sha256')
    .update(nonce)
    .update(aad)
    .update('SCRY-ARX512-AAD-v2')
    .digest();

  try {
    // Row 0: Key-bound domain constants
    state[0] = (BASE_CONST_0 ^ constDigest.readUInt32LE(0)) >>> 0;
    state[1] = (BASE_CONST_1 ^ constDigest.readUInt32LE(4)) >>> 0;
    state[2] = (BASE_CONST_2 ^ constDigest.readUInt32LE(8)) >>> 0;
    state[3] = (BASE_CONST_3 ^ constDigest.readUInt32LE(12)) >>> 0;

    // Row 1 & Row 2: 256-bit subkey (8 x uint32 LE)
    for (let i = 0; i < 8; i++) {
      state[4 + i] = key.readUInt32LE(i * 4);
    }

    // Row 3: 64-bit block counter + 128-bit nonce mixed with AAD digest
    state[12] = (nonce.readUInt32LE(0) ^ aadDigest.readUInt32LE(0)) >>> 0;
    state[13] = (nonce.readUInt32LE(4) ^ aadDigest.readUInt32LE(4)) >>> 0;
    state[14] = (nonce.readUInt32LE(8) ^ aadDigest.readUInt32LE(8)) >>> 0;
    state[15] = (nonce.readUInt32LE(12) ^ aadDigest.readUInt32LE(12)) >>> 0;

    // Bind remaining AAD digest into diagonal for full context domain separation
    state[0] = (state[0] ^ aadDigest.readUInt32LE(16)) >>> 0;
    state[5] = (state[5] ^ aadDigest.readUInt32LE(20)) >>> 0;
    state[10] = (state[10] ^ aadDigest.readUInt32LE(24)) >>> 0;

    // Running per-byte chaotic feedback register (32-bit unsigned integer)
    let runningFb = (constDigest.readUInt32LE(16) ^ aadDigest.readUInt32LE(28)) >>> 0;

    const output = Buffer.allocUnsafe(input.length);
    const totalLen = input.length;

    for (let offset = 0; offset < totalLen; offset += 64) {
      permuteArxBlock(state, working, rots, runningFb);

      // Serialize 16 x uint32 LE working words into 64 keystream bytes
      for (let w = 0; w < 16; w++) {
        const word = working[w];
        const base = w * 4;
        ksBytes[base] = word & 0xff;
        ksBytes[base + 1] = (word >>> 8) & 0xff;
        ksBytes[base + 2] = (word >>> 16) & 0xff;
        ksBytes[base + 3] = (word >>> 24) & 0xff;
      }

      const blockLen = Math.min(64, totalLen - offset);
      let fold0 = 0x243f6a88;
      let fold1 = 0x85a308d3;
      let fold2 = 0x13198a2e;
      let fold3 = 0x03707344;

      for (let j = 0; j < blockLen; j++) {
        const fbByte = (runningFb >>> ((j & 3) * 8)) & 0xff;
        const streamByte = (ksBytes[j] ^ fbByte) & 0xff;
        const inByte = input[offset + j];

        let cipherByte: number;
        if (mode === 'encrypt') {
          cipherByte = (inByte ^ streamByte) & 0xff;
          output[offset + j] = cipherByte;
        } else {
          cipherByte = inByte;
          output[offset + j] = (inByte ^ streamByte) & 0xff;
        }

        // Per-byte dynamic integer chaotic feedback mutation (depends strictly on ciphertext byte)
        const stepped = (runningFb ^ Math.imul((cipherByte + 1) >>> 0, 0x9e3779b1)) >>> 0;
        runningFb = rotl32(
          (stepped + ((Math.imul(stepped, stepped) | 5) >>> 0)) >>> 0,
          (cipherByte & 7) + 1
        );

        // Fold ciphertext bytes into 128-bit block accumulator
        const lane = j & 3;
        if (lane === 0) {
          fold0 = rotl32((fold0 + Math.imul((cipherByte + 1) >>> 0, 0x45d9f3b)) >>> 0, 5);
        } else if (lane === 1) {
          fold1 = rotl32((fold1 ^ Math.imul((cipherByte + 0x101) >>> 0, 0x27d4eb2d)) >>> 0, 9);
        } else if (lane === 2) {
          fold2 = rotl32((fold2 + Math.imul((cipherByte ^ 0xa5) >>> 0, 0x165667b1)) >>> 0, 13);
        } else {
          fold3 = rotl32((fold3 ^ Math.imul((cipherByte + 0x55) >>> 0, 0x9e3779b9)) >>> 0, 17);
        }
      }

      // Per-block 512-bit state mutation: monotonic 64-bit counter tick + chaotic feedback fold
      const nextCounterLow = (state[12] + 1) >>> 0;
      state[12] = nextCounterLow;
      if (nextCounterLow === 0) {
        state[13] = (state[13] + 1) >>> 0;
      }
      state[14] = (state[14] ^ runningFb ^ fold0) >>> 0;
      state[15] = (state[15] + fold1) >>> 0;
      state[0] = (state[0] + rotl32(fold2 ^ runningFb, 11)) >>> 0;
      state[3] = (state[3] ^ rotl32(fold3 + state[12], 19)) >>> 0;
    }

    return output;
  } finally {
    state.fill(0);
    working.fill(0);
    ksBytes.fill(0);
    rots.fill(0);
    constDigest.fill(0);
    aadDigest.fill(0);
  }
}

export function arx512Encrypt(
  key: Buffer,
  nonce: Buffer,
  plaintext: Buffer,
  aad: string | Buffer
): Buffer {
  const aadBuf = typeof aad === 'string' ? Buffer.from(aad, 'utf8') : aad;
  return arx512Transform(key, nonce, plaintext, aadBuf, 'encrypt');
}

export function arx512Decrypt(
  key: Buffer,
  nonce: Buffer,
  ciphertext: Buffer,
  aad: string | Buffer
): Buffer {
  const aadBuf = typeof aad === 'string' ? Buffer.from(aad, 'utf8') : aad;
  return arx512Transform(key, nonce, ciphertext, aadBuf, 'decrypt');
}

/**
 * In-Memory Master Key Shield:
 * Keeps the 256-bit vault master key masked in RAM using an ephemeral ARX-512 stream,
 * rotating the mask nonce on every unmask operation so the heap footprint is a moving target,
 * and zeroing transient buffers immediately after use.
 */
export class ProtectedKeySlot {
  private maskedKey: Buffer | null = null;
  private maskSeed: Buffer | null = null;
  private maskNonce: Buffer | null = null;
  private rotationCounter = 0;

  isSet(): boolean {
    return this.maskedKey !== null && this.maskSeed !== null && this.maskNonce !== null;
  }

  getRotationCount(): number {
    return this.rotationCounter;
  }

  /**
   * Takes ownership of rawKey bytes, masks them under an ephemeral ARX-512 stream,
   * and zeroes the caller's rawKey buffer immediately.
   */
  setAndZero(rawKey: Buffer): void {
    this.clear();
    const seed = crypto.randomBytes(ARX_KEY_LENGTH);
    const nonce = crypto.randomBytes(ARX_NONCE_LENGTH);
    try {
      this.maskedKey = arx512Encrypt(seed, nonce, rawKey, 'scry-ram-key-shield');
      this.maskSeed = seed;
      this.maskNonce = nonce;
      this.rotationCounter += 1;
    } finally {
      rawKey.fill(0);
    }
  }

  private unmaskAndRotate(): Buffer {
    if (!this.maskedKey || !this.maskSeed || !this.maskNonce) {
      throw new Error('ProtectedKeySlot is empty.');
    }
    const plain = arx512Decrypt(
      this.maskSeed,
      this.maskNonce,
      this.maskedKey,
      'scry-ram-key-shield'
    );
    // Rotate RAM mask with fresh random seed + nonce on every read
    const nextSeed = crypto.randomBytes(ARX_KEY_LENGTH);
    const nextNonce = crypto.randomBytes(ARX_NONCE_LENGTH);
    const nextMasked = arx512Encrypt(nextSeed, nextNonce, plain, 'scry-ram-key-shield');

    this.maskedKey.fill(0);
    this.maskSeed.fill(0);
    this.maskNonce.fill(0);

    this.maskedKey = nextMasked;
    this.maskSeed = nextSeed;
    this.maskNonce = nextNonce;
    this.rotationCounter += 1;

    return plain;
  }

  withKey<T>(fn: (rawKey: Buffer) => T): T {
    const plain = this.unmaskAndRotate();
    try {
      return fn(plain);
    } finally {
      plain.fill(0);
    }
  }

  async withKeyAsync<T>(fn: (rawKey: Buffer) => Promise<T>): Promise<T> {
    const plain = this.unmaskAndRotate();
    try {
      return await fn(plain);
    } finally {
      plain.fill(0);
    }
  }

  clear(): void {
    if (this.maskedKey) {
      this.maskedKey.fill(0);
      this.maskedKey = null;
    }
    if (this.maskSeed) {
      this.maskSeed.fill(0);
      this.maskSeed = null;
    }
    if (this.maskNonce) {
      this.maskNonce.fill(0);
      this.maskNonce = null;
    }
  }
}
