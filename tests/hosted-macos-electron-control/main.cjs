'use strict';
const { app, BrowserWindow } = require('electron');
let window;
app.whenReady().then(async () => {
  if (process.versions.electron !== '44.5.1') throw new Error('unexpected Electron');
  window = new BrowserWindow({
    width: 480, height: 280, show: false,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  await window.loadURL('data:text/html;charset=utf-8,%3Ctitle%3EElectron%20control%3C%2Ftitle%3E');
  window.show();
}).catch(() => app.exit(1));
app.on('window-all-closed', () => app.quit());
