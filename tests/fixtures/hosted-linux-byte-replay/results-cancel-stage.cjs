'use strict';
const a=require('node:assert/strict'),fs=require('node:fs');
const phases=['driver','before-launch','electron-launched','app-window','package-admitted',
    'results-save-confirmed','results-writer-held','results-ui-cancel','results-writer-release',
    'results-retry','before-app-close','app-closed','mount-released'];
function marker(file){
    a.ok(typeof file==='string'&&file.endsWith('/stages.txt'));
    let i=0;
    return phase=>{
        a.equal(phase,phases[i++],'Unexpected Results Cancel driver stage');
        fs.appendFileSync(file,phase+'\n',{encoding:'utf8',mode:0o600,flag:'a'});
    };
}
module.exports={marker,phases};
