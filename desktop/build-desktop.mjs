// Assembles desktop/app/ for electron-builder:
//   server.mjs  = server.ts bundled for Node (all deps inlined except vite, which only runs in dev)
//   dist/       = the Vite web build (served by server.mjs)
//   main.mjs, preload.cjs, app-preload.cjs, key.html, icon.png, package.json
// Run from the project root after `vite build`:  node desktop/build-desktop.mjs
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const desktopDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(desktopDir, '..');
const appDir = path.join(desktopDir, 'app');

fs.rmSync(appDir, { recursive: true, force: true });
fs.mkdirSync(appDir, { recursive: true });

if (!fs.existsSync(path.join(root, 'dist', 'index.html'))) {
  throw new Error('dist/index.html missing: run `vite build` first.');
}

await build({
  entryPoints: [path.join(root, 'server.ts')],
  outfile: path.join(appDir, 'server.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  external: ['vite', 'electron'],
  banner: {
    js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);",
  },
  logLevel: 'warning',
});

fs.cpSync(path.join(root, 'dist'), path.join(appDir, 'dist'), { recursive: true });
for (const f of ['main.mjs', 'preload.cjs', 'app-preload.cjs', 'key.html']) {
  fs.copyFileSync(path.join(desktopDir, 'src', f), path.join(appDir, f));
}
fs.copyFileSync(path.join(root, 'public', 'pwa-512x512.png'), path.join(appDir, 'icon.png'));

const desktopPkg = JSON.parse(fs.readFileSync(path.join(desktopDir, 'package.json'), 'utf8'));
fs.writeFileSync(
  path.join(appDir, 'package.json'),
  JSON.stringify(
    {
      name: 'framework-distiller',
      productName: 'Framework Distiller',
      version: desktopPkg.version,
      description: 'Framework Distiller learning studio',
      author: 'Rockson Arthur',
      main: 'main.mjs',
      type: 'module',
    },
    null,
    2
  )
);
console.log('desktop/app assembled:', fs.readdirSync(appDir).join(', '));
