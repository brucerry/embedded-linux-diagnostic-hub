import assert from 'node:assert/strict';
export function nativeReportTimeoutWitness({format,invoked,owners,output}) {
    assert.ok(['json','csv','md','txt'].includes(format));
    assert.ok([true,false,null].includes(invoked));
    assert.ok(owners===null || Number.isSafeInteger(owners)&&owners>=0&&owners<=1024);
    assert.ok(['missing','regular-empty','regular-nonempty','unsafe-or-unreadable'].includes(output));
    const disposition=invoked===null?'destination-unobserved':
        invoked===false?'destination-not-invoked':
        owners===null?'export-owner-unobserved':
        owners>0?'export-owner-still-live':'unexpected-joined-state';
    return {format,invoked,owners,output,disposition};
}
