const { execFileSync } = require('node:child_process');
const path = require('node:path');

/**
 * electron-builder afterPack hook:
 * Stamps SCRY.exe PE metadata, 6 Scrying Eye icon frames, and hardened Electron Fuses
 * BEFORE electron-builder bundles it into the NSIS installer and Portable .zip.
 */
exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return;
  const stampScript = path.resolve(__dirname, 'stamp-exe.mjs');
  execFileSync(process.execPath, [stampScript], {
    cwd: path.resolve(__dirname, '..'),
    stdio: 'inherit',
  });
};
