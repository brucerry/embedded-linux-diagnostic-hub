import assert from 'node:assert/strict';
import {scanReceiptStream} from './framing.mjs';

const WARMUP_MS=300_000, MEASURE_MS=1_800_000, CYCLES=100;
const digest=/^[0-9a-f]{64}$/;
const int=n=>Number.isSafeInteger(n)&&n>=0;

// Timing/sequence component only; does not validate real process admission,
// the list of workloads exercised, or independent producer provenance.
export async function checkWindow(source,expect){
  const {mode,packageSHA256,payloadSHA256}=expect;
  assert(['normal','forced'].includes(mode)&&digest.test(packageSHA256)&&digest.test(payloadSHA256));
  let phase='start', prev=-1, began, measure, lastCycle, measurementMs, count=0;
  const r=await scanReceiptStream(source,row=>{
    assert(int(row.ms)&&row.ms>=prev,'Non-monotonic time');
    prev=row.ms;
    switch(phase){
      case 'start':
        assert(row.type==='start'&&row.mode===mode&&row.packageSHA256===packageSHA256,'Wrong run identity');
        began=row.ms; phase='warmup'; break;
      case 'warmup':
        assert(row.type==='measurement-start'&&row.ms-began>=WARMUP_MS,'Warmup shorter than five minutes');
        measure=lastCycle=row.ms; phase='measure'; break;
      case 'measure':
        if(row.type==='cycle'){
          assert(row.ordinal===count+1&&row.ms>lastCycle&&row.payloadSHA256===payloadSHA256,'Missing/double cycle or wrong payload');
          count++; lastCycle=row.ms; break;
        }
        assert(row.type==='measurement-end'&&row.ms-measure>=MEASURE_MS&&count>=CYCLES,'Measurement too short or insufficient completed cycles');
        measurementMs=row.ms-measure; phase='exit'; break;
      case 'exit':
        assert(row.type==='exit'&&row.mode===mode&&row.result===(mode==='normal'?'clean':'forced'),'Missing matching exit witness');
        phase='done'; break;
      default: throw Error('Unexpected extra row after exit');
    }
  });
  assert.equal(phase,'done','Incomplete run');
  return Object.freeze({...r, mode, completedCycles:count, measurementMs, qualificationVerified:false});
}
