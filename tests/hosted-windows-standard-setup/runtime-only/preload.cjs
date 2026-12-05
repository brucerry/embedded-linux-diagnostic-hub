'use strict';
const {ipcRenderer}=require('electron');
const attempts=[
    ['hub:capture','epoch','Renderer changed during capture initialization.'],
    ['hub:capture','frame','Untrusted application frame.'],
    ['hub:capture','quit','Diagnostic Hub is shutting down.'],
    ['hub:fixture-missing','missing',"No handler registered for 'hub:fixture-missing'"]
];
(async()=>{
    for(const [channel,key,reason] of attempts){
        let expected=false;
        try{await ipcRenderer.invoke(channel,key)}catch(e){expected=String(e.message).endsWith(reason)}
        if(!expected){ipcRenderer.send('fixture:result',false);return}
    }
    ipcRenderer.send('fixture:result',true);
})().catch(()=>ipcRenderer.send('fixture:result',false));
