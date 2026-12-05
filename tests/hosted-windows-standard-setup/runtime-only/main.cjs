'use strict';
const {app,BrowserWindow} = require('electron');
const path = require('node:path');
const profile = path.join(app.getPath('appData'), 'HubRuntimeOnlyControl');
require('node:fs').mkdirSync(profile);
app.setPath('userData', profile);
let window;
const mark = (phase) => process.stdout.write('HUB_RUNTIME_ONLY_'+phase+'\n');
app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => mark('WILL_QUIT'));
app.whenReady().then(async () => {
    window = new BrowserWindow({show:false,width:400,height:260,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});
    await window.loadURL('about:blank');
    window.setTitle('Diagnostic Hub Runtime Control');
    window.show();
    mark('WINDOW_SHOWN');
}).catch(() => {
    mark('BOOT_FAILED');
    app.exit(1);
});
