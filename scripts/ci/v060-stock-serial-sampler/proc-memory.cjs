'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
function text(file,cap) {
    const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
    try {
        const buf=Buffer.alloc(cap+1);
        let n=0;
        for (;;) {
            if(n===buf.length)throw Error('process observation exceeds limit');
            const got=fs.readSync(fd,buf,n,buf.length-n,null);
            if(!got)break;
            n+=got;
        }
        assert.ok(n>0);
        return buf.subarray(0,n).toString('ascii');
    } finally {fs.closeSync(fd);}
}
function sample(pid,requested='capture',root='/proc') {
    assert.ok(Number.isSafeInteger(pid)&&pid>1);
    const dir=path.join(root,String(pid));
    const identity=()=>{
        const stat=text(path.join(dir,'stat'),4096);
        assert.ok(stat.startsWith(pid+' ('));
        const end=stat.lastIndexOf(') ');
        assert.ok(end>0);
        const tick=stat.slice(end+2).trim().split(/\s+/)[19];
        assert.match(tick,/^[0-9]+$/);
        return tick;
    };
    const before=identity();
    if(requested!=='capture')assert.equal(before,requested);
    const status=text(path.join(dir,'status'),32768);
    const field=(key)=>{
        const rows=[...status.matchAll(new RegExp('^'+key+':[ \\t]+([0-9]+) kB$', 'gm'))];
        assert.equal(rows.length,1);
        const value=Number(rows[0][1])*1024;
        assert.ok(Number.isSafeInteger(value)&&value>0);
        return value;
    };
    const VmRSS=field('VmRSS'),VmHWM=field('VmHWM');
    assert.ok(VmHWM>=VmRSS);
    assert.equal(identity(),before);
    return {startTick:before,VmRSS,VmHWM};
}
module.exports=sample;
