'use strict';
const {test}=require('node:test'),a=require('node:assert/strict');
const {drive}=require('./persistent-capture.cjs');
const {next}=require('./rearm-capture.cjs');
const simulate=(bad)=>{
    let n=0, active=true, row, clearedUI=false, clock=0;
    return {
        generation:async()=>!active?'':bad==='changed'&&n?'second':'first',
        identity:async()=>bad==='renderer'&&n?'other':'owned',
        catalog:async()=>row?(bad==='extra'?[row,row]:[row]):[],
        run:async()=>{
            n++;
            row={id:'00000000-0000-4000-8000-00000000000'+(bad==='stale-id'?1:n),state:'complete',committedBytes:96,
                header:{transport:'ssh',command:bad==='foreign'?'foreign':next},pendingObservation:null};
            clearedUI=false;
            return {completion:'exit',bytes:bad==='bytes'?95:96};
        },
        verifyPeer:async(i,retired)=>i===n&&retired===!active&&bad!=='duplicate',
        openUi:async id=>{a.equal(id,row.id);return bad!=='ui-open';},
        clearUi:async id=>{a.equal(id,row.id);clearedUI=true;if(bad==='unexpected-delete')row=null;return bad!=='ui';},
        deleteOne:async id=>{a.equal(clearedUI,true);a.equal(id,row.id);if(bad!=='kept')row=null;return true;},
        settle:async()=>{clock++;},
        sample:async label=>({label,clock}),
        disconnect:async()=>{if(bad!=='not-retired')active=false;},
    };
}
test('three distinct captures, UI clear, storage clear, one transport, retire',async()=>{
    const r=await drive(simulate());
    a.equal(r.completedCaptures,3);a.equal(r.samples.length,13);
    a.equal(r.samples.at(-1).clock,3);a.equal(r.fullMemoryQualification,false);
});
for(const bad of ['changed','renderer','extra','stale-id','foreign','bytes','duplicate','unexpected-delete','ui-open','ui','kept','not-retired'])
    test('refuses '+bad,async()=>await a.rejects(()=>drive(simulate(bad))));
