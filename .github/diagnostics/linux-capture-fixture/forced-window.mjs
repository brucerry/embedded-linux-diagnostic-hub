import assert from 'node:assert/strict';
const hash=/^[a-f0-9]{64}$/;
export async function forcedWindow({now, cycle, emit, packageSHA256, maxCycles=240}) {
 assert(hash.test(packageSHA256));
 assert(Number.isSafeInteger(maxCycles)&&maxCycles>=101&&maxCycles<=240);
 let previous=-1,native=0,measured=0;
 const read=()=>{const ms=Math.floor(now());assert(Number.isSafeInteger(ms)&&ms>=0&&ms>=previous);previous=ms;return ms;};
 const began=read();
 emit({type:'start',mode:'forced',packageSHA256,ms:began});
 const run=async()=>{
  assert(native<maxCycles,'forced cycle cap reached');
  const t=read();
  const result=await cycle(++native);
  const ms=read();
  assert(ms>t&&hash.test(result?.payloadSHA256));
  const s=result?.forcedGc;
  assert(s?.mode==='forced'&&s?.mainGc===true&&s?.rendererGc===true&&Number.isSafeInteger(s.ordinal)&&s.ordinal===native+1);
  return {ms,payloadSHA256:result.payloadSHA256,gcOrdinal:s.ordinal,mainGc:true,rendererGc:true,main:s.usage?.main,renderer:s.usage?.renderer};
 };
 let t=began;
 while(t-began<300000)t=(await run()).ms;
 const boundary=t;emit({type:'measurement-start',mode:'forced',ms:boundary});
 while(measured<100||t-boundary<1800000){
  const row=await run();
  t=row.ms;emit({type:'cycle',mode:'forced',ordinal:++measured,...row});
 }
 emit({type:'measurement-end',mode:'forced',ms:t});
 return Object.freeze({native,measured,warmupMs:boundary-began,measurementMs:t-boundary,qualificationVerified:false});
}
