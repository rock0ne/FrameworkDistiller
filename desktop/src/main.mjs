// Framework Distiller — Windows desktop shell (Electron).
// Runs the app's own Express server (server.mjs, bundled from server.ts) inside this
// process, bound to 127.0.0.1 on a fixed port so the browser storage origin stays the
// same between launches (the library lives in IndexedDB/localStorage for that origin).
import { app, BrowserWindow, Menu, Notification, Tray, dialog, ipcMain, nativeImage, safeStorage, shell } from 'electron';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HOST = '127.0.0.1';
const PORT = 47831;
const ORIGIN = `http://${HOST}:${PORT}`;

if (!app.requestSingleInstanceLock()) {
  app.quit();
}

let mainWindow = null;
let keyWindow = null;
let tray = null;
// 1.0.8: closing the window hides it to the tray; only Quit (tray, File menu) ends the app.
let quitting = false;
let trayHintShown = false;

// ---------- settings (Gemini key stored encrypted with Windows DPAPI via safeStorage) ----------
const configPath = () => path.join(app.getPath('userData'), 'config.json');

function readConfig() {
  try {
    return JSON.parse(fs.readFileSync(configPath(), 'utf8'));
  } catch {
    return {};
  }
}

function writeConfig(cfg) {
  fs.mkdirSync(path.dirname(configPath()), { recursive: true });
  fs.writeFileSync(configPath(), JSON.stringify(cfg, null, 2), 'utf8');
}

const PROVIDERS = ['gemini', 'anthropic', 'openai'];
const ENV_KEY = { gemini: 'GEMINI_API_KEY', anthropic: 'ANTHROPIC_API_KEY', openai: 'OPENAI_API_KEY' };

// Keys are only ever written encrypted (Windows DPAPI via safeStorage). If encryption is
// unavailable the save is refused instead of falling back to plain text on disk.
function encrypt(value) {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Windows could not encrypt the key, so it was not saved. Set the key as an environment variable instead (GEMINI_API_KEY, ANTHROPIC_API_KEY or OPENAI_API_KEY).');
  }
  return { v: safeStorage.encryptString(value).toString('base64'), enc: true };
}

function decrypt(entry) {
  if (!entry || !entry.v) return '';
  try {
    if (entry.enc) return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(Buffer.from(entry.v, 'base64')) : '';
    // A plain-text key saved by an older build: use it this time; saveSettings re-encrypts it.
    return entry.v;
  } catch {
    return '';
  }
}

/** Re-encrypts plain-text keys left by older builds, once encryption is available. */
function upgradePlainKeys() {
  if (!safeStorage.isEncryptionAvailable()) return;
  const cfg = readConfig();
  let changed = false;
  for (const p of PROVIDERS) {
    const entry = cfg.keys?.[p];
    if (entry && entry.v && !entry.enc) {
      cfg.keys[p] = encrypt(entry.v);
      changed = true;
    }
  }
  if (changed) writeConfig(cfg);
}

/** Pushes saved provider settings into the environment the local server reads. */
function applySettingsToEnv() {
  const cfg = readConfig();
  process.env.AI_PROVIDER = PROVIDERS.includes(cfg.provider) ? cfg.provider : 'gemini';
  for (const p of PROVIDERS) {
    const key = decrypt(cfg.keys?.[p]);
    if (key) process.env[ENV_KEY[p]] = key;
  }
  if (cfg.models?.anthropic) process.env.ANTHROPIC_MODEL = cfg.models.anthropic;
  if (cfg.models?.openai) process.env.OPENAI_MODEL = cfg.models.openai;
}

function settingsStatus() {
  const cfg = readConfig();
  const hasKey = {};
  for (const p of PROVIDERS) hasKey[p] = Boolean(process.env[ENV_KEY[p]]);
  return {
    provider: PROVIDERS.includes(cfg.provider) ? cfg.provider : 'gemini',
    hasKey,
    models: { anthropic: cfg.models?.anthropic || '', openai: cfg.models?.openai || '' },
  };
}

function saveSettings(input) {
  const cfg = readConfig();
  cfg.keys = cfg.keys || {};
  cfg.models = cfg.models || {};
  if (PROVIDERS.includes(input?.provider)) cfg.provider = input.provider;
  for (const p of PROVIDERS) {
    const k = typeof input?.keys?.[p] === 'string' ? input.keys[p].trim() : '';
    if (k) cfg.keys[p] = encrypt(k);
  }
  for (const p of Array.isArray(input?.clear) ? input.clear : []) {
    if (PROVIDERS.includes(p)) delete cfg.keys[p];
  }
  for (const p of ['anthropic', 'openai']) {
    if (typeof input?.models?.[p] === 'string') cfg.models[p] = input.models[p].trim();
  }
  cfg.keyPromptSeen = true;
  writeConfig(cfg);
}

function anyKeySaved() {
  return PROVIDERS.some((p) => Boolean(process.env[ENV_KEY[p]]));
}

// ---------- local server ----------
function portIsFree(port) {
  return new Promise((resolve) => {
    const tester = net
      .createServer()
      .once('error', () => resolve(false))
      .once('listening', () => tester.close(() => resolve(true)))
      .listen(port, HOST);
  });
}

