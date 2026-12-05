'use strict';
const a=require('node:assert/strict');
const fs=require('node:fs/promises');
const {setTimeout:delay}=require('node:timers/promises');
function startTick(stat) {
    const end=stat.lastIndexOf(') ');
    a.ok(end>0);
    const fields=stat.slice(end+2).trim().split(/\s+/);
    a.ok(fields.length>=20&&!['Z','X','x'].includes(fields[0]));
    a.match(fields[19],/^[1-9][0-9]*$/);
    return fields[19];
}
async function sampleStableMain({pid,startTick:birth},read=fs.readFile,wait=delay) {
    a.ok(Number.isSafeInteger(pid)&&pid>1);
    a.match(birth,/^[1-9][0-9]*$/);
    const prefix='/proc/'+pid;
    for (let i=0;i<3;i++) {
        a.equal(startTick(await read(prefix+'/stat','utf8')),birth);
        a.match(await read(prefix+'/status','utf8'),/^VmRSS:\s+[1-9][0-9]*\s+kB$/m);
        a.equal(startTick(await read(prefix+'/stat','utf8')),birth);
        if(i<2) await wait(300);
    }
    return 3;
}
module.exports={sampleStableMain};
