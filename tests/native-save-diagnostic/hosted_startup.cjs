const { app, BrowserWindow } = require('electron');
let window;
app.whenReady().then(async () => {
    window = new BrowserWindow({show:true,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});
    await window.loadURL('data:text/html,<title>Private startup fixture</title>');
    if (!window.isVisible()) throw new Error('Private fixture window is hidden');
    console.log('PRIVATE_SANDBOXED_WINDOW_VISIBILITY_OK');
    window.close();
}).catch(() => app.exit(1));
app.on('window-all-closed', () => app.quit());
