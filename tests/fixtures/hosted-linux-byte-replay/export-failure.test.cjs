'use strict';
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {withOwnedJournal}=require('./export-failure.cjs');
test('changes only the first byte of the second synthetic frame and restores it',t=>{
    const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'hub-test-')));
    t.after(()=>fs.rmSync(root,{recursive:true}));
    const folder=path.join(root,'profile/captures-v1/fixture');
    fs.mkdirSync(folder,{recursive:true,mode:0o700});
    const journal=path.join(folder,'raw.jsonl'),original='{"id":0}\n{"id":1}\n';
    fs.writeFileSync(journal,original,{mode:0o600});
    const f=withOwnedJournal(root,'fixture');
    try{f.corrupt();a.equal(fs.readFileSync(journal,'utf8'),'{"id":0}\n!"id":1}\n');}
    finally{f.close();}
    a.equal(fs.readFileSync(journal,'utf8'),original);
    a.throws(()=>withOwnedJournal(root,'../fixture'));
    fs.linkSync(journal,path.join(root,'duplicate'));
    a.throws(()=>withOwnedJournal(root,'fixture'));
});
