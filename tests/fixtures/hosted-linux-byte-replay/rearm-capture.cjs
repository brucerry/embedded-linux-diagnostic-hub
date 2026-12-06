'use strict';
const a=require('node:assert/strict');
const {crc32}=require('node:zlib');
const old='hub-fixture-rearm-old', next='hub-fixture-rearm-new';

// The production IPC read exposes metadata and raw frame bytes, not the UI preview.
function audit({record,result,frames},command){
    a.ok(command===old||command===next);
    a.ok(record && typeof record.id==='string');
    a.equal(record.header.command,command);
    a.equal(record.header.transport,'ssh');
    a.notEqual(record.state,'active');
    a.equal(record.pendingObservation,null);
    a.equal(record.committedFrames,frames.length);
    const recovery=command===next;
    a.equal(result?.completion,recovery?'exit':'transport-error');
    a.equal(result.exitCode,recovery?0:null);
    if(!recovery){
        a.equal(record.committedBytes,0);a.equal(record.observedBytes,0);a.equal(frames.length,0);
        return {completion:result.completion,bytes:0};
    }
    a.equal(result.truncated,false);a.equal(record.state,'complete');
    const limits={stdout:64,stderr:32}, totals={stdout:0,stderr:0};
    let obs=0,off=0,shape=null;
    for(const frame of frames){
        const b=Uint8Array.from(frame.bytes);
        a.ok(Object.hasOwn(limits,frame.stream) && b.length>0);
        a.ok(b.every(x=>x===(frame.stream==='stdout'?65:66)));
        a.equal(frame.crc32,crc32(b).toString(16).padStart(8,'0'));
        a.equal(frame.observation,obs);a.equal(frame.offset,off);
        a.ok(Number.isInteger(frame.totalBytes)&&off+b.length<=frame.totalBytes&&frame.totalBytes<=limits[frame.stream]);
        shape??=[frame.stream,frame.totalBytes,frame.receivedAt];
        a.deepEqual([frame.stream,frame.totalBytes,frame.receivedAt],shape);
        totals[frame.stream]+=b.length;off+=b.length;
        if(off===frame.totalBytes){obs++;off=0;shape=null;}
    }
    a.equal(obs,record.observations);a.equal(off,0);
    a.deepEqual(totals,limits);
    a.equal(record.committedBytes,96);a.equal(record.observedBytes,96);
    return {completion:result.completion,bytes:96};
}

async function readProductionCapture(page,command){
    const receipt=await page.evaluate(async (command)=>{
        const call=async (value)=>{
            const r=await window.diagnosticHub.captureStorage(value);
            if(!r.ok) throw Error('Capture storage '+value.op+' refused');
            return r.value;
        };
        const catalog=await call({op:'page',limit:10});
        if(catalog.next!==null) throw Error('Unexpected fixture catalog size');
        const rows=catalog.records.filter(r=>r.header.command===command&&r.header.transport==='ssh');
        if(rows.length!==1||rows[0].state==='active')throw Error('Expected one finished fixture capture');
        const id=rows[0].id, frames=[];
        const {handle}=await call({op:'read',id});
        let record=null, done=false;
        try{
            for(let i=0;i<12;i++){
                const batch=await call({op:'pull',handle});
                for(const event of batch.events){
                    if(event.type==='metadata'){
                        if(record||frames.length||event.capture.id!==id)throw Error('Unexpected capture metadata');
                        record=event.capture;
                    }else if(event.type==='frame'&&record&&frames.length<8){
                        frames.push({...event.frame,bytes:Array.from(event.frame.bytes)});
                    }else throw Error('Unexpected capture frame');
                }
                if(batch.done){done=true;break;}
            }
        }finally{await call({op:'return',handle});}
        if(!done||!record||record.state!==rows[0].state)throw Error('Incomplete capture readback');
        return {record,result:await call({op:'result',id}),frames};
    },command);
    return audit(receipt,command);
}
module.exports={audit,readProductionCapture,old,next};
