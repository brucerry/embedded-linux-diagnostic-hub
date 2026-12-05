'use strict';
const a=require('node:assert/strict'),fs=require('node:fs');
const caps=16384;
function parseRollup(s) {
    a.equal(typeof s,'string');
    a.ok(Buffer.byteLength(s)<=caps);
    const lines=s.split('\n');
    a.match(lines[0],/^[0-9a-f]+-[0-9a-f]+\s+[^\n]+\[rollup\]\s*$/);
    const row=lines.filter(l=>l.startsWith('Pss:'));
    a.equal(row.length,1);
    const m=/^Pss:[ \t]+([0-9]+)[ \t]+kB[ \t]*$/.exec(row[0]);
    a.ok(m);
    const b=Number(m[1])*1024;
    a.ok(Number.isSafeInteger(b)&&b>=0);
    return b;
}
function parseBreakdown(text) {
    const totalPssBytes=parseRollup(text);
    const fields={anonPssBytes:'Pss_Anon', filePssBytes:'Pss_File', shmemPssBytes:'Pss_Shmem'};
    const split={};
    const lines=text.split('\n');
    for(const [alias,key] of Object.entries(fields)){
        const candidates=lines.filter(l=>l.startsWith(key+':'));
        if(!candidates.length){split[alias]=null;continue;}
        a.equal(candidates.length,1);
        const match=/^[A-Za-z_]+:[ \t]+([0-9]+)[ \t]+kB[ \t]*$/.exec(candidates[0]);
        a.ok(match);
        const bytes=Number(match[1])*1024;
        a.ok(Number.isSafeInteger(bytes)&&bytes>=0&&bytes<=totalPssBytes);
        split[alias]=bytes;
    }
    const values=Object.values(split);
    if(values.every(x=>x!==null)){
        const sum=values.reduce((x,y)=>x+y,0);
        // Kernel emits independently truncated KiB rows: 3 fractions can add 2 KiB.
        a.ok(Number.isSafeInteger(sum)&&sum<=totalPssBytes&&totalPssBytes-sum<=2048);
    }
    return {totalPssBytes,...split};
}
function readOne(pid, parser=parseRollup) {
    const fd=fs.openSync('/proc/'+pid+'/smaps_rollup',fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
    try{
        const buf=Buffer.alloc(caps+1);
        let n=0,r;
        while(n<buf.length&&(r=fs.readSync(fd,buf,n,buf.length-n,null)))n+=r;
        a.ok(n>0&&n<=caps);
        return parser(buf.subarray(0,n).toString('utf8'));
    }finally{fs.closeSync(fd);}
}
// Caller supplies already admitted rooted identities, never process names or a system-wide scan.
function sample(owned,inspectIdentity,read=readOne) {
    a.ok(Array.isArray(owned)&&owned.length>0&&owned.length<=64);
    const key=x=>[x.pid,x.start,x.ppid];
    const seen=new Set();
    let total=0;
    for(const x of owned) {
        a.ok(Number.isInteger(x.pid)&&x.pid>1&&!seen.has(x.pid));
        seen.add(x.pid); a.match(x.start,/^[1-9][0-9]*$/);
        a.ok(Number.isInteger(x.ppid)&&x.ppid>=0);
        a.deepEqual(key(inspectIdentity(x.pid)),key(x));
        let b;
        try{b=read(x.pid);}
        catch(e){
            if(['EACCES','EPERM','ENOENT','ESRCH'].includes(e.code))return {kind:'unavailable',totalPssBytes:null,count:owned.length};
            throw e;
        }
        a.deepEqual(key(inspectIdentity(x.pid)),key(x));
        a.ok(Number.isSafeInteger(b)&&b>=0&&b%1024===0);
        total+=b;a.ok(Number.isSafeInteger(total));
    }
    for(const x of owned)a.deepEqual(key(inspectIdentity(x.pid)),key(x));
    return {kind:'observed',totalPssBytes:total,count:owned.length};
}
module.exports={parseRollup,parseBreakdown,readOne,sample};
