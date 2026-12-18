import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const mainJsPath = path.join(rootDir, 'dist', 'main', 'index.cjs');
const mainBytecodePath = path.join(rootDir, 'dist', 'main', 'main.scrybc');
const electronDistDir = path.join(rootDir, 'node_modules', 'electron', 'dist');
const electronBin = path.join(
  electronDistDir,
  process.platform === 'win32' ? 'electron.exe' : 'electron'
);

if (!fs.existsSync(mainJsPath)) {
  console.error(`[compile-bytecode] Missing main bundle: ${mainJsPath}`);
  process.exit(1);
}
if (!fs.existsSync(electronBin)) {
  console.error(`[compile-bytecode] Missing Electron binary for matching V8 bytecode: ${electronBin}`);
  process.exit(1);
}

// Pure 32-bit unsigned integer ARX-512 chaotic stream scrambler
const ROT_1 = [16, 15, 17, 14];
const ROT_2 = [12, 11, 13, 10];
const ROT_3 = [8, 7, 9, 6];
const ROT_4 = [7, 5, 11, 3];

function rotl32(v, r) {
  return ((v << r) | (v >>> (32 - r))) >>> 0;
}

function chaos32(x, k) {
  let v = (x + ((Math.imul(x, x) | 5) >>> 0)) >>> 0;
  v = Math.imul((v ^ (v >>> 16)) >>> 0, 0x85ebca6b) >>> 0;
  v = (v ^ k) >>> 0;
  v = Math.imul((v ^ (v >>> 13)) >>> 0, 0xc2b2ae35) >>> 0;
  return (v ^ (v >>> 16)) >>> 0;
}

function qr(s, a, b, c, d, r1, r2, r3, r4) {
  let va = s[a], vb = s[b], vc = s[c], vd = s[d];
  va = (va + vb) >>> 0; vd = rotl32(vd ^ va, r1);
  vc = (vc + vd) >>> 0; vb = rotl32(vb ^ vc, r2);
  va = (va + vb) >>> 0; vd = rotl32(vd ^ va, r3);
  vc = (vc + vd) >>> 0; vb = rotl32(vb ^ vc, r4);
  s[a] = va; s[b] = vb; s[c] = vc; s[d] = vd;
}

function arxScramble(key, nonce, input) {
  const rd = crypto.createHash('sha256').update(key).update(nonce).update('SCRY-BC-ROT').digest();
  const rots = [
    ROT_1[rd[0] & 3], ROT_2[rd[1] & 3], ROT_3[rd[2] & 3], ROT_4[rd[3] & 3],
    ROT_1[rd[4] & 3], ROT_2[rd[5] & 3], ROT_3[rd[6] & 3], ROT_4[rd[7] & 3],
  ];
  const cd = crypto.createHash('sha256').update(key).update('SCRY-BC-CONST').digest();
  const state = new Uint32Array(16);
  const work = new Uint32Array(16);
  const ks = new Uint8Array(64);
  state[0] = (0x73637279 ^ cd.readUInt32LE(0)) >>> 0;
  state[1] = (0x65796521 ^ cd.readUInt32LE(4)) >>> 0;
  state[2] = (0x61727835 ^ cd.readUInt32LE(8)) >>> 0;
  state[3] = (0x62637632 ^ cd.readUInt32LE(12)) >>> 0;
  for (let i = 0; i < 8; i++) state[4 + i] = key.readUInt32LE(i * 4);
  for (let i = 0; i < 4; i++) state[12 + i] = nonce.readUInt32LE(i * 4);

  let fb = cd.readUInt32LE(16) >>> 0;
  const out = Buffer.allocUnsafe(input.length);
  for (let off = 0; off < input.length; off += 64) {
    for (let i = 0; i < 16; i++) work[i] = state[i];
    let salt = fb;
    for (let r = 0; r < 10; r++) {
      qr(work, 0, 4, 8, 12, rots[0], rots[1], rots[2], rots[3]);
      qr(work, 1, 5, 9, 13, rots[0], rots[1], rots[2], rots[3]);
      qr(work, 2, 6, 10, 14, rots[0], rots[1], rots[2], rots[3]);
      qr(work, 3, 7, 11, 15, rots[0], rots[1], rots[2], rots[3]);
      qr(work, 0, 5, 10, 15, rots[4], rots[5], rots[6], rots[7]);
      qr(work, 1, 6, 11, 12, rots[4], rots[5], rots[6], rots[7]);
      qr(work, 2, 7, 8, 13, rots[4], rots[5], rots[6], rots[7]);
      qr(work, 3, 4, 9, 14, rots[4], rots[5], rots[6], rots[7]);
      if (r === 2 || r === 5 || r === 8) {
        salt = chaos32(salt ^ Math.imul(r + 1, 0x9e3779b1), work[12] ^ work[13]);
        work[0] = (work[0] ^ chaos32(work[0], salt)) >>> 0;
        work[5] = (work[5] ^ chaos32(work[5], rotl32(salt, 7))) >>> 0;
        work[10] = (work[10] ^ chaos32(work[10], rotl32(salt, 15))) >>> 0;
        work[15] = (work[15] ^ chaos32(work[15], rotl32(salt, 23))) >>> 0;
      }
    }
    for (let i = 0; i < 16; i++) work[i] = (work[i] + state[i]) >>> 0;
    for (let w = 0; w < 16; w++) {
      const val = work[w];
      ks[w * 4] = val & 0xff;
      ks[w * 4 + 1] = (val >>> 8) & 0xff;
      ks[w * 4 + 2] = (val >>> 16) & 0xff;
      ks[w * 4 + 3] = (val >>> 24) & 0xff;
    }
    const n = Math.min(64, input.length - off);
    let f0 = 0x243f6a88, f1 = 0x85a308d3;
    for (let j = 0; j < n; j++) {
      const mask = (ks[j] ^ ((fb >>> ((j & 3) * 8)) & 0xff)) & 0xff;
      const c = (input[off + j] ^ mask) & 0xff;
      out[off + j] = c;
      const st = (fb ^ Math.imul((c + 1) >>> 0, 0x9e3779b1)) >>> 0;
      fb = rotl32((st + ((Math.imul(st, st) | 5) >>> 0)) >>> 0, (c & 7) + 1);
      if ((j & 1) === 0) f0 = rotl32((f0 + Math.imul((c + 1) >>> 0, 0x45d9f3b)) >>> 0, 5);
      else f1 = rotl32((f1 ^ Math.imul((c + 0x101) >>> 0, 0x27d4eb2d)) >>> 0, 9);
    }
    state[12] = (state[12] + 1) >>> 0;
    if (state[12] === 0) state[13] = (state[13] + 1) >>> 0;
    state[14] = (state[14] ^ fb ^ f0) >>> 0;
    state[15] = (state[15] + f1) >>> 0;
  }
  state.fill(0); work.fill(0); ks.fill(0);
  return out;
}

