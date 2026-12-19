import assert from 'node:assert/strict';
const phases=['capture-complete','payload-verified','export-clean','capture-retired'];
const hash=/^[a-f0-9]{64}$/;
export function validate(records,{app,source,artifact,byteCount,cycles}){
 assert(Number.isSafeInteger(cycles)&&cycles>=2&&cycles<=10000);
 assert(Number.isSafeInteger(byteCount)&&byteCount>0);
 assert(/^[a-f0-9]{40}$/.test(source)&&hash.test(artifact));
 assert.match(app,/^[1-9][0-9]*:[1-9][0-9]*$/);
 assert.equal(records.length,phases.length*cycles);
 const ids=new Set(), destinations=new Set();
 let last=-1;
 for(let i=0;i<records.length;i++){
  const x=records[i], ordinal=Math.floor(i/phases.length)+1;
  assert.equal(x.ordinal,ordinal); assert.equal(x.phase,phases[i%phases.length]);
  assert.equal(x.app,app); assert.equal(x.source,source); assert.equal(x.artifact,artifact);
  assert(Number.isSafeInteger(x.ms)&&x.ms>=0&&x.ms>=last); last=x.ms;
  const prior=records[(ordinal-1)*phases.length];
  assert.equal(x.captureId,prior.captureId);
  if(x.phase==='capture-complete'){
    assert.match(x.captureId,/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/);
    assert(!ids.has(x.captureId)); ids.add(x.captureId);
    assert.equal(x.completions,ordinal); assert.equal(x.catalogCount,1); assert.equal(x.exitCode,0);
  } else if(x.phase==='payload-verified'){
    assert.equal(x.bytes,byteCount); assert.match(x.rawSHA256,hash);
  } else if(x.phase==='export-clean'){
    assert(Array.isArray(x.destinationIds)&&x.destinationIds.length===2);
    for(const id of x.destinationIds){assert.match(id,/^[a-f0-9]{32}$/);assert(!destinations.has(id)); destinations.add(id);}
    assert.equal(x.outsideControlPreserved,true);assert.equal(x.partials,0);
  } else {
    assert.equal(x.catalogCount,0);assert.equal(x.rawMissing,true);
  }
 }
 return {cycles,lastMs:last,kind:'repeat-witness-shape-only',qualifies:false};
}
