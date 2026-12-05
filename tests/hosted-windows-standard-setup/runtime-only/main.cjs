'use strict';
const {app,BrowserWindow,ipcMain}=require('electron');
const path=require('node:path');
const profile=path.join(app.getPath('appData'),'HubRuntimeOnlyControl');
require('node:fs').mkdirSync(profile);
app.setPath('userData',profile);
let window;
const mark=phase=>process.stdout.write('HUB_RUNTIME_ONLY_'+phase+'\n');
app.on('window-all-closed',()=>app.quit());
app.on('will-quit',()=>mark('WILL_QUIT'));
const reasons=new Map([
 ['epoch','Renderer changed during capture initialization.'],
 ['frame','Untrusted application frame.'],
 ['quit','Diagnostic Hub is shutting down.']
]);
app.whenReady().then(async()=>{
    window=new BrowserWindow({show:false,width:400,height:260,webPreferences:{
        sandbox:true,contextIsolation:true,nodeIntegration:false,preload:path.join(__dirname,'preload.cjs')
    }});
    const fromCurrent=e=>e.sender===window.webContents&&e.senderFrame===window.webContents.mainFrame;
    ipcMain.handle('hub:capture',(event,key)=>{
        if(!fromCurrent(event)||!reasons.has(key))throw Error('Unverified synthetic sender.');
        throw Error(reasons.get(key));
    });
    let timer;
    try{
        const receipt=new Promise(resolve=>{
            timer=setTimeout(()=>resolve(false),10000);
            ipcMain.once('fixture:result',(event,passed)=>resolve(fromCurrent(event)&&passed===true));
        });
        await window.loadURL('about:blank');
        if(await receipt!==true)throw Error('Synthetic fixture did not exercise the four rejections.');
    }finally{clearTimeout(timer)}
    window.setTitle('Diagnostic Hub Runtime Control');
    window.show();
    mark('WINDOW_SHOWN');
}).catch(()=>{mark('BOOT_FAILED');app.exit(1)});
