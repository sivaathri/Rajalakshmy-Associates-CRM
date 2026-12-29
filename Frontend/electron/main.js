import { app, BrowserWindow, shell, dialog } from 'electron';
import electronUpdaterPkg from 'electron-updater';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged;
if (isDev) {
  process.env['ELECTRON_DISABLE_SECURITY_WARNINGS'] = 'true';
}

let mainWindow = null;

function createWindow() {
  const possibleIcons = [
    path.join(__dirname, '../build/icon.ico'),
    path.join(__dirname, '../public/icon.ico'),
    path.join(__dirname, '../dist/icon.ico'),
    path.join(__dirname, '../public/icon.png'),
    path.join(__dirname, '../dist/icon.png'),
    path.join(__dirname, '../public/logo.png'),
    path.join(__dirname, '../dist/logo.png')
  ];
  const iconPath = possibleIcons.find(p => fs.existsSync(p)) || path.join(__dirname, '../public/icon.png');

  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    show: false,
    title: 'Rajalakshmy Associates - CRM',
    icon: iconPath,
    backgroundColor: '#FAF6EF',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true
    }
  });

  // Protect sensitive KYC documents from OS screenshots / screen recording (Windows WDA_EXCLUDEFROMCAPTURE)
  try {
    mainWindow.setContentProtection(true);
  } catch (err) {
    console.warn('Failed to enable content protection:', err);
  }

  mainWindow.once('ready-to-show', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
    }
  });

  try {
    mainWindow.setIcon(iconPath);
  } catch (err) {
    console.warn('Failed to set window icon:', err);
  }

  // Developer Shortcuts: Only in dev mode
  if (isDev) {
    mainWindow.webContents.on('before-input-event', (event, input) => {
      if (input.type === 'keyDown') {
        if (
          input.key === 'F12' ||
          ((input.control || input.meta) && input.shift && input.key.toLowerCase() === 'i')
        ) {
          mainWindow.webContents.toggleDevTools();
          event.preventDefault();
        }

        if (
          input.key === 'F5' ||
          ((input.control || input.meta) && input.key.toLowerCase() === 'r')
        ) {
          mainWindow.reload();
          event.preventDefault();
        }
      }
    });
  }

  // Prevent unexpected navigation to external origins
  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    try {
      const parsed = new URL(targetUrl);
      const isAllowedDev = isDev && parsed.origin === 'http://localhost:5173';
      const isLocalFile = parsed.protocol === 'file:';
      if (!isAllowedDev && !isLocalFile) {
        event.preventDefault();
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
          shell.openExternal(targetUrl);
        }
      }
    } catch {
      event.preventDefault();
    }
  });

  // Make external HTTP(S) links open in default web browser; deny everything else
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        shell.openExternal(url);
      }
    } catch {
      // ignore invalid URL
    }
    return { action: 'deny' };
  });

  if (isDev) {
    // Development mode: load Vite dev server
    mainWindow.loadURL('http://localhost:5173');
    // mainWindow.webContents.openDevTools();
  } else {
    // Production mode: load built dist/index.html
    const indexPath = path.join(__dirname, '../dist/index.html');
    mainWindow.loadFile(indexPath);
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// App lifecycle
app.whenReady().then(() => {
  createWindow();

  // Automatic Background Update Checker for Client (Only in Packaged App)
  if (!isDev) {
    try {
      const autoUpdater = electronUpdaterPkg.autoUpdater || electronUpdaterPkg.default?.autoUpdater;
      if (!autoUpdater) return;

      autoUpdater.autoDownload = true;
      autoUpdater.autoInstallOnAppQuit = true;

      autoUpdater.on('update-available', (info) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          dialog.showMessageBox(mainWindow, {
            type: 'info',
            title: 'New Update Available',
            message: `A new version (v${info.version}) of Rajalakshmy Associates CRM is available. Downloading update in background...`,
            buttons: ['OK']
          });
        }
      });

      autoUpdater.on('update-downloaded', (info) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          dialog.showMessageBox(mainWindow, {
            type: 'question',
            title: 'Update Ready to Install',
            message: `Version v${info.version} has been downloaded. Restart the application now to apply the updates?`,
            buttons: ['Restart & Install Now', 'Later']
          }).then((result) => {
            if (result.response === 0) {
              autoUpdater.quitAndInstall();
            }
          });
        }
      });

      autoUpdater.on('error', (err) => {
        console.warn('Auto-updater notice:', err?.message || err);
      });

      autoUpdater.checkForUpdatesAndNotify().catch((err) => {
        console.warn('Update check failed:', err?.message);
      });
    } catch (err) {
      console.warn('Auto-updater initialization error:', err);
    }
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
