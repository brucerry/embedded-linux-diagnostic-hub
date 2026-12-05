'use strict';
const {test}=require('node:test'),a=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {projectPath,readCounts,settledExportOwners,assertSettledOwnerReceipt}=require('./export-fd-ownership.cjs');
const owned=t=>{
    const p=fs.mkdtempSync(path.join(os.tmpdir(),'hub-export-owner.'));
    t.after(()=>fs.rmSync(p,{recursive:true,force:true}));return p;
};
test('classifies owned names and deleted FD paths, not sibling directories',()=>{
    const root='/tmp/run';
    a.equal(projectPath(root+'/profile/captures-v1/a/raw.jsonl (deleted)',root),'captureJournal');
    a.equal(projectPath(root+'/.diagnostic-hub-export-unique',root),'exportTemporary');
    a.equal(projectPath(root+'/capture-1.json (deleted)',root),'exportOutput');
    a.equal(projectPath(root+'/capture-1.csv (deleted)',root),'exportOutput');
    a.equal(projectPath(root+'-other/capture-1.json',root),null);
    a.equal(projectPath(root+'/secret.txt',root),null);
});
test('real Linux descriptor is visible before close even after unlink',t=>{
    const root=owned(t), file=path.join(root,'capture-1.json');
    const fd=fs.openSync(file,'w');
    try{fs.unlinkSync(file);a.equal(readCounts(process.pid,root).exportOutput,1);}
    finally{fs.closeSync(fd);}
    a.equal(readCounts(process.pid,root).exportOutput,0);
});
test('rejects identity drift and retained descriptor, without inventing owners',async t=>{
    const root=owned(t), snap=[{pid:21,start:'7'},{pid:22,start:'8'}];
    const empty=()=>({captureJournal:0,exportTemporary:0,exportOutput:0});
    const receipt=await settledExportOwners(root,async()=>snap,snap,empty);
    a.equal(receipt.fullMemoryQualification,false);
    assertSettledOwnerReceipt(receipt);
    a.throws(()=>assertSettledOwnerReceipt(null));
    a.throws(()=>assertSettledOwnerReceipt({...receipt,fullMemoryQualification:true}));
    a.throws(()=>assertSettledOwnerReceipt({...receipt,roles:{...receipt.roles, main:{captureJournal:1,exportTemporary:0,exportOutput:0}}}));
    await a.rejects(settledExportOwners(root,async()=>snap,snap,()=>({...empty(),captureJournal:1})),/remained open/);
    let i=0;
    await a.rejects(settledExportOwners(root,async()=>++i===1?snap:[snap[0],{pid:22,start:'9'}],snap,empty));
});
test('missing permission is not a zero measurement',()=>{
    const io={readdirSync:()=>['1'],readlinkSync:()=>{throw Object.assign(Error('denied'),{code:'EACCES'});}};
    a.throws(()=>readCounts(21,'/tmp/run',io),/denied/);
});
