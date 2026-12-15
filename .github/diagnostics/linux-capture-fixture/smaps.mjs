import assert from 'node:assert/strict';
const keys=['Rss','Pss','Private_Clean','Private_Dirty','Swap'];
export function preciseSmapsKb(text){
  assert(typeof text==='string'&&text.length<=16384);
  const found=new Map();
  for(const line of text.split('\n')){
    const label=line.split(':',1)[0];
    if(!keys.includes(label))continue;
    assert(!found.has(label),'Duplicate memory counter');
    const n=/^[A-Za-z_]+:[ \t]+([0-9]+)[ \t]+kB$/.exec(line)?.[1];
    assert(n&&Number.isSafeInteger(Number(n)),'Malformed memory counter');
    found.set(label,Number(n));
  }
  assert.equal(found.size,keys.length,'Missing memory counter');
  assert(found.get('Pss')<=found.get('Rss')&&found.get('Private_Clean')+found.get('Private_Dirty')<=found.get('Rss'),'Inconsistent memory counters');
  return Object.freeze(Object.fromEntries(keys.map(k=>[k,found.get(k)])));
}
