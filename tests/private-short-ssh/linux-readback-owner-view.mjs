import a from 'node:assert/strict';
function closedChannel(value) {
    a.ok(value && typeof value==='object');
    for (const key of ['failed','readEnd','writeFinished','closeSeen','endAck','closed','retained'])
        a.equal(typeof value[key],'boolean',key);
    a.ok(Number.isSafeInteger(value.pendingWrites)&&value.pendingWrites>=0);
    return !value.failed&&!value.retained&&value.closed&&value.readEnd&&value.writeFinished&&
        value.closeSeen&&value.endAck&&value.pendingWrites===0;
}
export function linuxReadbackOwnerView(summary) {
    if(summary===null)return Object.freeze({state:'not-initialized',accepted:false});
    for(const key of ['enabled','unknown','returnedPortOwned','quitPortOwned'])
        a.equal(typeof summary[key],'boolean',key);
    a.equal(summary.finalizationAuthority,false);
    a.equal(summary.nativeQualified,false);
    if(summary.unknown)return Object.freeze({state:'custody-unknown',accepted:false});
    if (!summary.enabled) {
        a.equal(summary.returnedPortOwned,false);
        a.equal(summary.quitPortOwned,false);
        a.equal(summary.channel,null);
        a.equal(summary.quitChannel,null);
        return Object.freeze({state:'not-requested',accepted:true});
    }
    a.equal(summary.returnedPortOwned,true);
    const closed=closedChannel(summary.channel);
    const cooperative=summary.quitPortOwned?closedChannel(summary.quitChannel):summary.quitChannel===null;
    return Object.freeze({state:closed&&cooperative?'closed':'pending',accepted:closed&&cooperative});
}
