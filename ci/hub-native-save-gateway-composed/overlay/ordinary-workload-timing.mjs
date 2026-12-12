import assert from 'node:assert/strict';
export const ordinaryTimingPlan = Object.freeze(Array.from({length:6}, (_,ordinal)=>Object.freeze({
  ordinal,
  phase:'measured',
  catalogMode: ordinal % 2 ? 'growing' : 'constant',
  payloadBytes:33 * 1024 ** 2,
})));
export function summarizeTiming(rows) {
  assert.ok(Array.isArray(rows));
  assert.equal(rows.length,ordinaryTimingPlan.length);
  const durations=[];
  let prior;
  for (const [i,row] of rows.entries()) {
    const {ordinal, catalogMode, payloadBytes}=ordinaryTimingPlan[i];
    assert.equal(row.ordinal,ordinal);
    assert.equal(row.catalogMode,catalogMode);
    assert.equal(row.payloadBytes,payloadBytes);
    const {startMs,workDoneMs,ownersVerifiedMs,sampleDoneMs}=row;
    assert.ok([startMs,workDoneMs,ownersVerifiedMs,sampleDoneMs].every(v=>Number.isFinite(v)&&v>=0));
    assert.ok(startMs<workDoneMs&&workDoneMs<=ownersVerifiedMs&&ownersVerifiedMs<=sampleDoneMs);
    if (prior!==undefined) assert.ok(prior<=startMs,'cycle times overlap');
    assert.equal(row.ownerZeroVerified,true);
    assert.equal(row.requiredRssObserved,true);
    prior=sampleDoneMs;
    durations.push(sampleDoneMs-startMs);
  }
  const sorted=durations.toSorted((a,b)=>a-b);
  return Object.freeze({scope:'short-ordinary-test-build-sizing-only',count:sorted.length,
    medianMs:(sorted[2]+sorted[3])/2,maxMs:sorted.at(-1),
    elapsedMs:rows.at(-1).sampleDoneMs-rows[0].startMs,qualification:false});
}
