'use strict';
const a=require('node:assert/strict'),fs=require('node:fs');
const phases=['driver','before-launch','electron-launched','app-window','package-admitted','peer-open','clean-start','connect','old-automation-open','old-transport-selected','old-command-entered','old-timing-set','old-run-clicked','peer-loss-observed','preload-disarmed','interrupt','reconnect-overview','reconnect-cleared-badge','reconnect-dialog','reconnect-submit','reconnect-authenticated','reconnect-lifetime','reconnect','new-automation-open','new-transport-selected','new-command-entered','new-timing-set','new-run-clicked','new-capture-verified','recover','disconnect','peer-closed','before-app-close','app-closed','mount-released'];
function marker(file){
    if(!file) return ()=>{};
    a.ok(file.endsWith('/stages.txt'));
    let index=0;
    return phase=>{
        a.equal(phase,phases[index++],'Out of order AppImage driver phase');
        fs.appendFileSync(file,phase+'\n',{encoding:'utf8',mode:0o600,flag:'a'});
    };
}
function last(file){
    let rows=[];
    try{
        const st=fs.lstatSync(file);
        a.ok(st.isFile()&&st.uid===process.getuid()&&st.size<=1024);
        rows=fs.readFileSync(file,'utf8').trim().split('\n').filter(Boolean);
        a.deepEqual(rows,phases.slice(0,rows.length));
    }catch(e){if(e.code!=='ENOENT')throw e;}
    return rows.at(-1)??'pre-driver';
}
module.exports={marker,last,phases};
