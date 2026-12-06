function serialGapAttribution(gaps, receives, expectedCount) {
  const cap=4096, limit=220000;
  const check=(v)=>typeof v==="number"&&Number.isFinite(v)&&v>=0&&v<=limit;
  if(!Number.isSafeInteger(expectedCount)||expectedCount<2||expectedCount>cap||
     !Array.isArray(gaps)||gaps.length!==expectedCount-1||!Array.isArray(receives)||receives.length!==expectedCount)throw Error("count");
  let past=-1;
  for(const [i,a,b] of gaps){if(i!==past+2||!check(a)||!check(b)||b<a)throw Error("gap");past++;}
  past=-1;let priorEnd=0;
  for(const [i,a,b,c] of receives){
    if(i!==++past||![a,b,c].every(check)||a<priorEnd||b<a||c<b)throw Error("receive");priorEnd=c;
  }
  // Credit only the preceding receive for each producer gap, not later or out-of-order work.
  const ir=(a,b,c,d)=>Math.max(0,Math.min(b,d)-Math.max(a,c));
  let totalMs=0,captureWaitOverlapMs=0,displayWaitOverlapMs=0,priorGapEnd=0;
  for(const [i,a,b] of gaps){
    if(a<priorGapEnd)throw Error("gap order");priorGapEnd=b;
    const [,x,y,z]=receives[i-1];
    totalMs+=b-a;
    captureWaitOverlapMs+=ir(a,b,x,y);
    displayWaitOverlapMs+=ir(a,b,y,z);
  }
  const unmatchedMs=totalMs-captureWaitOverlapMs-displayWaitOverlapMs;
  if(unmatchedMs<-.001)throw Error("double count");
  return {totalMs,captureWaitOverlapMs,displayWaitOverlapMs,unmatchedMs:Math.max(0,unmatchedMs)};
}
module.exports=serialGapAttribution;
