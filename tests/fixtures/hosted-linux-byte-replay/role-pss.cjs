'use strict';
const a=require('node:assert/strict');
const {parseBreakdown,readOne}=require('./pss.cjs');
const roles=['main','renderer','electron-helper','os-only'];
const fields=['totalPssBytes','anonPssBytes','filePssBytes','shmemPssBytes'];
const origin=x=>[x.pid,x.start,x.ppid];
function sampleByRole(rows,roleByPid,inspect,read=pid=>readOne(pid,parseBreakdown)) {
    a.ok(Array.isArray(rows)&&rows.length>=2&&rows.length<=64);
    a.ok(roleByPid instanceof Map && roleByPid.size===rows.length);
    const seen=new Set(),groups=Object.fromEntries(roles.map(k=>[k,{count:0,...Object.fromEntries(fields.map(f=>[f,0]))}]));
    for(const row of rows){
        const {pid,start,ppid}=row;
        a.ok(Number.isSafeInteger(pid)&&pid>1&&!seen.has(pid)&&Number.isSafeInteger(ppid)&&ppid>=0);
        a.match(start,/^[1-9][0-9]*$/); seen.add(pid);
        const role=roleByPid.get(pid);
        a.ok(roles.includes(role));
        a.deepEqual(origin(inspect(pid)),origin(row));
        let values;
        try {values=read(pid)} catch(e){
            if(['EACCES','EPERM','ENOENT','ESRCH'].includes(e.code))return null;
            throw e;
        }
        a.deepEqual(origin(inspect(pid)),origin(row));
        a.ok(values && Object.keys(values).length===fields.length);
        groups[role].count++;
        for(const k of fields){
            const v=values[k];
            a.ok((k!=='totalPssBytes'&&v===null)||(Number.isSafeInteger(v)&&v>=0&&v%1024===0));
            const next=groups[role][k]===null||v===null?null:groups[role][k]+v;
            a.ok(next===null||Number.isSafeInteger(next));
            groups[role][k]=next;
        }
    }
    a.equal(groups.main.count,1);a.equal(groups.renderer.count,1);
    for(const row of rows)a.deepEqual(origin(inspect(row.pid)),origin(row));
    return Object.fromEntries(roles.map(role=>[role,groups[role].count?groups[role]:null]));
}
module.exports={sampleByRole};
