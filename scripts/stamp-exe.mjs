import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ResEdit from 'resedit';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const pkgPath = path.join(rootDir, 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));

const exePath =
  process.argv[2] ||
  path.join(rootDir, 'release', 'win-unpacked', 'SCRY.exe');
const iconPath = path.join(rootDir, 'assets', 'scry.ico');

// Electron Fuse wire sentinel & indices (Electron v1 wire format)
const FUSE_SENTINEL = Buffer.from('dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX', 'ascii');
const FUSE_CONFIG = [
  { index: 0, name: 'RunAsNode', value: '0' },
  { index: 1, name: 'EnableCookieEncryption', value: '1' },
  { index: 2, name: 'EnableNodeOptionsEnvironmentVariable', value: '0' },
  { index: 3, name: 'EnableNodeCliInspectArguments', value: '0' },
  { index: 4, name: 'EnableEmbeddedAsarIntegrityValidation', value: '1' },
  { index: 5, name: 'OnlyLoadAppFromAsar', value: '1' },
  { index: 6, name: 'LoadBrowserProcessSpecificV8Snapshot', value: '0' },
  // Renderer chrome loads Vite ES modules from app.asar via file:// (web tabs strictly block file://)
  { index: 7, name: 'GrantFileProtocolExtraPrivileges', value: '1' },
];

if (process.platform !== 'win32') {
  console.log('[stamp-exe] Skipping Windows PE stamping on non-Windows host.');
  process.exit(0);
}

if (!fs.existsSync(exePath)) {
  console.error(`[stamp-exe] Executable not found: ${exePath}`);
  process.exit(1);
}

if (!fs.existsSync(iconPath)) {
  console.error(`[stamp-exe] Icon not found: ${iconPath}`);
  process.exit(1);
}

const productName = pkg.productName || 'SCRY';
const companyName =
  typeof pkg.author === 'string' && pkg.author.trim()
    ? pkg.author.trim()
    : productName;
const rawVersion = String(pkg.version || '1.0.0');
const versionParts = rawVersion
  .split('.')
  .map((part) => Number.parseInt(part, 10))
  .map((n) => (Number.isFinite(n) && n >= 0 ? n : 0));
while (versionParts.length < 4) versionParts.push(0);
const [major, minor, patch, revision] = versionParts;
const dottedVersion = `${major}.${minor}.${patch}.${revision}`;

const exeBuffer = fs.readFileSync(exePath);
const exe = ResEdit.NtExecutable.from(exeBuffer, { ignoreCert: true });
const res = ResEdit.NtExecutableResource.from(exe);

// Verify ASAR integrity PE resource exists before enabling integrity fuse
const hasAsarIntegrityResource = res.entries.some(
  (entry) => String(entry.type).toUpperCase() === 'INTEGRITY'
);

// 1. Replace embedded application icon group(s) with assets/icon.ico
const iconFile = ResEdit.Data.IconFile.from(fs.readFileSync(iconPath));
const iconData = iconFile.icons.map((item) => item.data);
const existingIconGroups = ResEdit.Resource.IconGroupEntry.fromEntries(
  res.entries
);

if (existingIconGroups.length > 0) {
  for (const group of existingIconGroups) {
    ResEdit.Resource.IconGroupEntry.replaceIconsForResource(
      res.entries,
      group.id,
      group.lang,
      iconData
    );
  }
} else {
  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(
    res.entries,
    1,
    1033,
    iconData
  );
}

// 2. Replace PE VersionInfo strings so Task Manager displays "SCRY" instead of "Electron"
const viList = ResEdit.Resource.VersionInfo.fromEntries(res.entries);
const vi =
  viList.length > 0 ? viList[0] : ResEdit.Resource.VersionInfo.createEmpty();

const languages = vi.getAllLanguagesForStringValues();
const targetLanguages =
  languages.length > 0 ? languages : [{ lang: 1033, codepage: 1200 }];

for (const langEntry of targetLanguages) {
  vi.setFileVersion(major, minor, patch, revision, langEntry.lang);
  vi.setProductVersion(major, minor, patch, revision, langEntry.lang);
  vi.setStringValues(langEntry, {
    CompanyName: companyName,
    FileDescription: productName,
    FileVersion: dottedVersion,
    InternalName: productName,
    LegalCopyright: `Copyright © ${new Date().getFullYear()} ${companyName}`,
    OriginalFilename: path.basename(exePath),
    ProductName: productName,
    ProductVersion: dottedVersion,
  });
}

vi.outputToResourceEntries(res.entries);
res.outputResource(exe);

const stamped = Buffer.from(exe.generate());

// 3. Flip Electron security fuses directly in the stamped binary
const sentinelOffset = stamped.indexOf(FUSE_SENTINEL);
if (sentinelOffset === -1) {
  console.error('[stamp-exe] Electron fuse sentinel not found in executable.');
  process.exit(1);
}
const wireVersion = stamped[sentinelOffset + FUSE_SENTINEL.length];
const fuseCount = stamped[sentinelOffset + FUSE_SENTINEL.length + 1];
const fuseStart = sentinelOffset + FUSE_SENTINEL.length + 2;

if (wireVersion !== 1 || fuseCount < 6) {
  console.error(
    `[stamp-exe] Unexpected Electron fuse wire format (v=${wireVersion}, count=${fuseCount}).`
  );
  process.exit(1);
}

const beforeFuses = stamped.subarray(fuseStart, fuseStart + fuseCount).toString('ascii');
for (const fuse of FUSE_CONFIG) {
  if (fuse.index >= fuseCount) continue;
  // Only enable EmbeddedAsarIntegrityValidation if the INTEGRITY PE resource is present
  if (fuse.name === 'EnableEmbeddedAsarIntegrityValidation' && !hasAsarIntegrityResource) {
    console.warn('[stamp-exe] INTEGRITY PE resource missing — leaving ASAR integrity fuse off.');
    continue;
  }
  const current = stamped[fuseStart + fuse.index];
  if (current === 0x72) continue; // 'r' = removed fuse, leave untouched
  stamped[fuseStart + fuse.index] = fuse.value.charCodeAt(0);
}
const afterFuses = stamped.subarray(fuseStart, fuseStart + fuseCount).toString('ascii');

const tmpPath = `${exePath}.stamped.tmp`;
fs.writeFileSync(tmpPath, stamped);
fs.renameSync(tmpPath, exePath);

console.log(
  `[stamp-exe] Stamped "${path.basename(exePath)}" (${productName} v${dottedVersion}) with ${iconData.length} icon frames.`
);
console.log(
  `[stamp-exe] Hardened Electron Fuses: ${beforeFuses} -> ${afterFuses} (ASAR integrity resource: ${hasAsarIntegrityResource}).`
);