// Step 1: Compile dist/main/index.cjs to native V8 bytecode using the exact bundled Electron binary
const tmpCompiler = path.join(os.tmpdir(), `scry-v8c-${process.pid}-${Date.now()}.cjs`);
const tmpOutBin = path.join(os.tmpdir(), `scry-v8c-${process.pid}-${Date.now()}.bin`);
const tmpMetaJson = path.join(os.tmpdir(), `scry-v8c-${process.pid}-${Date.now()}.json`);

const compilerScript = `
const fs = require('fs');
const vm = require('vm');
const v8 = require('v8');
const Module = require('module');
v8.setFlagsFromString('--no-lazy');
v8.setFlagsFromString('--no-flush-bytecode');
const src = fs.readFileSync(process.argv[2], 'utf8');
const wrapped = Module.wrap(src);
const script = new vm.Script(wrapped, { filename: 'scry-core.cjs' });
const cachedData = script.createCachedData();
if (!cachedData || cachedData.length < 64) {
  throw new Error('Failed to produce V8 cached bytecode');
}
const verify = new vm.Script(' '.repeat(wrapped.length), {
  filename: 'scry-core.cjs',
  cachedData,
});
if (verify.cachedDataRejected) {
  throw new Error('Produced V8 bytecode was immediately rejected on self-check');
}
fs.writeFileSync(process.argv[3], cachedData);
fs.writeFileSync(process.argv[4], JSON.stringify({
  wrappedLen: wrapped.length,
  bytecodeLen: cachedData.length,
}));
`;

