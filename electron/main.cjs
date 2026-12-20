// Voxa desktop shell. Runs the local Voxa server hidden and shows the UI in a
// native application window (no browser or Edge tab is involved).
const { app, BrowserWindow, Tray, Menu, nativeImage, ipcMain, session, desktopCapturer, dialog } = require('electron');
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');

const PORT = 3001;
const SERVER_URL = `http://127.0.0.1:${PORT}`;
const APP_ID = 'com.voxa.desktop';

app.setAppUserModelId(APP_ID);

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

let mainWindow = null;
let tray = null;
let serverProcess = null;
let quitting = false;
let pickerWindow = null;
let pickerResolve = null;

function iconFile() {
  const candidates = [
    process.resourcesPath ? path.join(process.resourcesPath, 'icon.ico') : '',
    path.join(__dirname, '..', 'assets', 'icon.ico'),
  ];
  return candidates.find((item) => item && fs.existsSync(item));
}

function serverExe() {
  const candidates = [
    process.resourcesPath ? path.join(process.resourcesPath, 'VoxaServer.exe') : '',
    path.join(__dirname, '..', 'release', 'Voxa.exe'),
  ];
  return candidates.find((item) => item && fs.existsSync(item));
}

function ping() {
  return new Promise((resolve) => {
    const req = http.get(SERVER_URL + '/api/ping', { timeout: 700 }, (res) => {
      let body = '';
      res.on('data', (chunk) => (body += chunk));
      res.on('end', () => resolve(res.statusCode === 200 && /voxa/i.test(body)));
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function ensureServer() {
  if (await ping()) return true;
  const exe = serverExe();
  if (!exe) return false;
  try {
    serverProcess = spawn(exe, [], {
      cwd: path.dirname(exe),
      windowsHide: true,
      stdio: 'ignore',
      env: { ...process.env, PORT: String(PORT), ORBIT_NO_WINDOW: '1', VOXA_DESKTOP: '1' },
    });
    serverProcess.on('exit', () => {
      serverProcess = null;
    });
  } catch {
    return false;
  }
  for (let i = 0; i < 100; i++) {
    if (await ping()) return true;
    if (!serverProcess) break;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  return ping();
}

async function shutdownServer() {
  const proc = serverProcess;
  if (!proc) return;
  try {
    await fetch(SERVER_URL + '/api/shutdown', { method: 'POST' });
  } catch {
    // The server may already be stopped.
  }
  await new Promise((resolve) => setTimeout(resolve, 500));
  try {
    if (!proc.killed) proc.kill();
  } catch {
    // ignore
  }
  serverProcess = null;
}

// ---------------------------------------------------------------------------
// Screen picker (own window; lists screens and app windows only)
// ---------------------------------------------------------------------------

function pickerSources(all) {
  return all
    .filter((source) => {
      if (source.id.startsWith('screen:')) return true;
      const name = (source.name || '').trim();
      if (!name) return false;
      if (name === 'Voxa' || name === 'Ekran paylaş' || name === 'Ekranını paylaş') return false;
      return true;
    })
    .map((source) => {
      const isScreen = source.id.startsWith('screen:');
      return {
        id: source.id,
        name: isScreen ? `Ekran ${Number(source.id.split(':')[1] || 0) + 1}` : source.name,
        thumbnail: source.thumbnail && !source.thumbnail.isEmpty() ? source.thumbnail.toDataURL() : '',
        appIcon: source.appIcon && !source.appIcon.isEmpty() ? source.appIcon.toDataURL() : '',
        isScreen,
      };
    });
}

function finishPicker(id) {
  const resolve = pickerResolve;
  pickerResolve = null;
  const win = pickerWindow;
  pickerWindow = null;
  if (win && !win.isDestroyed()) win.destroy();
  if (resolve) resolve(id || null);
}

function openPicker(sources) {
  if (pickerWindow) {
    pickerWindow.focus();
    return new Promise((resolve) => {
      const previous = pickerResolve;
      pickerResolve = (value) => {
        if (previous) previous(null);
        resolve(value);
      };
    });
  }
  return new Promise((resolve) => {
    pickerResolve = resolve;
    pickerWindow = new BrowserWindow({
      parent: mainWindow || undefined,
      modal: !!mainWindow,
      width: 860,
      height: 640,
      minWidth: 640,
      minHeight: 460,
      minimizable: false,
      maximizable: false,
      title: 'Ekran paylaş',
      backgroundColor: '#0e090c',
      icon: iconFile(),
      autoHideMenuBar: true,
      show: false,
      webPreferences: {
        preload: path.join(__dirname, 'preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
      },
    });
    pickerWindow.removeMenu();
    pickerWindow.once('ready-to-show', () => {
      if (pickerWindow) pickerWindow.show();
    });
    pickerWindow.on('closed', () => {
      const pending = pickerResolve;
      pickerResolve = null;
      pickerWindow = null;
      if (pending) pending(null);
    });
    pickerWindow.webContents.once('did-finish-load', () => {
      if (pickerWindow) pickerWindow.webContents.send('voxa:picker-sources', sources);
    });
    pickerWindow.loadFile(path.join(__dirname, 'picker.html'));
  });
}

async function chooseSource() {
  const all = await desktopCapturer.getSources({
    types: ['screen', 'window'],
    thumbnailSize: { width: 320, height: 180 },
    fetchWindowIcons: true,
  });
  const list = pickerSources(all);
  if (list.length === 0) return null;
  const pickedId = await openPicker(list);
  if (!pickedId) return null;
  return all.find((source) => source.id === pickedId) || null;
}

ipcMain.handle('voxa:pick-screen', async () => {
  try {
    const source = await chooseSource();
    return source ? source.id : null;
  } catch {
    return null;
  }
});
ipcMain.on('voxa:picker-choose', (_event, id) => finishPicker(typeof id === 'string' ? id : null));
ipcMain.on('voxa:picker-cancel', () => finishPicker(null));

function setupSession() {
  const ses = session.defaultSession;
  const allowed = ['media', 'display-capture', 'notifications', 'clipboard-read', 'clipboard-sanitized-write', 'fullscreen'];
  ses.setPermissionRequestHandler((_wc, permission, callback) => callback(allowed.includes(permission)));
  ses.setPermissionCheckHandler((_wc, permission) => allowed.includes(permission));
  // Fallback for navigator.mediaDevices.getDisplayMedia, using the same picker.
  ses.setDisplayMediaRequestHandler(async (_request, callback) => {
    try {
      const source = await chooseSource();
      if (source) callback({ video: source });
      else callback({});
    } catch {
      callback({});
    }
  });
}

// ---------------------------------------------------------------------------
// Window, tray, lifecycle
// ---------------------------------------------------------------------------

function showMainWindow() {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function showTray(balloon) {
  if (tray) return;
  try {
    const img = nativeImage.createFromPath(iconFile());
    tray = new Tray(img);
  } catch {
    return;
  }
  tray.setToolTip('Voxa - arka planda çalışıyor');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Voxa'yı Aç", click: () => showMainWindow() },
      { type: 'separator' },
      { label: 'Çıkış', click: () => void quitApp() },
    ]),
  );
  tray.on('double-click', () => showMainWindow());
  if (balloon && process.platform === 'win32') {
    try {
      tray.displayBalloon({ title: 'Voxa', content: 'Voxa arka planda çalışıyor. Açmak için simgeye tıkla.', iconType: 'info' });
    } catch {
      // ignore
    }
  }
}

async function quitApp() {
  if (quitting) return;
  quitting = true;
  if (tray) {
    try {
      tray.destroy();
    } catch {
      // ignore
    }
    tray = null;
  }
  await shutdownServer();
  app.quit();
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1000,
    minHeight: 640,
    backgroundColor: '#0e090c',
    title: 'Voxa',
    icon: iconFile(),
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
    },
  });
  mainWindow.removeMenu();
  mainWindow.once('ready-to-show', () => mainWindow && mainWindow.show());
  // Keep the native window title instead of the page title.
  mainWindow.on('page-title-updated', (event) => event.preventDefault());
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(SERVER_URL)) event.preventDefault();
  });
  mainWindow.webContents.on('did-fail-load', () => {
    setTimeout(() => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.loadURL(SERVER_URL + '/');
    }, 700);
  });
  mainWindow.on('close', (event) => {
    if (quitting) return;
    event.preventDefault();
    if (!mainWindow) return;
    mainWindow.webContents
      .executeJavaScript("localStorage.getItem('voxa.keepRunningInBackground') !== 'false'")
      .then((keep) => {
        if (keep) {
          if (mainWindow) mainWindow.hide();
          showTray(false);
        } else {
          void quitApp();
        }
      })
      .catch(() => {
        if (mainWindow) mainWindow.hide();
        showTray(false);
      });
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
  mainWindow.loadURL(SERVER_URL + '/');
}

app.on('second-instance', () => showMainWindow());

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  setupSession();
  const ok = await ensureServer();
  if (!ok) {
    dialog.showErrorBox('Voxa', 'Voxa sunucusu başlatılamadı. Uygulamayı yeniden yüklemeyi dene.');
    quitting = true;
    app.quit();
    return;
  }
  createMainWindow();
});

app.on('before-quit', () => {
  quitting = true;
});

app.on('window-all-closed', () => {
  // The app keeps running in the tray until the user quits it.
});

app.on('activate', () => showMainWindow());
