'use strict';
const a = require('node:assert/strict');

const modes=Object.freeze(['normal','forced']);

async function runRepeatedExport(mode, hooks) {
    a.ok(modes.includes(mode),'Unknown export pilot GC mode');
    a.deepEqual(await hooks.inspectGc(),
        {main:mode==='forced'?'function':'undefined',renderer:mode==='forced'?'function':'undefined'},
        'Unexpected GC availability');
    const identities=new Set(), rows=[];
    for(let ordinal=1;ordinal<=2;ordinal++){
        const result=await hooks.cycle(ordinal);
        a.ok(result && typeof result.captureId==='string' && /^[a-zA-Z0-9_-]{1,128}$/.test(result.captureId));
        a.ok(!identities.has(result.captureId),'Capture identity reused');
        identities.add(result.captureId);
        a.equal(result.captureDeleted,true);
        a.equal(result.exportUnchanged,true);
        await hooks.returnOverview();
        await hooks.settle();
        if(mode==='forced'){
            await hooks.forceMainGc();
            await hooks.forceRendererGc();
        }
        const rss=await hooks.checkpoint();
        a.ok(Array.isArray(rss) && rss.length===2 && rss.every(n=>Number.isSafeInteger(n)&&n>0),
            'Invalid post-cycle RSS pair');
        rows.push({ordinal,result,postCycleRSSBytes:rss});
    }
    a.equal(rows.length,2);
    return {mode,cycles:rows,fullMemoryQualification:false,reviewedLimitsApplied:false};
}
module.exports={runRepeatedExport};
