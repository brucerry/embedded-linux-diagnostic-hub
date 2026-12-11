import assert from 'node:assert/strict';
import {access,mkdir,mkdtemp,writeFile,rm} from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const root=process.cwd(), req=createRequire(path.join(root,'package.json'));
const exe=path.join(root,'node_modules/electron/dist/electron');
assert.ok(process.platform==='linux' && process.getuid()>0);
await access(exe,constants.X_OK);
assert.match(process.env.DISPLAY??'',/^:[1-9][0-9]+$/);
assert.match(process.env.XAUTHORITY??'',/^\/tmp\//);
const work=await mkdtemp('/tmp/owned-hub-minimal-electron.');
let running;
try {
    await writeFile(path.join(work,'package.json'),JSON.stringify({name:'hub-diagnostic-control',main:'main.cjs'}));
    await writeFile(path.join(work,'main.cjs'),`const {app,BrowserWindow}=require('electron');let win;
app.whenReady().then(async()=>{win=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});await win.loadURL('about:blank');});`);
    for(const d of ['profile','xdg-config','xdg-cache','xdg-data'])await mkdir(path.join(work,d),{mode:0o700});
    running=await req('@playwright/test')._electron.launch({executablePath:exe,chromiumSandbox:true,
        args:[work,'--user-data-dir='+path.join(work,'profile')],timeout:15000,
        env:{PATH:process.env.PATH,HOME:work,DISPLAY:process.env.DISPLAY,XAUTHORITY:process.env.XAUTHORITY,
            XDG_CONFIG_HOME:path.join(work,'xdg-config'),XDG_CACHE_HOME:path.join(work,'xdg-cache'),
            XDG_DATA_HOME:path.join(work,'xdg-data')}});
    await running.firstWindow({timeout:10000});
    const safe=await running.evaluate(({BrowserWindow})=>{
        const p=BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences();
        return p.sandbox===true&&p.contextIsolation===true&&p.nodeIntegration===false;
    });
    assert.equal(safe,true);
    const child=running.process();
    await running.close(); running=undefined;
    assert.equal(child.exitCode,0);
    console.log('HUB_MINIMAL_ELECTRON_WINDOW_READY=1');
}finally{try{if(running)await running.close();}finally{await rm(work,{recursive:true});}}
