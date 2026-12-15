import assert from 'node:assert/strict';

export async function runNativeNormalSchedule({now,cycle,emit,packageSHA256,maxCycles=240}) {
  assert(/^[0-9a-f]{64}$/.test(packageSHA256));
  assert(Number.isSafeInteger(maxCycles)&&maxCycles>=101&&maxCycles<=240);
  let nativeOrdinal=0, measured=0, previous=-1;
  const read=()=>{
    const ms=Math.floor(now());
    assert(Number.isSafeInteger(ms)&&ms>=0&&ms>=previous,'clock invalid');
    previous=ms;return ms;
  };
  const began=read();
  emit({type:'start',mode:'normal',packageSHA256,ms:began});
  async function completed(){
    assert(nativeOrdinal<maxCycles,'native cycle cap reached');
    const started=read();
    const result=await cycle(++nativeOrdinal);
    const ended=read();
    assert(ended>started&&/^[0-9a-f]{64}$/.test(result?.payloadSHA256),'invalid completed native cycle');
    return {ended,payloadSHA256:result.payloadSHA256};
  }
  let boundary=began;
  while(boundary-began<300000) boundary=(await completed()).ended;
  emit({type:'measurement-start',ms:boundary});
  let end=boundary;
  while(measured<100||end-boundary<1800000){
    const row=await completed();end=row.ended;
    emit({type:'cycle',ordinal:++measured,ms:end,payloadSHA256:row.payloadSHA256});
  }
  emit({type:'measurement-end',ms:end});
  return Object.freeze({nativeOrdinal,measured,measurementMs:end-boundary,qualificationVerified:false});
}
