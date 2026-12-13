import assert from 'node:assert/strict';
export function nativeReportTimeoutWitness({format,invoked,owners,output,ownedPending=null,ownedCancelPending=null,ui='unobserved'}) {
    assert.ok(['json','csv','md','txt'].includes(format));
    assert.ok([true,false,null].includes(invoked));
    assert.ok(owners===null || Number.isSafeInteger(owners)&&owners>=0&&owners<=1024);
    assert.ok(['missing','regular-empty','regular-nonempty','unsafe-or-unreadable'].includes(output));
    for(const count of [ownedPending,ownedCancelPending])
        assert.ok(count===null || Number.isSafeInteger(count)&&count>=0&&count<=1024);
    assert.ok(['unobserved','preparing','saved','failed','cancelled','dismissed','other'].includes(ui));
    const disposition=invoked===null?'destination-unobserved':
        invoked===false?'destination-not-invoked':
        owners===null?'export-owner-unobserved':
        owners>0 || (ownedPending??0)>0 || (ownedCancelPending??0)>0?'export-owner-still-live':
        ui==='failed'?'renderer-reported-failure':
        ui==='cancelled'||ui==='dismissed'?'renderer-reported-non-save':
        ownedPending===null||ownedCancelPending===null?'owned-export-unobserved':'unexpected-joined-state';
    return {format,invoked,owners,ownedPending,ownedCancelPending,output,ui,disposition};
}
