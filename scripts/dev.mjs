import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import http from 'node:http';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const DEV_URL = 'http://localhost:5173';

function waitForServer(url, timeoutMs = 30000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const req = http.get(url, (res) => {
        res.resume();
        resolve();
      });
      req.on('error', () => {
        if (Date.now() - start > timeoutMs) {
          reject(new Error(`Timed out waiting for ${url}`));
          return;
        }
        setTimeout(attempt, 250);
      });
    };
    attempt();
  });
}

function spawnBin(cmd, args, env = {}) {
  return spawn(cmd, args, {
    cwd: rootDir,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: { ...process.env, ...env },
  });
}

async function main() {
  const buildProc = spawnBin('node', ['scripts/build-electron.mjs']);
  await new Promise((resolve, reject) => {
    buildProc.on('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`build-electron exited with ${code}`))
    );
  });

  const npxBin = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  const viteProc = spawnBin(npxBin, ['vite']);
  await waitForServer(DEV_URL);

  const electronProc = spawnBin(
    npxBin,
    ['electron', '.'],
    { AETHER_DEV_URL: DEV_URL }
  );

  electronProc.on('exit', (code) => {
    viteProc.kill();
    process.exit(code ?? 0);
  });

  process.on('SIGINT', () => {
    electronProc.kill();
    viteProc.kill();
    process.exit(0);
  });
}

main().catch((err) => {
  console.error('[dev]', err);
  process.exit(1);
});
