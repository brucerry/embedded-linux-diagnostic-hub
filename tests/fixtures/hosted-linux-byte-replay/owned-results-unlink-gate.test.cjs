'use strict';
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {attach}=require('./owned-results-unlink-gate.cjs');
test('waits only for the one published temporary inode before emitting a cleanup error',async t=>{
    const d=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'hub-unlink-helper-'));
    const ps={...fs.promises},physical={...fs,promises:ps};
    t.after(()=>fs.rmSync(d,{force:true,recursive:true}));
    const dest=path.join(d,'out.json'),tmp=path.join(d,'.diagnostic-hub-export-12345678-1234-1234-1234-1234567890ab.tmp');
    fs.writeFileSync(tmp,'complete');fs.linkSync(tmp,dest);
    const other=path.join(d,'unrelated');fs.writeFileSync(other,'remove');
    const hook=attach(physical,d,dest);
    try{
        await ps.unlink(other);a.equal(fs.existsSync(other),false);
        const pending=ps.unlink(tmp);
        a.deepEqual(hook.state(),{entered:true,released:false,calls:1,publishLinked:true});
        hook.unblock();await a.rejects(pending,{code:'EACCES'});
        a.equal(fs.readFileSync(tmp,'utf8'),'complete');a.equal(fs.readFileSync(dest,'utf8'),'complete');
    }finally{hook.restore();}
});
