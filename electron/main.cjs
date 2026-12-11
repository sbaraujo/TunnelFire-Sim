const { app, BrowserWindow } = require('electron');
const path = require('path');
const { spawn } = require('child_process');
const http = require('http');

let mainWindow = null;
let serverProcess = null;

const APP_PORT = 3000;
const ICON_PATH = path.join(
  __dirname,
  '..',
  'public',
  'assets',
  'aistudio',
  'homeworkdirartifactsimagine_images513514f1-e200-493e-818b-c92b8a-2_3dde8eb8.jpg'
);

function waitForServer(url, timeoutMs = 15000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const check = () => {
      http
        .get(url, (res) => {
          res.resume();
          resolve();
        })
        .on('error', () => {
          if (Date.now() - started > timeoutMs) {
            reject(new Error('Tempo limite aguardando servidor SQLite local.'));
          } else {
            setTimeout(check, 250);
          }
        });
    };
    check();
  });
}

function startLocalBackend() {
  const rootDir = path.join(__dirname, '..');
  const dataDir = process.env.SYGMA_PORTABLE_DIR
    ? path.join(process.env.SYGMA_PORTABLE_DIR, 'data')
    : path.join(app.getPath('userData'), 'data');

  serverProcess = spawn(
    process.platform === 'win32' ? 'npx.cmd' : 'npx',
    ['tsx', 'server.ts'],
    {
      cwd: rootDir,
      env: {
        ...process.env,
        NODE_ENV: 'production',
        SYGMA_DATA_DIR: dataDir,
      },
      stdio: 'ignore',
    }
  );
}

async function createWindow() {
  startLocalBackend();
  await waitForServer(`http://127.0.0.1:${APP_PORT}/api/health`);

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 720,
    title: 'SYGMA TUNNEL FIRE & EVACUATION AI — SYGMA SMS AIS',
    icon: ICON_PATH,
    backgroundColor: '#050C16',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  await mainWindow.loadURL(`http://127.0.0.1:${APP_PORT}`);
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (serverProcess) {
    serverProcess.kill();
    serverProcess = null;
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
