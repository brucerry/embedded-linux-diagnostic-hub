import assert from 'node:assert/strict';
import test from 'node:test';
import {bindStockExportTranscript} from './bridge.mjs';
const sha='a'.repeat(64);
const diagnostic={diagnosticOnly:true,memoryQualified:false,verifiedPayloadBytes:9};
const capture={stage:'capture-and-retire',ordinal:1,bytes:9,raw:{bytes:9,sha256:sha,frames:2},durationMs:20};
const rows=[{stage:'visible-fuse-window'},{stage:'trusted-connection'},{stage:'run-requested',ordinal:1},
 {stage:'packaged-save-cancel',...diagnostic,stage:'awaiting-native-destination'},
 {stage:'packaged-save-recovery',...diagnostic,stage:'rejected-directory-destination'}, capture,
 {stage:'bounded-cycle-summary',cycleDurationsMs:[20],fullQualification:false},
 {stage:'app-exited',code:0},{stage:'fixture-closed'}];
const encode = rows => Buffer.from(rows.map(x=>JSON.stringify(x)).join('\n')+'\n');
test('concrete frozen producer flattens the export stage discriminator',()=>{
  assert.deepEqual(rows.slice(3,5).map(x=>x.stage),['awaiting-native-destination','rejected-directory-destination']);
  assert.equal(bindStockExportTranscript(encode(rows),9,sha).productMemoryQualified,false);
});
for(const [name,edit] of [
 ['refuses missing shutdown evidence',x=>x.pop()],
 ['refuses a failed app shutdown',x=>x.at(-2).code=2],
 ['refuses a helper result claiming full memory qualification',x=>x[3].memoryQualified=true],
 ['refuses wrong independently pinned payload',x=>x[5].raw.sha256='b'.repeat(64)],
 ['refuses incomplete recovery',x=>x[4].verifiedPayloadBytes=8],
 ['refuses reordered export phases',x=>[x[3],x[4]]=[x[4],x[3]]],
 ['refuses forged full cycle summary',x=>x[6].fullQualification=true]
]) test(name,()=>{const d=structuredClone(rows);edit(d);assert.throws(()=>bindStockExportTranscript(encode(d),9,sha));});
test('three-cycle receipt requires all ordinals, payloads, and timings',()=>{
 const cycle=ordinal=>rows.slice(2,6).map(x=>('ordinal' in x?{...x,ordinal}:x));
 const triple=[...rows.slice(0,2),...cycle(1),...cycle(2),...cycle(3),{...rows[6],cycleDurationsMs:[20,20,20]},...rows.slice(-2)];
 const verify=x=>bindStockExportTranscript(encode(x),9,sha,3);
 assert.equal(verify(triple).verifiedCycles,3);
 assert.equal(verify(triple).productMemoryQualified,false);
 for(const edit of [a=>a.splice(7,1),a=>a[6].ordinal=1,a=>a[9].bytes=8,a=>a.at(-3).cycleDurationsMs.reverse().pop()]){
  const d=structuredClone(triple);edit(d);assert.throws(()=>verify(d));
 }
});
