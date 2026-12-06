'use strict';
const a=require('node:assert/strict'),fs=require('node:fs');
const phases=['driver','before-launch','electron-launched','app-window','package-admitted',
    'results-save-confirmed','results-writer-held','results-ui-cancel','results-writer-release',
    'results-retry','before-app-close','app-closed','mount-released'];
function marker(file,quitMode,failureMode,cleanupMode,tailMode=false){
    a.ok(quitMode===undefined||quitMode==='save'||quitMode==='cancel');
    a.ok(failureMode===undefined||failureMode==='plain'||failureMode==='cancel');
    a.ok(cleanupMode===undefined||cleanupMode==='plain'||cleanupMode==='cancel');
    const order=cleanupMode?[...phases.slice(0,6),'results-cleanup-held',
        ...(cleanupMode==='cancel'?['results-ui-cancel']:[]),
        'results-cleanup-release','results-cleanup-warning','results-retry',...phases.slice(-3)]:
        failureMode?[...phases.slice(0,7),...(failureMode==='cancel'?['results-ui-cancel']:[]),
        'results-writer-release','results-export-error','results-retry',...phases.slice(-3)]:
        quitMode?[...phases.slice(0,7),...(quitMode==='cancel'?['results-ui-cancel']:[]),
        'results-quit-request','results-quit-waiting','results-writer-release','results-quit-exit',
        ...phases.slice(-3)]:[...phases];
    if(tailMode) order.splice(5,0,'tail-seed-start','tail-seed-ready',
        ...(!failureMode?['tail-catalog-before-query','tail-search-late-marker','tail-save-json','tail-save-csv',
            'tail-save-markdown','tail-save-text','tail-clear-decoy']:[]));
    a.ok(typeof file==='string'&&file.endsWith('/stages.txt'));
    let i=0;
    return phase=>{
        a.equal(phase,order[i++],'Unexpected Results Cancel driver stage');
        fs.appendFileSync(file,phase+'\n',{encoding:'utf8',mode:0o600,flag:'a'});
    };
}
module.exports={marker,phases};
