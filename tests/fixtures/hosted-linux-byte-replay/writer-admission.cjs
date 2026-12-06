function writerAdmission(snapshot, expected=2113, full=16384, prompt=17) {
 const check=(ok,m)=>{if(!ok)throw Error(m);};
 const {intervalEvidence:v,produced}=snapshot;
 check(v?.timingOverflow===false&&Number.isSafeInteger(expected)&&expected>1&&expected<=4096&&v.receiveTimings?.length===expected&&v.admissionTimings?.length===expected,"rows");
 let writerMs=0,batchGateMs=0,batchGateCount=0,receiveAdmissionMs=0,evidenceBytes=0;
 for(let i=0;i<expected;i++){
   const w=v.admissionTimings[i], r=v.receiveTimings[i], expectedBytes=i===expected-1?prompt:full;
   check(w.length===5&&r.length===5&&w[0]===i&&r[0]===i&&w[1]===expectedBytes&&r[4]===expectedBytes,"ordinal/bytes");
   const [, ,elapsed,gate,count]=w, [,start,end]=r, receiverMs=end-start;
   check([elapsed,gate,receiverMs].every(x=>Number.isFinite(x)&&x>=0&&x<=220000)&&gate<=elapsed&&elapsed<=receiverMs+.1,"duration");
   check((count===1||count===0)&&(count!==0||gate===0),"gate count");
   writerMs+=elapsed;batchGateMs+=gate;batchGateCount+=count;receiveAdmissionMs+=receiverMs;evidenceBytes+=expectedBytes;
 }
 check(writerMs<=receiveAdmissionMs+.5&&batchGateMs<=writerMs&&evidenceBytes===produced,"aggregate");
 return {matchedWriterCount:expected,evidenceBytes,writerMs,batchGateMs,batchGateCount,receiveAdmissionMs};
}
module.exports=writerAdmission;
