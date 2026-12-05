'use strict';
const a=require('node:assert/strict');
const names=new Set(['arguments','launch','first-window','overview','packaged-attestation','peer-listen',
    'connection-dialog','read-fingerprint','ssh-connect','ordinary-terminal','automation-setup',
    'automation-arm','delay-observed','cancel-click','control-finish','observation-window',
    'retained-card','save-request','retained-projection','main-close','gui-receipt']);
function phaseWriter(write) {
    const seen=new Set();
    return stage=>{
        a.ok(names.has(stage)&&!seen.has(stage),'Invalid diagnostic progress marker');
        seen.add(stage);
        write(2,'HUB_LINUX_CONSOLE_PHASE '+stage+'\n');
    };
}
function failureLine(write,error) {
    const kind=error?.name==='TimeoutError'?'timeout':error?.name==='AssertionError'?'assertion':'other';
    write(2,'HUB_LINUX_CONSOLE_FAILURE '+kind+'\n');
}
module.exports={phaseWriter,failureLine};
