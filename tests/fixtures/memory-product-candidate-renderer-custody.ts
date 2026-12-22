import assert from 'node:assert/strict';
import { probeFields } from './memory-product-ownership';
type State='pending'|'resolved'|'rejected';
const releasing=new WeakMap<object,State>();
/** Observes actual retained versionchange promise without treating its settled reference as ownership. */
export function candidateRepositoryCleanup(value:unknown) {
    const row=probeFields(value,['leaseReleaseFailed','releasing']);
    assert.ok(typeof row.leaseReleaseFailed==='boolean');
    const task=row.releasing;
    let state:State|undefined;
    if(task!==undefined){
        assert.ok(task&&typeof task==='object'&&typeof (task as Promise<unknown>).then==='function');
        state=releasing.get(task);
        if(!state){
            state='pending';releasing.set(task,state);
            void (task as Promise<unknown>).then(
                ()=>{releasing.set(task,'resolved')},
                ()=>{releasing.set(task,'rejected')},
            );
        }
    }
    return {cleanup:Number(row.leaseReleaseFailed)+Number(state==='pending'||state==='rejected'),
        details:{leaseReleaseFailed:row.leaseReleaseFailed,releasePending:state==='pending',
            releaseRejected:state==='rejected'}};
}
export function candidateGatewayCleanup(value:unknown) {
    const row=probeFields(value,['sessionId','connectionAttempt','pendingDisconnect','failedDisconnectId','heartbeat']);
    assert.equal(typeof row.sessionId,'string');
    assert.equal(typeof row.failedDisconnectId,'string');
    if(row.failedDisconnectId) assert.equal(row.failedDisconnectId,row.sessionId);
    if(row.connectionAttempt!==undefined){
        const a=probeFields(row.connectionAttempt,['id','controller','posted']);
        assert.equal(typeof a.id,'string');assert.equal(typeof a.posted,'boolean');
        assert.ok(a.controller instanceof AbortController);
    }
    if(row.pendingDisconnect!==undefined){
        const p=probeFields(row.pendingDisconnect,['id','attempt','task']);
        assert.equal(typeof p.id,'string');
        assert.ok(p.task&&typeof (p.task as Promise<unknown>).then==='function');
    }
    // A successful connection's attempt metadata is retained by design. Only a
    // session-less attempt (possibly posted), pending disconnect or failed
    // acknowledgement implies an additional cleanup obligation.
    const attemptWithoutSession=!row.sessionId&&row.connectionAttempt!==undefined;
    const orphanHeartbeat=!row.sessionId&&row.heartbeat!==null;
    return {cleanup:Number(attemptWithoutSession)+Number(row.pendingDisconnect!==undefined)+
        Number(Boolean(row.failedDisconnectId))+Number(orphanHeartbeat),
        details:{attemptWithoutSession,pendingDisconnect:row.pendingDisconnect!==undefined,
            failedDisconnect:Boolean(row.failedDisconnectId),orphanHeartbeat}};
}
