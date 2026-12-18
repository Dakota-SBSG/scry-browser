import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);
const esbuild = require(path.join(rootDir, 'node_modules/esbuild'));

async function run() {
  const built = await esbuild.build({
    stdin: {
      contents: `
        export * from './src/shared/urlParser.ts';
        export * from './src/main/ipc/validators.ts';
        export { evaluateRequestBlock, matchBlockedDomain } from './src/main/privacy/adBlocker.ts';
        export { stripTrackingParams, trimCrossOriginReferer } from './src/main/privacy/urlSanitizer.ts';
        export { buildScryIdentity } from './src/main/privacy/browserIdentity.ts';
        export * from './src/main/security/arxChaoticStream.ts';
        export * from './src/main/security/cryptoEngine.ts';
        export { writeKeyfileToPath, readKeyfileAtPath } from './src/main/security/usbKeyManager.ts';
        export { parseAttestedAuthData, verifyWebAuthnAssertion } from './src/main/security/coseVerifier.ts';
        export { isSafeUserDataDir, secureShredFile } from './src/main/security/scorchedEarth.ts';
        export {
          createDefaultDeadManState,
          evaluateDeadManState,
          readDeadManStateFromDir,
        } from './src/main/security/deadManSwitch.ts';
      `,
      resolveDir: rootDir,
      loader: 'ts',
    },
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'node',
    external: ['electron'],
    alias: { '@shared': path.join(rootDir, 'src/shared') },
  });

  const mod = { exports: {} };
  const fn = new Function('exports', 'require', 'module', built.outputFiles[0].text);
  fn(mod.exports, require, mod);

  const {
    resolveOmniboxInput,
    isSafeNavigableUrl,
    isBlockedScheme,
    asViewportBounds,
    asSettingsPatch,
    asHostname,
    asVaultUnlockMode,
    asDeadManSwitchConfig,
    evaluateRequestBlock,
    matchBlockedDomain,
    stripTrackingParams,
    trimCrossOriginReferer,
    buildScryIdentity,
    generateMasterKey,
    generateRecoveryKey,
    arx512Encrypt,
    arx512Decrypt,
    ProtectedKeySlot,
    aesGcmEncrypt,
    cascadeEncrypt,
    cascadeDecrypt,
    wrapMasterKeyWithPasscode,
    unwrapMasterKeyWithPasscode,
    wrapMasterKeyWithUsb,
    unwrapMasterKeyWithUsb,
    wrapMasterKeyWith2fa,
    unwrapMasterKeyWith2fa,
    wrapMasterKeyWithRecovery,
    unwrapMasterKeyWithRecovery,
    encryptJsonBlob,
    decryptJsonBlob,
    encryptFilePayload,
    decryptFilePayload,
    writeKeyfileToPath,
    readKeyfileAtPath,
    parseAttestedAuthData,
    verifyWebAuthnAssertion,
    isSafeUserDataDir,
    secureShredFile,
    createDefaultDeadManState,
    evaluateDeadManState,
    readDeadManStateFromDir,
  } = mod.exports;

  // 1. Smart Omnibox URL & Search Routing
  assert.deepEqual(resolveOmniboxInput('github.com', 'duckduckgo'), {
    ok: true,
    url: 'https://github.com/',
    kind: 'url',
  });
  assert.deepEqual(resolveOmniboxInput('https://developer.mozilla.org/en-US/', 'duckduckgo'), {
    ok: true,
    url: 'https://developer.mozilla.org/en-US/',
    kind: 'url',
  });
  assert.deepEqual(resolveOmniboxInput('localhost:5173', 'duckduckgo'), {
    ok: true,
    url: 'http://localhost:5173/',
    kind: 'url',
  });
  assert.deepEqual(resolveOmniboxInput('192.168.1.10:8080/status', 'duckduckgo'), {
    ok: true,
    url: 'http://192.168.1.10:8080/status',
    kind: 'url',
  });
  assert.deepEqual(resolveOmniboxInput('scry://history', 'duckduckgo'), {
    ok: true,
    url: 'scry://history',
    kind: 'internal',
  });
  assert.deepEqual(resolveOmniboxInput('scry://vault', 'duckduckgo'), {
    ok: true,
    url: 'scry://vault',
    kind: 'internal',
  });
  assert.deepEqual(resolveOmniboxInput('lookingglass://bookmarks', 'duckduckgo'), {
    ok: true,
    url: 'scry://bookmarks',
    kind: 'internal',
  });
  assert.deepEqual(resolveOmniboxInput('aether://settings', 'duckduckgo'), {
    ok: true,
    url: 'scry://settings',
    kind: 'internal',
  });

  const ddgQuery = resolveOmniboxInput('webcontentsview electron docs', 'duckduckgo');
  assert.equal(ddgQuery.ok, true);
  assert.equal(ddgQuery.kind, 'search');
  assert.equal(ddgQuery.url, 'https://duckduckgo.com/?q=webcontentsview%20electron%20docs');

  const googleQuery = resolveOmniboxInput('weather today', 'google');
  assert.equal(googleQuery.ok, true);
  assert.equal(googleQuery.url, 'https://www.google.com/search?q=weather%20today');

  // 2. Security scheme blocking
  assert.equal(isBlockedScheme('file:///C:/Windows/win.ini'), true);
  assert.equal(isBlockedScheme('FILE:///etc/passwd'), true);
  assert.equal(isBlockedScheme('javascript:alert(1)'), true);
  assert.equal(isSafeNavigableUrl('file:///etc/passwd'), false);
  assert.equal(isSafeNavigableUrl('https://example.com'), true);
  assert.equal(isSafeNavigableUrl('scry://settings'), true);
  assert.equal(isSafeNavigableUrl('scry://vault'), true);
  assert.equal(isSafeNavigableUrl('lookingglass://vault'), true);
  assert.equal(resolveOmniboxInput('file:///C:/secret.txt', 'duckduckgo').ok, false);

  // 3. IPC Validators
  assert.deepEqual(asViewportBounds({ x: 10.4, y: 84.6, width: 1200, height: 700 }), {
    x: 10,
    y: 85,
    width: 1200,
    height: 700,
  });
  assert.equal(asViewportBounds({ x: -5, y: 0, width: 100, height: 100 }), null);
  assert.equal(asHostname('Example.COM'), 'example.com');
  assert.equal(asHostname('bad host/path'), null);
  assert.equal(asVaultUnlockMode('passcode-and-usb'), 'passcode-and-usb');
  assert.equal(asVaultUnlockMode('invalid-mode'), null);
  assert.deepEqual(
    asSettingsPatch({
      theme: 'light',
      searchEngine: 'brave',
      homepageUrl: 'file:///etc/passwd',
      layoutMode: 'vertical',
      invalidKey: 123,
    }),
    {
      theme: 'light',
      searchEngine: 'brave',
      layoutMode: 'vertical',
    }
  );

  // 4. Ad & Tracker Blocker
  assert.equal(matchBlockedDomain('stats.g.doubleclick.net'), 'doubleclick.net');
  assert.equal(matchBlockedDomain('pixel.facebook.com'), 'pixel.facebook.com');
  assert.equal(matchBlockedDomain('wikipedia.org'), null);
  assert.equal(
    evaluateRequestBlock('https://www.google-analytics.com/g/collect?v=2', 'example.com').blocked,
    true
  );
  assert.equal(
    evaluateRequestBlock('https://example.com/static/main.js', 'example.com').blocked,
    false
  );
  assert.equal(
    evaluateRequestBlock('https://example.com/pagead/js/loader.js', 'example.com').blocked,
    true
  );
  // Expanded cryptominer, fingerprinting, video ad, and 3rd-party ping blocking
  assert.equal(matchBlockedDomain('cdn.fpjs.io'), 'fpjs.io');
  assert.equal(matchBlockedDomain('coinhive.com'), 'coinhive.com');
  assert.equal(
    evaluateRequestBlock('https://cdn.example-ads.test/video/vast.xml', 'example.com').blocked,
    true
  );
  assert.equal(
    evaluateRequestBlock('https://collector.thirdparty.test/ping', 'example.com', 'ping').blocked,
    true
  );
  assert.equal(
    evaluateRequestBlock('https://example.com/internal-ping', 'example.com', 'ping').blocked,
    false
  );

  // Tracking URL parameter sanitizer & cross-origin Referer trimmer
  const stripped = stripTrackingParams(
    'https://example.com/article?id=42&utm_source=twitter&fbclid=abc123&gclid=xyz&page=2'
  );
  assert.deepEqual(stripped, {
    cleanedUrl: 'https://example.com/article?id=42&page=2',
    removedCount: 3,
  });
  assert.equal(stripTrackingParams('https://example.com/article?id=42&page=2'), null);
  assert.equal(
    trimCrossOriginReferer('https://private.example/secret/path?q=1', 'https://other.site/img.png'),
    'https://private.example/'
  );
  assert.equal(
    trimCrossOriginReferer('https://private.example/page1', 'https://private.example/page2'),
    null
  );

  // 5. Encryption Suite: Passcode, USB Keyfile, 2FA, Recovery Key, JSON & .lgvault File Locker
  const masterKey = generateMasterKey();
  assert.equal(masterKey.length, 32);

  // Passcode slot
  const passBlob = await wrapMasterKeyWithPasscode(masterKey, 'My$ecretPin42');
  const unwrappedPass = await unwrapMasterKeyWithPasscode(passBlob, 'My$ecretPin42');
  assert.equal(Buffer.compare(unwrappedPass, masterKey), 0);
  await assert.rejects(() => unwrapMasterKeyWithPasscode(passBlob, 'WrongPin'));

  // USB keyfile write/read + USB slot
  const tmpUsbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lg-usb-test-'));
  try {
    const written = writeKeyfileToPath(tmpUsbDir, 'Test Hardware USB');
    const readDoc = readKeyfileAtPath(tmpUsbDir);
    assert.ok(readDoc);
    assert.equal(readDoc.keyId, written.doc.keyId);
    assert.equal(readDoc.label, 'Test Hardware USB');

    const usbSecret = Buffer.from(readDoc.secret, 'base64url');
    const usbBlob = wrapMasterKeyWithUsb(masterKey, usbSecret);
    const unwrappedUsb = unwrapMasterKeyWithUsb(usbBlob, usbSecret);
    assert.equal(Buffer.compare(unwrappedUsb, masterKey), 0);
    assert.throws(() => unwrapMasterKeyWithUsb(usbBlob, Buffer.alloc(64, 9)));

    // 2FA Combined slot (requires BOTH passcode AND exact USB secret)
    const twoFaBlob = await wrapMasterKeyWith2fa(masterKey, 'TwoFactorPass!', usbSecret);
    const unwrapped2fa = await unwrapMasterKeyWith2fa(twoFaBlob, 'TwoFactorPass!', usbSecret);
    assert.equal(Buffer.compare(unwrapped2fa, masterKey), 0);
    await assert.rejects(() => unwrapMasterKeyWith2fa(twoFaBlob, 'WrongPass', usbSecret));
    await assert.rejects(() => unwrapMasterKeyWith2fa(twoFaBlob, 'TwoFactorPass!', Buffer.alloc(64, 1)));
  } finally {
    fs.rmSync(tmpUsbDir, { recursive: true, force: true });
  }

  // Recovery key slot (hyphen/case insensitive)
  const recoveryKey = generateRecoveryKey();
  assert.match(recoveryKey, /^[A-Z2-9]{4}(?:-[A-Z2-9]{4}){5}$/);
  const recBlob = await wrapMasterKeyWithRecovery(masterKey, recoveryKey);
  const unwrappedRec = await unwrapMasterKeyWithRecovery(recBlob, recoveryKey.toLowerCase().replace(/-/g, ' '));
  assert.equal(Buffer.compare(unwrappedRec, masterKey), 0);

  // Encrypted JSON blob + tamper detection
  const encJson = encryptJsonBlob(masterKey, { secret: 'alice-through-the-looking-glass', n: 7 }, 'test-aad');
  assert.equal(encJson.includes('alice-through-the-looking-glass'), false);
  const decJson = decryptJsonBlob(masterKey, encJson, 'test-aad');
  assert.deepEqual(decJson, { secret: 'alice-through-the-looking-glass', n: 7 });
  assert.throws(() => decryptJsonBlob(masterKey, encJson, 'wrong-aad'));

  // .lgvault Binary File Locker (Vault Key + Custom Passphrase + Tamper Rejection)
  const sampleFile = Buffer.from('Confidential SCRY document payload \x00\x01\xff', 'utf8');
  const encVaultFile = await encryptFilePayload({
    fileBytes: sampleFile,
    originalName: 'report.pdf',
    masterKey,
  });
  // Verify .scryvault binary header starts with 'SCRY' magic
  assert.equal(encVaultFile.subarray(0, 4).toString('ascii'), 'SCRY');
  const decVaultFile = await decryptFilePayload({ vaultFileBytes: encVaultFile, masterKey });
  assert.equal(decVaultFile.originalName, 'report.pdf');
  assert.equal(Buffer.compare(decVaultFile.fileBytes, sampleFile), 0);

  // Flip 1 bit in ciphertext -> GCM MUST reject
  const tampered = Buffer.from(encVaultFile);
  tampered[tampered.length - 1] ^= 0x01;
  await assert.rejects(() => decryptFilePayload({ vaultFileBytes: tampered, masterKey }));

  // Custom passphrase file mode
  const encPassFile = await encryptFilePayload({
    fileBytes: sampleFile,
    originalName: 'shared.txt',
    customPassphrase: 'share-passphrase-99',
  });
  const decPassFile = await decryptFilePayload({
    vaultFileBytes: encPassFile,
    customPassphrase: 'share-passphrase-99',
  });
  assert.equal(decPassFile.originalName, 'shared.txt');
  assert.equal(Buffer.compare(decPassFile.fileBytes, sampleFile), 0);
  await assert.rejects(() =>
    decryptFilePayload({ vaultFileBytes: encPassFile, customPassphrase: 'wrong-pass' })
  );

  // 6. FIDO2 / WebAuthn COSE ECDSA P-256 Attestation Parsing & Assertion Verification
  const { publicKey: ecPub, privateKey: ecPriv } = crypto.generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
  });
  const jwk = ecPub.export({ format: 'jwk' });
  const xBuf = Buffer.from(jwk.x, 'base64url');
  const yBuf = Buffer.from(jwk.y, 'base64url');
  assert.equal(xBuf.length, 32);
  assert.equal(yBuf.length, 32);

  // Encode authentic RFC 8949 CBOR COSE EC2 map: { 1: 2, 3: -7, -1: 1, -2: x(32B), -3: y(32B) }
  const coseKey = Buffer.concat([
    Buffer.from([0xa5]), // map(5)
    Buffer.from([0x01, 0x02]), // 1: 2 (EC2)
    Buffer.from([0x03, 0x26]), // 3: -7 (ES256)
    Buffer.from([0x20, 0x01]), // -1: 1 (P-256)
    Buffer.from([0x21, 0x58, 0x20]), xBuf, // -2: bytes(32) x
    Buffer.from([0x22, 0x58, 0x20]), yBuf, // -3: bytes(32) y
  ]);

  const rpId = 'lookingglass.local';
  const rpIdHash = crypto.createHash('sha256').update(rpId, 'utf8').digest();
  const fakeCredId = crypto.randomBytes(32);
  const credLenBuf = Buffer.alloc(2);
  credLenBuf.writeUInt16BE(fakeCredId.length, 0);
  const attestedAuthData = Buffer.concat([
    rpIdHash,
    Buffer.from([0x41]), // UP (0x01) + AT (0x40)
    Buffer.from([0x00, 0x00, 0x00, 0x01]), // signCount = 1
    Buffer.alloc(16, 0xaa), // aaguid
    credLenBuf,
    fakeCredId,
    coseKey,
  ]);

  const parsedAtt = parseAttestedAuthData(attestedAuthData);
  assert.equal(Buffer.compare(parsedAtt.credentialId, fakeCredId), 0);
  assert.equal(parsedAtt.coseAlg, -7);
  assert.equal(parsedAtt.userPresent, true);

  // Sign & verify genuine WebAuthn assertion
  const challenge = crypto.randomBytes(32);
  const clientDataJson = Buffer.from(
    JSON.stringify({
      type: 'webauthn.get',
      challenge: challenge.toString('base64url'),
      origin: 'https://lookingglass.local',
    }),
    'utf8'
  );
  const assertionAuthData = Buffer.concat([
    rpIdHash,
    Buffer.from([0x01]), // UP = true
    Buffer.from([0x00, 0x00, 0x00, 0x02]), // signCount = 2
  ]);
  const clientDataHash = crypto.createHash('sha256').update(clientDataJson).digest();
  const sig = crypto.sign('sha256', Buffer.concat([assertionAuthData, clientDataHash]), ecPriv);

  const okRes = verifyWebAuthnAssertion({
    rpId,
    expectedChallenge: challenge,
    clientDataJson,
    authenticatorData: assertionAuthData,
    signature: sig,
    publicKeySpkiDer: parsedAtt.publicKeySpkiDer,
  });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.signCount, 2);

  // Reject wrong challenge
  const badChallenge = verifyWebAuthnAssertion({
    rpId,
    expectedChallenge: crypto.randomBytes(32),
    clientDataJson,
    authenticatorData: assertionAuthData,
    signature: sig,
    publicKeySpkiDer: parsedAtt.publicKeySpkiDer,
  });
  assert.equal(badChallenge.ok, false);

  // Reject tampered signature
  const badSig = Buffer.from(sig);
  badSig[badSig.length - 1] ^= 0xff;
  const badSigRes = verifyWebAuthnAssertion({
    rpId,
    expectedChallenge: challenge,
    clientDataJson,
    authenticatorData: assertionAuthData,
    signature: badSig,
    publicKeySpkiDer: parsedAtt.publicKeySpkiDer,
  });
  assert.equal(badSigRes.ok, false);

  // Reject missing physical touch (UP=0)
  const noTouchAuthData = Buffer.from(assertionAuthData);
  noTouchAuthData[32] = 0x00;
  const noTouchSig = crypto.sign('sha256', Buffer.concat([noTouchAuthData, clientDataHash]), ecPriv);
  const noTouchRes = verifyWebAuthnAssertion({
    rpId,
    expectedChallenge: challenge,
    clientDataJson,
    authenticatorData: noTouchAuthData,
    signature: noTouchSig,
    publicKeySpkiDer: parsedAtt.publicKeySpkiDer,
  });
  assert.equal(noTouchRes.ok, false);

  // 7. Scorched Earth Path Safety Guard & File Shredder
  assert.equal(isSafeUserDataDir('C:\\'), false);
  assert.equal(isSafeUserDataDir(os.homedir()), false);
  assert.equal(isSafeUserDataDir(rootDir), false);
  assert.equal(isSafeUserDataDir(os.tmpdir()), false);
  assert.equal(
    isSafeUserDataDir(path.join(os.homedir(), 'AppData', 'Roaming')),
    false
  );
  assert.equal(
    isSafeUserDataDir(path.join(os.homedir(), 'AppData', 'Roaming', 'scry-browser')),
    true
  );
  assert.equal(
    isSafeUserDataDir(path.join(os.tmpdir(), 'lg-scorched-test')),
    true
  );

  const shredTarget = path.join(os.tmpdir(), `lg-shred-${Date.now()}.tmp`);
  fs.writeFileSync(shredTarget, 'sensitive-secret-data', 'utf8');
  assert.equal(fs.existsSync(shredTarget), true);
  secureShredFile(shredTarget);
  assert.equal(fs.existsSync(shredTarget), false);

  // 8. ARX-512 Chaotic Dynamic Stream Mixer (Pure 32-bit Integer State Machine)
  const arxKey = crypto.randomBytes(32);
  const arxNonce = crypto.randomBytes(16);
  for (const size of [0, 1, 15, 63, 64, 65, 128, 1024, 4099]) {
    const plain = crypto.randomBytes(size);
    const mixed = arx512Encrypt(arxKey, arxNonce, plain, 'arx-unit-aad');
    assert.equal(mixed.length, plain.length);
    if (size >= 16) {
      assert.notEqual(Buffer.compare(mixed, plain), 0);
    }
    const unmixed = arx512Decrypt(arxKey, arxNonce, mixed, 'arx-unit-aad');
    assert.equal(Buffer.compare(unmixed, plain), 0);
  }

  // Deterministic across repeated calls with identical (key, nonce, aad)
  const detPlain = Buffer.from('A'.repeat(256), 'utf8');
  const detCt1 = arx512Encrypt(arxKey, arxNonce, detPlain, 'det-aad');
  const detCt2 = arx512Encrypt(arxKey, arxNonce, detPlain, 'det-aad');
  assert.equal(Buffer.compare(detCt1, detCt2), 0);
  // Repeating plaintext blocks MUST NOT produce repeating ciphertext blocks (state mutates every byte & block)
  assert.notEqual(Buffer.compare(detCt1.subarray(0, 64), detCt1.subarray(64, 128)), 0);
  assert.notEqual(Buffer.compare(detCt1.subarray(64, 128), detCt1.subarray(128, 192)), 0);

  // Byte/block chaotic avalanche: flipping 1 bit at byte 0 cascades into subsequent bytes & later blocks
  const flippedPlain = Buffer.from(detPlain);
  flippedPlain[0] ^= 0x01;
  const flippedCt = arx512Encrypt(arxKey, arxNonce, flippedPlain, 'det-aad');
  assert.notEqual(Buffer.compare(detCt1.subarray(1, 64), flippedCt.subarray(1, 64)), 0);
  assert.notEqual(Buffer.compare(detCt1.subarray(64, 128), flippedCt.subarray(64, 128)), 0);

  // Wrong AAD / wrong nonce / wrong key yields scrambled output (cannot recover plaintext)
  const wrongAadUnmix = arx512Decrypt(arxKey, arxNonce, detCt1, 'different-aad');
  assert.notEqual(Buffer.compare(wrongAadUnmix, detPlain), 0);

  // 9. Triple-Layer Authenticated Cascade (v2) + Legacy v1 Backward Compatibility
  const parsedV2 = JSON.parse(encJson);
  assert.equal(parsedV2.v, 2);
  assert.equal(parsedV2.suite, 'AES-256-GCM + ARX-512 + AES-256-GCM');
  assert.ok(parsedV2.cascadeSalt && parsedV2.ivInner && parsedV2.arxNonce);

  // Tampering ANY header field (cascadeSalt, ivInner, arxNonce, iv, authTag) MUST fail authentication
  for (const field of ['cascadeSalt', 'ivInner', 'arxNonce', 'iv', 'authTag']) {
    const mutated = { ...parsedV2 };
    const b = Buffer.from(mutated[field], 'base64');
    b[0] ^= 0x80;
    mutated[field] = b.toString('base64');
    assert.throws(() => decryptJsonBlob(masterKey, JSON.stringify(mutated), 'test-aad'));
  }

  // Legacy v1 JSON envelope decrypts transparently
  const legacyV1Plain = Buffer.from(JSON.stringify({ legacy: true, count: 9 }), 'utf8');
  const legacyV1Enc = JSON.stringify({
    v: 1,
    ...aesGcmEncrypt(masterKey, legacyV1Plain, 'legacy-aad'),
  });
  assert.deepEqual(decryptJsonBlob(masterKey, legacyV1Enc, 'legacy-aad'), {
    legacy: true,
    count: 9,
  });

  // Cascade round-trip directly
  const rawPayload = Buffer.from('direct-cascade-verification-payload', 'utf8');
  const directEnc = cascadeEncrypt(masterKey, rawPayload, 'direct-aad');
  const directDec = cascadeDecrypt(masterKey, directEnc, 'direct-aad');
  assert.equal(Buffer.compare(directDec, rawPayload), 0);

  // 10. ProtectedKeySlot RAM Key Shield (ARX-masked storage, rotation on use, zeroization)
  const slot = new ProtectedKeySlot();
  assert.equal(slot.isSet(), false);
  const keyCopy = Buffer.from(masterKey);
  slot.setAndZero(keyCopy);
  // Caller's buffer was zeroed immediately
  assert.equal(keyCopy.every((byte) => byte === 0), true);
  assert.equal(slot.isSet(), true);
  const rot1 = slot.getRotationCount();
  let seenMatches = false;
  let capturedRef = null;
  slot.withKey((mk) => {
    seenMatches = Buffer.compare(mk, masterKey) === 0;
    capturedRef = mk;
  });
  assert.equal(seenMatches, true);
  // Transient buffer zeroed immediately on return from withKey
  assert.equal(capturedRef.every((byte) => byte === 0), true);
  assert.ok(slot.getRotationCount() > rot1);
  slot.clear();
  assert.equal(slot.isSet(), false);

  // 11. SCRY Browser Identity (User-Agent & Client Hints — zero Electron leakage)
  const rawElectronUa =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) scry-browser/1.0.0 Chrome/134.0.6998.205 Electron/35.7.5 Safari/537.36';
  const scryId = buildScryIdentity(rawElectronUa, '1.0.0');
  assert.equal(scryId.userAgent.toLowerCase().includes('electron'), false);
  assert.equal(scryId.userAgent.includes('scry-browser'), false);
  assert.equal(scryId.userAgent.includes('SCRY/1.0'), true);
  assert.equal(scryId.userAgent.includes('Chrome/134.0.6998.205'), true);
  assert.equal(scryId.secChUa, '"SCRY";v="1", "Chromium";v="134", "Not:A-Brand";v="24"');
  assert.equal(scryId.secChUaFullVersionList.includes('"SCRY";v="1.0.0.0"'), true);
  assert.equal(scryId.secChUaFullVersionList.toLowerCase().includes('electron'), false);

  // 12. Dead Man's Switch Validation, Expiration Math & Persistence
  assert.equal(asDeadManSwitchConfig({ enabled: true, durationMs: 5000 }), null); // below 10s min
  assert.equal(
    asDeadManSwitchConfig({ enabled: true, durationMs: 11 * 365 * 86400 * 1000 }),
    null
  ); // above 10y max
  assert.ok(
    asDeadManSwitchConfig({ enabled: true, durationMs: 3 * 365 * 86400 * 1000, confirmed: true })
  ); // 3 years valid
  assert.deepEqual(
    asDeadManSwitchConfig({
      enabled: true,
      durationMs: 15_000,
      checkInMode: 'explicit',
      relaunchAfterNuke: false,
      backgroundWatchdog: false,
      confirmed: true,
    }),
    {
      enabled: true,
      durationMs: 15_000,
      checkInMode: 'explicit',
      relaunchAfterNuke: false,
      backgroundWatchdog: false,
      confirmed: true,
    }
  );

  const defDm = createDefaultDeadManState();
  assert.equal(evaluateDeadManState(defDm, 1_000_000).expired, false);
  assert.equal(evaluateDeadManState(defDm, 1_000_000).expiresAt, null);

  const armedDm = {
    ...defDm,
    enabled: true,
    durationMs: 60_000,
    lastCheckInAt: 1_000_000,
  };
  assert.deepEqual(evaluateDeadManState(armedDm, 1_025_000), {
    expired: false,
    expiresAt: 1_060_000,
    remainingMs: 35_000,
  });
  assert.deepEqual(evaluateDeadManState(armedDm, 1_060_000), {
    expired: true,
    expiresAt: 1_060_000,
    remainingMs: 0,
  });
  assert.equal(evaluateDeadManState(armedDm, 1_500_000).expired, true);

  const tmpDmDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scry-dm-unit-'));
  try {
    fs.writeFileSync(path.join(tmpDmDir, 'scry-deadman.json'), JSON.stringify(armedDm), 'utf8');
    const loadedDm = readDeadManStateFromDir(tmpDmDir);
    assert.equal(loadedDm.enabled, true);
    assert.equal(loadedDm.durationMs, 60_000);
    assert.equal(loadedDm.lastCheckInAt, 1_000_000);

    // Corrupted JSON falls back cleanly without throwing
    fs.writeFileSync(path.join(tmpDmDir, 'scry-deadman.json'), '{broken', 'utf8');
    assert.equal(readDeadManStateFromDir(tmpDmDir).enabled, false);
  } finally {
    fs.rmSync(tmpDmDir, { recursive: true, force: true });
  }

  console.log(
    '[test-core] All 100+ core + ARX-512 Cascade + SCRY Identity + Dead Man Switch + FIDO2 + Scorched Earth assertions passed!'
  );
}

run().catch((err) => {
  console.error('[test-core] FAILED:', err);
  process.exit(1);
});
