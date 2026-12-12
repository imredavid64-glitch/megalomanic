/**
 * Bridgekit Electron wrapper
 * Bundles Node.js + Bridgekit source, runs the setup wizard in a native window.
 */
const { app, BrowserWindow, Tray, Menu, nativeImage, dialog, shell, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');
const crypto = require('crypto');

let mainWindow = null;
let tray = null;
let bridgekitProcess = null;
let bridgekitUrl = null;
let bridgekitToken = null;
let isQuitting = false;

// Must run before the app is ready. Software rendering is plenty for a form wizard and avoids GPU-driver issues.
app.disableHardwareAcceleration();

const APP_NAME = 'Bridgekit';
const USER_DATA_DIR = path.join(app.getPath('userData'), 'bridgekit-runtime');
const BRIDGEKIT_HOME = path.join(USER_DATA_DIR, 'home');
const LOG_FILE = path.join(app.getPath('userData'), 'logs', 'main.log');

// Auto-updater: optional. Only active in installed builds (not dev, not the portable exe,
// which can't replace itself) and only if electron-updater was packaged.
let autoUpdater = null;
function setupUpdater() {
  // app-update.yml is only written into installer builds (NSIS/dmg/AppImage), not portable or unpacked ones.
  if (!app.isPackaged || process.env.PORTABLE_EXECUTABLE_DIR || !fs.existsSync(path.join(process.resourcesPath, 'app-update.yml'))) return;
  try {
    ({ autoUpdater } = require('electron-updater'));
  } catch (e) {
    log(`Auto-update unavailable: ${e.message}`);
    return;
  }
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  // Keep only the first line: HttpError messages embed the full response headers.
  const firstLine = (m) => String(m).split(/\r?\n/)[0].slice(0, 200);
  autoUpdater.logger = { info: (m) => log(firstLine(m)), warn: (m) => log(firstLine(m)), error: (m) => log(firstLine(m)), debug() {} };
  autoUpdater.on('checking-for-update', () => log('Checking for updates…'));
  autoUpdater.on('update-available', (info) => log(`Update available: ${info.version}`));
  autoUpdater.on('update-not-available', () => log('No updates available'));
  autoUpdater.on('error', (err) => log(`Updater error: ${err.message}`));
  autoUpdater.on('update-downloaded', (info) => {
    log(`Update downloaded: ${info.version}, will install on quit`);
    if (mainWindow) mainWindow.webContents.send('update-ready', info.version);
  });
}
function checkForUpdates() {
  if (autoUpdater) autoUpdater.checkForUpdatesAndNotify().catch((e) => log(`Update check failed: ${e.message}`));
}

function log(msg) {
  // The wizard URL carries a per-run session token; never persist it.
  const line = `[${new Date().toISOString()}] ${String(msg).replace(/([?&]t=)[A-Za-z0-9_-]+/g, '$1<redacted>')}`;
  console.log(line);
  try {
    fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true });
    fs.appendFileSync(LOG_FILE, line + '\n');
  } catch {}
  if (mainWindow) {
    mainWindow.webContents.send('log', line);
  }
}

function ensureDirs() {
  if (!fs.existsSync(USER_DATA_DIR)) fs.mkdirSync(USER_DATA_DIR, { recursive: true });
  if (!fs.existsSync(BRIDGEKIT_HOME)) fs.mkdirSync(BRIDGEKIT_HOME, { recursive: true });
}

function getBundledBridgekitPath() {
  // Dev: the project root. Packaged: bin/src/ui are asar-unpacked so the child process gets
  // a real directory to run in (a cwd inside app.asar is not a real directory).
  return app.isPackaged ? path.join(process.resourcesPath, 'app.asar.unpacked') : path.join(__dirname, '..');
}

/**
 * Packaged builds ship an official Node runtime in resources/node so users need no Node/npm.
 * Returns { nodeExe, binDir } to run Bridgekit with and to prepend to PATH (so the installer's
 * `npm install` finds the bundled npm). In dev we fall back to the Node on PATH.
 */
function getNodeRuntime() {
  if (app.isPackaged) {
    const dir = path.join(process.resourcesPath, 'node');
    const win = process.platform === 'win32';
    const binDir = win ? dir : path.join(dir, 'bin');
    const nodeExe = path.join(binDir, win ? 'node.exe' : 'node');
    if (!fs.existsSync(nodeExe)) throw new Error(`Bundled Node runtime missing: ${nodeExe}`);
    return { nodeExe, binDir };
  }
  return { nodeExe: process.platform === 'win32' ? 'node.exe' : 'node', binDir: null };
}

