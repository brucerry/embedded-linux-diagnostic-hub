import assert from 'node:assert/strict';
export function verify(rows, expected) {
 const hex=/^[a-f0-9]{64}$/;
 assert(hex.test(expected)&&Array.isArray(rows)&&rows.length>=104&&rows.length<=244);
 const [start,warm,...tail]=rows, clean=tail.pop(), end=tail.pop();
 assert.equal(start.type,'start'); assert.equal(warm.type,'measurement-start');assert.equal(end.type,'measurement-end'); assert.equal(clean.type,'exit');
 assert.equal(start.packageSHA256,expected);assert.equal(clean.result,'clean');assert.equal(clean.fixtureClosed,true);
 let previous=-1;
 for(const x of rows){
   assert.equal(x.mode,'forced');
   assert(Number.isSafeInteger(x.ms)&&x.ms>=previous);
   previous=x.ms;
 }
 assert(warm.ms-start.ms>=300000);assert(end.ms-warm.ms>=1800000);
 assert(tail.length>=100);
 let previousSample=1, previousCycle=warm.ms;
 for(const [i,row] of tail.entries()){
   assert.equal(row.type,'cycle');assert.equal(row.ordinal,i+1);assert(hex.test(row.payloadSHA256));
   assert(Number.isSafeInteger(row.gcOrdinal)&&row.gcOrdinal>previousSample);
   if(i>0)assert.equal(row.gcOrdinal,previousSample+1);
   assert(row.ms>previousCycle);
   assert.equal(row.mainGc,true);assert.equal(row.rendererGc,true);
   for(const part of [row.main,row.renderer]) assert(part&&Number.isSafeInteger(part.Rss)&&Number.isSafeInteger(part.Pss)&&part.Rss>=part.Pss&&part.Pss>0);
   previousSample=row.gcOrdinal;previousCycle=row.ms;
 }
 assert.equal(end.ms,previousCycle);
 return {cycles:tail.length,elapsedMs:end.ms-warm.ms,mode:'forced',qualificationVerified:false};
}
