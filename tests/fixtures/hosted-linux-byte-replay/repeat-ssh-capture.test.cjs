'use strict';
const a=require('node:assert/strict'),t=require('node:test'),{repeatCapture,clearOwnedCaptures}=require('./repeat-ssh-capture.cjs');
const ids=['00000000-0000-4000-a000-000000000001','00000000-0000-4000-a000-000000000002'];
function setup(){
    let rows=[],open=0,close=0,gc=0,deleteCount=0;
    const page={evaluate:async(fn,id)=>{
        if(id){deleteCount++;rows=rows.filter(r=>r.id!==id);return {ok:true};}
        return {ok:true,value:{records:rows,next:null}};
    }};
    const fill=(cmds=['hub-fixture-rearm-old','hub-fixture-rearm-new'])=>{
        rows=cmds.map((command,i)=>({id:ids[i],header:{transport:'ssh',command},state:'complete'}));
    };
    const spec={page,openPeer:async()=>{open++;return {close:async()=>{close++;}};},
        replay:async(_,mark)=>{fill();for(const s of ['clean-start','connect','interrupt','reconnect','recover','disconnect'])await mark(s);
        return {lifecycle:{distinctGenerations:true,sameMainRendererLifetime:true,mainFrameNavigations:0},
            peer:{originalExecutions:1,recoveredExecutions:1,recoveredBytes:96,retired:true},
            oldCapture:{completion:'transport-error',bytes:0},newCapture:{completion:'exit',bytes:96}};},
        observe:async()=>['main','renderer','gpu'].map((role,i)=>({role,primary:i<2,pid:100+i,start:'2222',rssBytes:4096})),
        collectGarbage:async()=>{gc++;}};
    return {spec,fill,counts:()=>[open,close,gc,deleteCount]};
}
t('three bounded cycles, nine samples, exact peer closure and only owned deletions',async()=>{
    const {spec,counts}=setup();const r=await repeatCapture(spec);
    a.equal(r.cycles,3);a.equal(r.samples.length,9);a.equal(r.mode,'forced');a.equal(r.fullMemoryQualification,false);
    a.deepEqual(counts(),[3,3,3,6]);
});
t('profile with preexisting data is refused without closing, deleting or replaying',async()=>{
    const {spec,fill,counts}=setup();fill();await a.rejects(repeatCapture(spec));a.deepEqual(counts(),[0,0,0,0]);
});
t('unrelated capture cannot be deleted',async()=>{
    const {spec,fill,counts}=setup();fill(['unrelated','hub-fixture-rearm-new']);
    await a.rejects(clearOwnedCaptures(spec.page));a.equal(counts()[3],0);
});
t('same PID with changed start is rejected and peer closes',async()=>{
    const {spec,counts}=setup();const initial=spec.observe;let calls=0;
    spec.observe=async()=>{const rows=await initial();if(++calls===2)rows[1].start='5555';return rows;};
    await a.rejects(repeatCapture(spec),/changed since first cycle/);
    a.deepEqual(counts(),[1,1,0,0]);
});
t('replayed command evidence cannot pass and peer closes',async()=>{
    const {spec,counts}=setup();const initial=spec.replay;
    spec.replay=async(...args)=>{const result=await initial(...args);result.peer.recoveredExecutions=2;return result;};
    await a.rejects(repeatCapture(spec));a.deepEqual(counts(),[1,1,0,0]);
});