try {
  fs.writeFileSync(tmpCompiler, compilerScript, 'utf8');
  execFileSync(electronBin, [tmpCompiler, mainJsPath, tmpOutBin, tmpMetaJson], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    stdio: 'pipe',
  });

  const rawBytecode = fs.readFileSync(tmpOutBin);
  const meta = JSON.parse(fs.readFileSync(tmpMetaJson, 'utf8'));

  // Step 2: Scramble compiled V8 bytecode with fresh per-build ARX-512 key + nonce + SHA-256 tag
  const buildKey = crypto.randomBytes(32);
  const buildNonce = crypto.randomBytes(16);
  const bcHash = crypto.createHash('sha256').update(rawBytecode).digest();
  const scrambled = arxScramble(buildKey, buildNonce, rawBytecode);

  // Format: [4B 'SCBC'][4B wrappedLenLE][16B nonce][32B sha256][scrambled V8 bytecode]
  const header = Buffer.alloc(4 + 4 + 16 + 32);
  header.write('SCBC', 0, 'ascii');
  header.writeUInt32LE(meta.wrappedLen, 4);
  buildNonce.copy(header, 8);
  bcHash.copy(header, 24);
  fs.writeFileSync(mainBytecodePath, Buffer.concat([header, scrambled]));

  // Step 3: Split the 32-byte build key into two XOR shares stored as integer arrays in the minified loader
  const maskShare = crypto.randomBytes(32);
  const shareA = [];
  const shareB = [];
  for (let i = 0; i < 8; i++) {
    const kWord = buildKey.readUInt32LE(i * 4);
    const mWord = maskShare.readUInt32LE(i * 4);
    shareA.push((kWord ^ mWord) >>> 0);
    shareB.push(mWord >>> 0);
  }

  const loaderSource = `
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const v8 = require('node:v8');
const crypto = require('node:crypto');

v8.setFlagsFromString('--no-lazy');
v8.setFlagsFromString('--no-flush-bytecode');

const R1 = [16, 15, 17, 14];
const R2 = [12, 11, 13, 10];
const R3 = [8, 7, 9, 6];
const R4 = [7, 5, 11, 3];
const SA = ${JSON.stringify(shareA)};
const SB = ${JSON.stringify(shareB)};

function rotl(v, r) { return ((v << r) | (v >>> (32 - r))) >>> 0; }
function ch(x, k) {
  let v = (x + ((Math.imul(x, x) | 5) >>> 0)) >>> 0;
  v = Math.imul((v ^ (v >>> 16)) >>> 0, 0x85ebca6b) >>> 0;
  v = (v ^ k) >>> 0;
  v = Math.imul((v ^ (v >>> 13)) >>> 0, 0xc2b2ae35) >>> 0;
  return (v ^ (v >>> 16)) >>> 0;
}
function qr(s, a, b, c, d, r1, r2, r3, r4) {
  let va = s[a], vb = s[b], vc = s[c], vd = s[d];
  va = (va + vb) >>> 0; vd = rotl(vd ^ va, r1);
  vc = (vc + vd) >>> 0; vb = rotl(vb ^ vc, r2);
  va = (va + vb) >>> 0; vd = rotl(vd ^ va, r3);
  vc = (vc + vd) >>> 0; vb = rotl(vb ^ vc, r4);
  s[a] = va; s[b] = vb; s[c] = vc; s[d] = vd;
}
function unmix(key, nonce, input) {
  const rd = crypto.createHash('sha256').update(key).update(nonce).update('SCRY-BC-ROT').digest();
  const rots = [
    R1[rd[0] & 3], R2[rd[1] & 3], R3[rd[2] & 3], R4[rd[3] & 3],
    R1[rd[4] & 3], R2[rd[5] & 3], R3[rd[6] & 3], R4[rd[7] & 3],
  ];
  const cd = crypto.createHash('sha256').update(key).update('SCRY-BC-CONST').digest();
  const state = new Uint32Array(16);
  const work = new Uint32Array(16);
  const ks = new Uint8Array(64);
  state[0] = (0x73637279 ^ cd.readUInt32LE(0)) >>> 0;
  state[1] = (0x65796521 ^ cd.readUInt32LE(4)) >>> 0;
  state[2] = (0x61727835 ^ cd.readUInt32LE(8)) >>> 0;
  state[3] = (0x62637632 ^ cd.readUInt32LE(12)) >>> 0;
  for (let i = 0; i < 8; i++) state[4 + i] = key.readUInt32LE(i * 4);
  for (let i = 0; i < 4; i++) state[12 + i] = nonce.readUInt32LE(i * 4);
  let fb = cd.readUInt32LE(16) >>> 0;
  const out = Buffer.allocUnsafe(input.length);
  for (let off = 0; off < input.length; off += 64) {
    for (let i = 0; i < 16; i++) work[i] = state[i];
    let salt = fb;
    for (let r = 0; r < 10; r++) {
      qr(work, 0, 4, 8, 12, rots[0], rots[1], rots[2], rots[3]);
      qr(work, 1, 5, 9, 13, rots[0], rots[1], rots[2], rots[3]);
      qr(work, 2, 6, 10, 14, rots[0], rots[1], rots[2], rots[3]);
      qr(work, 3, 7, 11, 15, rots[0], rots[1], rots[2], rots[3]);
      qr(work, 0, 5, 10, 15, rots[4], rots[5], rots[6], rots[7]);
      qr(work, 1, 6, 11, 12, rots[4], rots[5], rots[6], rots[7]);
      qr(work, 2, 7, 8, 13, rots[4], rots[5], rots[6], rots[7]);
      qr(work, 3, 4, 9, 14, rots[4], rots[5], rots[6], rots[7]);
      if (r === 2 || r === 5 || r === 8) {
        salt = ch(salt ^ Math.imul(r + 1, 0x9e3779b1), work[12] ^ work[13]);
        work[0] = (work[0] ^ ch(work[0], salt)) >>> 0;
        work[5] = (work[5] ^ ch(work[5], rotl(salt, 7))) >>> 0;
        work[10] = (work[10] ^ ch(work[10], rotl(salt, 15))) >>> 0;
        work[15] = (work[15] ^ ch(work[15], rotl(salt, 23))) >>> 0;
      }
    }
    for (let i = 0; i < 16; i++) work[i] = (work[i] + state[i]) >>> 0;
    for (let w = 0; w < 16; w++) {
      const val = work[w];
      ks[w * 4] = val & 0xff;
      ks[w * 4 + 1] = (val >>> 8) & 0xff;
      ks[w * 4 + 2] = (val >>> 16) & 0xff;
      ks[w * 4 + 3] = (val >>> 24) & 0xff;
    }
    const n = Math.min(64, input.length - off);
    let f0 = 0x243f6a88, f1 = 0x85a308d3;
    for (let j = 0; j < n; j++) {
      const c = input[off + j];
      const mask = (ks[j] ^ ((fb >>> ((j & 3) * 8)) & 0xff)) & 0xff;
      out[off + j] = (c ^ mask) & 0xff;
      const st = (fb ^ Math.imul((c + 1) >>> 0, 0x9e3779b1)) >>> 0;
      fb = rotl((st + ((Math.imul(st, st) | 5) >>> 0)) >>> 0, (c & 7) + 1);
      if ((j & 1) === 0) f0 = rotl((f0 + Math.imul((c + 1) >>> 0, 0x45d9f3b)) >>> 0, 5);
      else f1 = rotl((f1 ^ Math.imul((c + 0x101) >>> 0, 0x27d4eb2d)) >>> 0, 9);
    }
    state[12] = (state[12] + 1) >>> 0;
    if (state[12] === 0) state[13] = (state[13] + 1) >>> 0;
    state[14] = (state[14] ^ fb ^ f0) >>> 0;
    state[15] = (state[15] + f1) >>> 0;
  }
  state.fill(0); work.fill(0); ks.fill(0);
  return out;
}

const raw = fs.readFileSync(path.join(__dirname, 'main.scrybc'));
if (raw.length < 56 || raw.toString('ascii', 0, 4) !== 'SCBC') {
  throw new Error('SCRY binary integrity check failed (header).');
}
const wrappedLen = raw.readUInt32LE(4);
const nonce = raw.subarray(8, 24);
const expectedHash = raw.subarray(24, 56);
const payload = raw.subarray(56);

const key = Buffer.alloc(32);
for (let i = 0; i < 8; i++) key.writeUInt32LE((SA[i] ^ SB[i]) >>> 0, i * 4);
const cachedData = unmix(key, nonce, payload);
key.fill(0);

const actualHash = crypto.createHash('sha256').update(cachedData).digest();
if (!crypto.timingSafeEqual(actualHash, expectedHash)) {
  cachedData.fill(0);
  throw new Error('SCRY bytecode integrity check failed.');
}

const script = new vm.Script(' '.repeat(wrappedLen), {
  filename: __filename,
  cachedData,
});
cachedData.fill(0);
if (script.cachedDataRejected) {
  throw new Error('SCRY V8 bytecode rejected by runtime.');
}
const fn = script.runInThisContext();
fn(exports, require, module, __filename, __dirname);
`;

  const tmpLoader = path.join(os.tmpdir(), `scry-loader-${process.pid}-${Date.now()}.cjs`);
  try {
    fs.writeFileSync(tmpLoader, loaderSource, 'utf8');
    await build({
      entryPoints: [tmpLoader],
      outfile: mainJsPath,
      bundle: false,
      platform: 'node',
      target: 'node22',
      format: 'cjs',
      minify: true,
      legalComments: 'none',
      sourcemap: false,
    });
  } finally {
    try { fs.unlinkSync(tmpLoader); } catch {}
  }

  console.log(
    `[compile-bytecode] Compiled SCRY main bundle -> ARX-512 scrambled V8 bytecode (${rawBytecode.length} bytes -> main.scrybc) + minified loader.`
  );
} finally {
  for (const p of [tmpCompiler, tmpOutBin, tmpMetaJson]) {
    try { fs.unlinkSync(p); } catch {}
  }
}
