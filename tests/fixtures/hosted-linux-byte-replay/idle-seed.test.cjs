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
