import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const targetDir = path.join(rootDir, 'resources', 'tor');

async function main() {
  const torExe = path.join(targetDir, 'tor.exe');
  if (fs.existsSync(torExe) && fs.existsSync(path.join(targetDir, 'geoip'))) {
    console.log('[fetch-tor] Tor Expert Bundle already present at', targetDir);
    return;
  }

  console.log('[fetch-tor] Checking latest stable Tor Expert Bundle from dist.torproject.org...');
  const indexRes = await fetch('https://dist.torproject.org/torbrowser/');
  if (!indexRes.ok) {
    throw new Error(`Failed to list torbrowser versions: HTTP ${indexRes.status}`);
  }
  const indexHtml = await indexRes.text();
  const versions = [...indexHtml.matchAll(/href="(\d+\.\d+(?:\.\d+)?)\/"/g)]
    .map((m) => m[1])
    .filter((v) => !v.includes('a'));

  if (versions.length === 0) {
    throw new Error('No stable Tor Browser versions found.');
  }

  // Sort numerically descending and find first directory containing tor-expert-bundle-windows-x86_64-*.tar.gz
  versions.sort((a, b) => {
    const pa = a.split('.').map(Number);
    const pb = b.split('.').map(Number);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const diff = (pb[i] ?? 0) - (pa[i] ?? 0);
      if (diff !== 0) return diff;
    }
    return 0;
  });

  let bundleUrl = null;
  let bundleName = null;
  for (const ver of versions.slice(0, 6)) {
    const dirUrl = `https://dist.torproject.org/torbrowser/${ver}/`;
    const dirRes = await fetch(dirUrl);
    if (!dirRes.ok) continue;
    const dirHtml = await dirRes.text();
    const match = dirHtml.match(/href="(tor-expert-bundle-windows-x86_64-[^"]+\.tar\.gz)"/);
    if (match) {
      bundleName = match[1];
      bundleUrl = `${dirUrl}${bundleName}`;
      break;
    }
  }

  if (!bundleUrl || !bundleName) {
    throw new Error('Could not locate tor-expert-bundle-windows-x86_64-*.tar.gz');
  }

  console.log(`[fetch-tor] Downloading ${bundleUrl} ...`);
  const tmpDir = path.join(rootDir, '.cache', 'tor-download');
  fs.mkdirSync(tmpDir, { recursive: true });
  const archivePath = path.join(tmpDir, bundleName);

  const dlRes = await fetch(bundleUrl);
  if (!dlRes.ok) {
    throw new Error(`Download failed: HTTP ${dlRes.status}`);
  }
  const buf = Buffer.from(await dlRes.arrayBuffer());
  fs.writeFileSync(archivePath, buf);
  console.log(`[fetch-tor] Downloaded ${(buf.length / (1024 * 1024)).toFixed(2)} MB.`);

  const extractDir = path.join(tmpDir, 'extracted');
  fs.rmSync(extractDir, { recursive: true, force: true });
  fs.mkdirSync(extractDir, { recursive: true });

  // Windows 10/11 includes bsdtar (tar.exe)
  execFileSync('tar.exe', ['-xzf', archivePath, '-C', extractDir], { stdio: 'inherit' });

  // Copy tor/tor.exe (+ any DLLs) and data/geoip, data/geoip6 into resources/tor/
  fs.rmSync(targetDir, { recursive: true, force: true });
  fs.mkdirSync(targetDir, { recursive: true });

  const torSub = path.join(extractDir, 'tor');
  const dataSub = path.join(extractDir, 'data');

  if (fs.existsSync(torSub)) {
    for (const entry of fs.readdirSync(torSub)) {
      const src = path.join(torSub, entry);
      if (fs.statSync(src).isFile() && (entry.endsWith('.exe') || entry.endsWith('.dll'))) {
        fs.copyFileSync(src, path.join(targetDir, entry));
      }
    }
  }
  for (const geo of ['geoip', 'geoip6']) {
    const src = path.join(dataSub, geo);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(targetDir, geo));
    }
  }

  // Clean up temp archive
  fs.rmSync(tmpDir, { recursive: true, force: true });

  const finalFiles = fs.readdirSync(targetDir);
  console.log('[fetch-tor] Installed Tor runtime files:', finalFiles.join(', '));
  if (!finalFiles.includes('tor.exe')) {
    throw new Error('tor.exe missing after extraction!');
  }
}

main().catch((err) => {
  console.error('[fetch-tor] ERROR:', err);
  process.exit(1);
});
