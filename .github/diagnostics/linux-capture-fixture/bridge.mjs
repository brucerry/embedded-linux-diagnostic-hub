import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

const cycleStages=['run-requested','awaiting-native-destination','rejected-directory-destination','capture-and-retire'];
const digest = /^[a-f0-9]{64}$/;
const positiveInteger = n => Number.isSafeInteger(n) && n > 0;

// The caller must separately establish the provenance of this transcript and
// package identity. This accepts only a bounded diagnostic sequence, never a soak.
export function bindStockExportTranscript(transcript, exactPayloadBytes, exactPayloadSHA256, expectedCycles=1) {
  assert(Number.isSafeInteger(expectedCycles)&&expectedCycles>=1&&expectedCycles<=3);
  assert(Buffer.isBuffer(transcript) && transcript.length > 0 && transcript.length <= 16384);
  assert(positiveInteger(exactPayloadBytes) && digest.test(exactPayloadSHA256));
  const raw = new TextDecoder('utf-8', {fatal:true}).decode(transcript);
  assert(raw.endsWith('\n'));
  const rows = raw.slice(0,-1).split('\n').map(line => {
    assert(line.length > 0 && line.length <= 4096);
    const obj = JSON.parse(line);
    assert.equal(JSON.stringify(obj), line);
    return obj;
  });
  const stages=['visible-fuse-window','trusted-connection',...Array.from({length:expectedCycles},()=>cycleStages).flat(),'bounded-cycle-summary','app-exited','fixture-closed'];
  assert.deepEqual(rows.map(row=>row.stage),stages);
  const times=[];
  for(let i=0;i<expectedCycles;i++){
    const [request,cancelled,recovered,capture]=rows.slice(2+i*4,6+i*4);
    assert.equal(request.ordinal,i+1);
    assert.equal(capture.ordinal,i+1);
    assert.equal(capture.bytes,exactPayloadBytes);
    assert.equal(capture.raw?.bytes,exactPayloadBytes);
    assert.equal(capture.raw?.sha256,exactPayloadSHA256);
    assert(positiveInteger(capture.raw?.frames));
    for(const event of [cancelled,recovered]){
      assert.equal(event.diagnosticOnly,true);
      assert.equal(event.memoryQualified,false);
      assert.equal(event.verifiedPayloadBytes,exactPayloadBytes);
    }
    assert(positiveInteger(capture.durationMs));
    times.push(capture.durationMs);
  }
  const [summary,exit]=rows.slice(-3,-1);
  assert.deepEqual(summary.cycleDurationsMs,times);
  assert.equal(summary.fullQualification,false);
  assert.equal(exit.code,0);
  return Object.freeze({schema:1,scope:'stock-export-diagnostic-transcript',
    transcriptSHA256:createHash('sha256').update(transcript).digest('hex'),
    verifiedPayloadBytes:exactPayloadBytes, verifiedCycles:expectedCycles, appExitCode:0, productMemoryQualified:false});
}