async function waitForHealth(timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${ORIGIN}/api/health`, { cache: 'no-store' });
      if (res.ok) return true;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

async function startServer() {
  if (!(await portIsFree(PORT))) {
    dialog.showErrorBox(
      'Framework Distiller',
      `Port ${PORT} on this PC is already in use by another program, so the app's local engine can't start. Close that program and open Framework Distiller again.`
    );
    app.quit();
    return false;
  }
  process.env.NODE_ENV = 'production';
  process.env.HOST = HOST;
  process.env.PORT = String(PORT);
  try {
    upgradePlainKeys();
  } catch {
    // leave the old entry; it still works for this session
  }
  applySettingsToEnv();
  await import(pathToFileURL(path.join(__dirname, 'server.mjs')).href);
  const up = await waitForHealth();
  if (!up) {
    dialog.showErrorBox('Framework Distiller', 'The local engine did not start. Try opening the app again.');
    app.quit();
    return false;
  }
  return true;
}

// ---------- windows ----------
function openKeyWindow() {
  if (keyWindow) {
    keyWindow.focus();
    return;
  }
  keyWindow = new BrowserWindow({
    width: 520,
    height: 640,
    resizable: false,
    minimizable: false,
    maximizable: false,
    parent: mainWindow ?? undefined,
    modal: Boolean(mainWindow),
    title: 'AI provider & API keys',
    backgroundColor: '#0b0f14',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
    },
  });
  keyWindow.loadFile(path.join(__dirname, 'key.html'));
  keyWindow.on('closed', () => {
    keyWindow = null;
  });
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 960,
    minHeight: 640,
    title: 'Framework Distiller',
    backgroundColor: '#0b0f14',
    icon: path.join(__dirname, 'icon.png'),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'app-preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      // Keep reading aloud and alert checks at full speed while minimised or in the tray.
      backgroundThrottling: false,
    },
  });

  mainWindow.on('close', (event) => {
    if (quitting) return;
    event.preventDefault();
    mainWindow.hide();
    if (!trayHintShown && Notification.isSupported()) {
      trayHintShown = true;
      new Notification({
        title: 'Framework Distiller is still running',
        body: 'Reading aloud and security alerts carry on. Use the tray icon to open it again or to quit.',
        silent: true,
      }).show();
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url) && !url.startsWith(ORIGIN)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(ORIGIN)) {
      event.preventDefault();
      if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    }
  });

  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
  mainWindow.loadURL(`${ORIGIN}/`);
}

function showMainWindow() {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function quitApp() {
  quitting = true;
  app.quit();
}

// The page pauses or resumes whichever player is reading (Listen or the reader).
function togglePlayback() {
  mainWindow?.webContents.send('media:toggle');
}

function createTray() {
  const icon = nativeImage.createFromPath(path.join(__dirname, 'icon.png')).resize({ width: 16, height: 16 });
  tray = new Tray(icon);
  tray.setToolTip('Framework Distiller');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open Framework Distiller', click: () => showMainWindow() },
      { label: 'Play / pause reading', click: () => togglePlayback() },
      { type: 'separator' },
      { label: 'Quit', click: () => quitApp() },
    ])
  );
  tray.on('click', () => showMainWindow());
}

function buildMenu() {
  const template = [
    {
      label: 'File',
      submenu: [
        { label: 'AI provider & API keys…', click: () => openKeyWindow() },
        { type: 'separator' },
        { label: 'Open data folder', click: () => shell.openPath(app.getPath('userData')) },
        { type: 'separator' },
        { label: 'Quit', accelerator: 'Ctrl+Q', click: () => quitApp() },
      ],
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        { role: 'toggleDevTools' },
      ],
    },
    {
      label: 'Help',
      submenu: [
        {
          label: 'About Framework Distiller',
          click: () =>
            dialog.showMessageBox({
              type: 'info',
              title: 'Framework Distiller',
              message: `Framework Distiller ${app.getVersion()}`,
              detail:
                'Your library is stored on this PC. AI features use your own Gemini, Claude or ChatGPT API key (File > AI provider & API keys…). Offline features work without a key.',
            }),
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---------- IPC for the key window ----------
ipcMain.handle('key:status', () => settingsStatus());
ipcMain.handle('key:open', () => openKeyWindow());
ipcMain.handle('key:save', (_e, input) => {
  saveSettings(input);
  // The server caches AI clients, so restart cleanly to apply the new settings everywhere.
  app.relaunch();
  app.exit(0);
});
ipcMain.handle('key:skip', () => {
  const cfg = readConfig();
  cfg.keyPromptSeen = true;
  writeConfig(cfg);
  keyWindow?.close();
});

ipcMain.handle('app:show', () => showMainWindow());

// ---------- 1.1.0: sync token and passphrase, encrypted with Windows DPAPI ----------
const SECRET_NAMES = new Set(['fd.sync.token', 'fd.sync.passphrase']);
ipcMain.handle('secret:get', (_e, name) => {
  if (!SECRET_NAMES.has(name)) return null;
  return decrypt(readConfig().secrets?.[name]) || null;
});
ipcMain.handle('secret:set', (_e, name, value) => {
  if (!SECRET_NAMES.has(name) || typeof value !== 'string') throw new Error('Unknown secret');
  const cfg = readConfig();
  cfg.secrets = { ...(cfg.secrets || {}), [name]: encrypt(value) };
  writeConfig(cfg);
});
ipcMain.handle('secret:remove', (_e, name) => {
  const cfg = readConfig();
  if (cfg.secrets) delete cfg.secrets[name];
  writeConfig(cfg);
});

app.on('second-instance', () => showMainWindow());
app.on('before-quit', () => {
  quitting = true;
});

// Windows shows app notifications (study alerts, new feed items) only for a known app id.
if (process.platform === 'win32') app.setAppUserModelId('uk.cybertecpro.frameworkdistiller');

app.whenReady().then(async () => {
  buildMenu();
  const ok = await startServer();
  if (!ok) return;
  createMainWindow();
  createTray();
  const cfg = readConfig();
  if (!anyKeySaved() && !cfg.keyPromptSeen) {
    mainWindow.once('ready-to-show', () => openKeyWindow());
  }
});

// The main window only really closes when quitting; the tray keeps the app alive otherwise.
app.on('window-all-closed', () => {
  if (quitting) app.quit();
});
