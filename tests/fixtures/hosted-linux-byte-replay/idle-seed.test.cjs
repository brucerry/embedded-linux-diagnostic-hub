'use strict';
const t=require('node:test'),a=require('node:assert/strict');
const {driveIdleSeed}=require('./idle-seed.cjs');
const {next}=require('./rearm-capture.cjs');
function fixture(bad){
 let now=0,visits=0,peer=0,token='g1',row=null;
 const rowTemplate={id:'00000000-0000-4000-8000-000000000009',header:{transport:'ssh',command:next},state:'complete',committedBytes:96,pendingObservation:null};
 const io={generation:async()=>token,identity:async()=>({primary:7}),catalog:async()=>row?[row]:[],
  async run(){a.equal(peer,0);peer=1;row=rowTemplate;return {completion:'exit',bytes:96}},
  deleteOne:async id=>{a.equal(id,rowTemplate.id);row=null;return true},
  verifyPeer:async(n,closed)=>n===peer&&closed===!token,settle:async()=>{},
  visit:async()=>{visits++;now+=250;if(bad==='extra-peer')peer++;if(bad==='extra-row')row=rowTemplate;if(bad==='owner')token='g2'},sample:async x=>x,
  disconnect:async()=>{token=''}};
 return {io,visits:()=>visits,opts:{now:()=>now,wait:async n=>{now+=bad==='time'?0:n}}};
}
for(const mode of ['visit','review'])t('one seed and matched idle windows in '+mode,async()=>{
 const x=fixture();const r=await driveIdleSeed(x.io,mode,x.opts);
 a.equal(r.completedCaptures,1);a.equal(x.visits(),mode==='visit'?2:0);
 a.deepEqual(r.samples,['idle-baseline','idle-window-1','idle-window-2']);a.deepEqual(r.durations,[3000,3000]);
});
for(const bad of ['extra-peer','extra-row','owner','time'])t('refuses '+bad,async()=>{
 const x=fixture(bad);await a.rejects(driveIdleSeed(x.io,'visit',x.opts));
});

t('rechecks the same deadline after an early wake without relaxing duration',async()=>{
 const {parkUntil}=require('./idle-seed.cjs');let now=30.5,waits=[],marks=[];
 a.equal(await parkUntil({now:()=>now,wait:async d=>{waits.push(d);now+=d-(waits.length===1?1:0)},mark:s=>marks.push(s)},0,50),50);
 a.deepEqual(waits,[20,1]);a.equal(marks.at(-1),'idle-window-budget');
});
t('classifies a late window without relaxing the tolerance',async()=>{
 const {parkUntil}=require('./idle-seed.cjs');let now=5,marker;
 await a.rejects(parkUntil({now:()=>now,wait:async d=>{now+=d+651},mark:s=>marker=s},0,10),/window duration/);
 a.equal(marker,'idle-window-budget');
});
for(const [bad,marker] of [['extra-peer','idle-peer'],['extra-row','idle-catalog'],['owner','idle-generation'],['time','idle-window-budget']])t('separates failure stage '+bad,async()=>{
 const x=fixture(bad);let stage;
 await a.rejects(driveIdleSeed(x.io,'visit',{...x.opts,mark:s=>stage=s}));
 a.equal(stage,marker);
});