async function startBridgekit() {
  const bridgekitPath = getBundledBridgekitPath();
  log(`Starting Bridgekit from: ${bridgekitPath}`);

  const { nodeExe, binDir } = getNodeRuntime();
  const entryPoint = path.join(bridgekitPath, 'bin', 'bridgekit.mjs');

  if (!fs.existsSync(entryPoint)) {
    throw new Error(`Bridgekit entry point not found: ${entryPoint}`);
  }

  const env = { ...process.env, BRIDGEKIT_HOME, NODE_ENV: 'production' };
  delete env.ELECTRON_RUN_AS_NODE;
  if (binDir) env.PATH = binDir + path.delimiter + (process.env.PATH || '');
  log(`Using Node runtime: ${nodeExe}`);

  return new Promise((resolve, reject) => {
    bridgekitProcess = spawn(nodeExe, [entryPoint, '--no-open'], {
      cwd: bridgekitPath,
      env,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let outputBuffer = '';
    let resolved = false;

    const checkReady = (data) => {
      outputBuffer += data.toString();
      const urlMatch = outputBuffer.match(/http:\/\/127\.0\.0\.1:(\d+)\/\?t=([a-zA-Z0-9\-_]+)/);
      if (urlMatch && !resolved) {
        resolved = true;
        const port = urlMatch[1];
        const token = urlMatch[2];
        bridgekitUrl = `http://127.0.0.1:${port}`;
        bridgekitToken = token;
        const fullUrl = `${bridgekitUrl}/?t=${token}`;
        log(`Bridgekit wizard ready at ${fullUrl}`);
        resolve(fullUrl);
      }
    };

    bridgekitProcess.stdout.on('data', (data) => {
      log(`[bridgekit] ${data.toString().trim()}`);
      checkReady(data);
    });

    bridgekitProcess.stderr.on('data', (data) => {
      log(`[bridgekit:err] ${data.toString().trim()}`);
      checkReady(data);
    });

    bridgekitProcess.on('error', (err) => {
      if (!resolved) reject(err);
      log(`Bridgekit process error: ${err.message}`);
    });

    bridgekitProcess.on('exit', (code) => {
      log(`Bridgekit process exited with code ${code}`);
      bridgekitProcess = null;
      bridgekitUrl = null;
      bridgekitToken = null;
      if (!resolved) reject(new Error(`Bridgekit exited early (code ${code})`));
    });

    // Timeout after 180 seconds
    setTimeout(() => {
      if (!resolved) {
        reject(new Error('Bridgekit did not become ready in time'));
      }
    }, 180000);
  });
}

function stopBridgekit() {
  if (bridgekitProcess) {
    log('Stopping Bridgekit…');
    if (process.platform === 'win32') {
      spawn('taskkill', ['/PID', String(bridgekitProcess.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      bridgekitProcess.kill('SIGTERM');
    }
    bridgekitProcess = null;
    bridgekitUrl = null;
    bridgekitToken = null;
  }
}

function createWindow(url) {
  const iconPath = path.join(__dirname, 'assets', 'icon-128.png');
  const icon = fs.existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : undefined;

  mainWindow = new BrowserWindow({
    width: 1000,
    height: 720,
    minWidth: 900,
    minHeight: 640,
    title: APP_NAME,
    ...(icon ? { icon } : {}),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Load first: a hidden window only fires ready-to-show once it has content.
  mainWindow.once('ready-to-show', () => mainWindow.show());
  if (url) mainWindow.loadURL(url);

  mainWindow.on('close', (e) => {
    if (!isQuitting && process.platform !== 'linux') {
      e.preventDefault();
      mainWindow.hide();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // Open external links in browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  return mainWindow;
}

function createTray() {
  const iconPath = path.join(__dirname, 'assets', 'icon-32.png');
  const icon = fs.existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : nativeImage.createEmpty();

  tray = new Tray(icon.resize({ width: 16, height: 16 }));

  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'Open Bridgekit',
      click: () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        } else if (bridgekitUrl) {
          createWindow(`${bridgekitUrl}/?t=${bridgekitToken}`);
        } else {
          startApp();
        }
      },
    },
    {
      label: 'Launch Claude Code',
      click: async () => {
        if (!bridgekitUrl || !bridgekitToken) {
          dialog.showErrorBox('Not ready', 'Bridgekit is not running yet. Please open it first.');
          return;
        }
        try {
          const res = await fetch(`${bridgekitUrl}/api/launch`, {
            method: 'POST',
            headers: { 'x-bridgekit-token': bridgekitToken, 'content-type': 'application/json' },
            body: JSON.stringify({}),
          });
          const j = await res.json();
          if (!res.ok) throw new Error(j.error);
        } catch (err) {
          dialog.showErrorBox('Launch failed', err.message);
        }
      },
    },
    { type: 'separator' },
    {
      label: 'Check for Updates',
      click: () => checkForUpdates(),
    },
    { type: 'separator' },
    {
      label: 'Quit',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setToolTip(APP_NAME);
  tray.setContextMenu(contextMenu);

  tray.on('double-click', () => {
    if (mainWindow) {
      mainWindow.show();
      mainWindow.focus();
    } else if (bridgekitUrl) {
      createWindow(`${bridgekitUrl}/?t=${bridgekitToken}`);
    } else {
      startApp();
    }
  });
}

async function startApp() {
  ensureDirs();
  try {
    const url = await startBridgekit();
    if (!mainWindow) createWindow(url);
    else mainWindow.loadURL(url);
  } catch (err) {
    log(`Failed to start Bridgekit: ${err.message}`);
    dialog.showErrorBox('Bridgekit failed to start', err.message);
  }
}

app.whenReady().then(async () => {
  // Single instance lock
  const gotLock = app.requestSingleInstanceLock();
  if (!gotLock) {
    app.quit();
    return;
  }

  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  // Create tray
  createTray();

  // Auto-update check
  setupUpdater();
  checkForUpdates();

  // Start Bridgekit
  await startApp();
});

app.on('window-all-closed', () => {
  // On macOS, keep running in tray
  if (process.platform !== 'darwin') {
    isQuitting = true;
    stopBridgekit();
    app.quit();
  }
});

app.on('before-quit', () => {
  isQuitting = true;
  stopBridgekit();
});

app.on('activate', () => {
  if (mainWindow === null && bridgekitUrl) {
    createWindow(`${bridgekitUrl}/?t=${bridgekitToken}`);
  }
});

// IPC handlers
ipcMain.handle('get-version', () => app.getVersion());
ipcMain.handle('get-bridgekit-url', () => bridgekitUrl ? `${bridgekitUrl}/?t=${bridgekitToken}` : null);
ipcMain.on('restart-bridgekit', () => {
  stopBridgekit();
  startApp();
});
ipcMain.on('install-update', () => {
  if (autoUpdater) autoUpdater.quitAndInstall();
});