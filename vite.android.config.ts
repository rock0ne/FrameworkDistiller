// Android (Capacitor) build of Framework Distiller.
// Same React app as vite.config.ts, but: no service worker, and server.ts runs inside
// the WebView through mobile/bootstrap.ts with small stand-ins for Node modules.
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite';

// The app version shown in Settings comes from the desktop package (kept in step with Android).
const appVersion = JSON.parse(fs.readFileSync(path.resolve(__dirname, 'desktop/package.json'), 'utf8')).version;

let outDir: string | undefined;

// FD_EDITION=private builds the owner-only edition with sign-in and sync; anything else is the free public edition.
const editionFile = path.resolve(__dirname, process.env.FD_EDITION === 'private' ? 'src/edition.private.ts' : 'src/edition.public.ts');


const shim = (f: string) => path.resolve(__dirname, 'mobile/shims', f);

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'android-entry',
      transformIndexHtml: {
        order: 'pre',
        handler: (html: string) => html.replace('/src/main.tsx', '/mobile/bootstrap.ts'),
      },
    },
    {
      // 1.0.5: Android speaks with the native voice (NativeVoicePlugin), so the WebView copy of
      // Kokoro in public/kokoro (444 MB) is left out of the app.
      name: 'android-no-web-kokoro',
      apply: 'build',
      writeBundle(options) {
        outDir = options.dir;
      },
      closeBundle() {
        if (outDir) fs.rmSync(path.join(outDir, 'kokoro'), { recursive: true, force: true });
      },
    },
  ],
  resolve: {
    alias: [
      { find: /^virtual:pwa-register$/, replacement: shim('pwa-register.ts') },
      { find: /^express$/, replacement: shim('express.ts') },
      { find: /^multer$/, replacement: shim('multer.ts') },
      { find: /^dotenv\/config$/, replacement: shim('dotenv.ts') },
      { find: /^(node:)?http$/, replacement: shim('http.ts') },
      { find: /^(node:)?fs$/, replacement: shim('fs.ts') },
      { find: /^(node:)?path$/, replacement: shim('path.ts') },
      { find: /^(node:)?url$/, replacement: shim('url.ts') },
      { find: /^(node:)?crypto$/, replacement: shim('crypto.ts') },
      { find: /^(node:)?dns$/, replacement: shim('dns.ts') },
      { find: /^mammoth$/, replacement: path.resolve(__dirname, 'node_modules/mammoth/mammoth.browser.js') },
      { find: /^@edition$/, replacement: editionFile },
      { find: '@', replacement: path.resolve(__dirname, '.') },
    ],
  },
  worker: { format: 'es' },
  define: {
    'process.env.DISABLE_HMR': '"true"',
    __APP_VERSION__: JSON.stringify(appVersion),
  },
  build: {
    outDir: 'dist-android',
    emptyOutDir: true,
    target: 'es2022',
    chunkSizeWarningLimit: 8000,
  },
});
