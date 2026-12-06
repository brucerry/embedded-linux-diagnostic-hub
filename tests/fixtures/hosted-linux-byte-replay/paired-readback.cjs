'use strict';
const a=require('node:assert/strict');
const {audit}=require('./rearm-capture.cjs');
const {readSealedFixture}=require('./sealed-witness.cjs');
async function verifyReadback(page,profile,command,pin,mode){
 a.ok(['ipc','external'].includes(mode));
 const {record,result}=pin;
 a.match(record.id,/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
 a.equal(record.header.command,command); a.equal(record.header.transport,'ssh');
 a.equal(record.state,'complete');a.equal(result.completion,'exit');
 if(mode==='external')return readSealedFixture(profile,record.id,command,pin);
 const read=await page.evaluate(async id=>{
  const call=async x=>{const r=await window.diagnosticHub.captureStorage(x);if(!r.ok)throw Error('Native capture storage refused');return r.value;};
  const {handle}=await call({op:'read',id});let pinned=null,done=false;const frames=[];
  try{
   for(let i=0;i<12&&!done;i++){
    const batch=await call({op:'pull',handle});done=batch.done;
    for(const event of batch.events){
     if(event.type==='metadata'&&!pinned&&!frames.length&&event.capture.id===id)pinned=event.capture;
     else if(event.type==='frame'&&pinned&&frames.length<8)frames.push({...event.frame,bytes:Array.from(event.frame.bytes)});
     else throw Error('Unmatched capture readback event');
    }
   }
  }finally{await call({op:'return',handle});}
  if(!done||!pinned)throw Error('Incomplete renderer readback');
  return {pinned,frames};
 },record.id);
 a.deepEqual(read.pinned,record);
 return audit({record,result,frames:read.frames},command);
}
module.exports={verifyReadback};
