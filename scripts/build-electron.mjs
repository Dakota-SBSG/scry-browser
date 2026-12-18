import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const isDev = process.argv.includes('--dev') || process.env.NODE_ENV === 'development';

function cleanOutputDir(dirPath) {
  if (!fs.existsSync(dirPath)) return;
  for (const name of fs.readdirSync(dirPath)) {
    if (name.endsWith('.map') || name.endsWith('.scrybc') || name.endsWith('.lgbc') || name.endsWith('.cjs')) {
      try {
        fs.unlinkSync(path.join(dirPath, name));
      } catch {
        // ignore
      }
    }
  }
}

const sharedConfig = {
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  external: ['electron'],
  sourcemap: isDev,
  minify: !isDev,
  keepNames: isDev,
  legalComments: isDev ? 'eof' : 'none',
  drop: isDev ? [] : ['debugger'],
  alias: {
    '@shared': path.resolve(rootDir, 'src/shared'),
  },
};

async function run() {
  cleanOutputDir(path.resolve(rootDir, 'dist/main'));
  cleanOutputDir(path.resolve(rootDir, 'dist/preload'));

  await Promise.all([
    build({
      ...sharedConfig,
      entryPoints: [path.resolve(rootDir, 'src/main/index.ts')],
      outfile: path.resolve(rootDir, 'dist/main/index.cjs'),
    }),
    build({
      ...sharedConfig,
      entryPoints: [path.resolve(rootDir, 'src/preload/index.ts')],
      outfile: path.resolve(rootDir, 'dist/preload/index.cjs'),
    }),
    build({
      ...sharedConfig,
      entryPoints: [path.resolve(rootDir, 'src/preload/webTab.ts')],
      outfile: path.resolve(rootDir, 'dist/preload/webTab.cjs'),
    }),
  ]);
  console.log(
    `[build-electron] Built main and preload bundles (${isDev ? 'dev' : 'hardened prod: minified, no sourcemaps'}).`
  );
}

run().catch((err) => {
  console.error('[build-electron] Failed:', err);
  process.exit(1);
});
