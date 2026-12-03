'use strict';
const test=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path');
const {exportHash,ownedLayout,clearOwnedCapture}=require('./owned-capture-cleanup.cjs');
const id='e75448ab-b224-4dd7-8d84-d19483f9a062';
const root=path.join(__dirname,'session.synth001');
const lane=path.join(root,'normal.synth001');
const profile=path.join(lane,'profile');
for(const p of [root,lane,profile]) fs.mkdirSync(p,{mode:0o700});
const layout={root,lane,profile,mode:'normal',displayedProfile:profile};
const output=path.join(lane,'capture-1.json');
const cap={header:{id},state:'complete',shellClosed:true};
fs.writeFileSync(output,JSON.stringify({captures:[{capture:cap}]}),{mode:0o600});
test('authorizes only the isolated test layout',()=>{
   ownedLayout(layout);
   assert.throws(()=>ownedLayout({...layout,displayedProfile:path.join(process.env.HOME,'.config/Diagnostic Hub')}));
   assert.throws(()=>ownedLayout({...layout,mode:'forced'}));
   assert.throws(()=>ownedLayout({...layout,root:path.dirname(root)}));
});
test('refuses wrong record, wrong path, and symlinked export',()=>{
   assert.match(exportHash(lane,output,id),/^[0-9a-f]{64}$/);
   assert.throws(()=>exportHash(lane,output,'11111111-1111-1111-1111-111111111111'));
   assert.throws(()=>exportHash(lane,path.join(root,'capture-1.json'),id));
   fs.symlinkSync(output,path.join(lane,'capture-2.json'));
   assert.throws(()=>exportHash(lane,path.join(lane,'capture-2.json'),id));
});
test('refuses missing, mixed, and incomplete catalog before any click',async()=>{
   for(const entries of [[],[cap,cap],[{...cap,state:'incomplete'}],[{...cap,shellClosed:false}]]){
       let touched=false;
       await assert.rejects(clearOwnedCapture({...layout,id,output,
           app:{evaluate:async()=>profile},list:async()=>entries,
           results:{getByRole(){touched=true;throw Error('unexpected');}}}));
       assert.equal(touched,false);
   }
});
