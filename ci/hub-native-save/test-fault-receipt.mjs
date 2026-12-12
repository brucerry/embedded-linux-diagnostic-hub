import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const src=readFileSync(new URL('./fault-add.cjs',import.meta.url),'utf8');
const lines=src.split('\n').filter(s=>s.includes("phase:'recovered'")&&s.includes('writeFileSync'));
assert.equal(lines.length,1);
for(const n of [1,2]){
    let row;
    const evidence=Array.from({length:n},(_,i)=>({token:String(i),errno:'ENOSPC',startTicks:'12'}));
    vm.runInNewContext(lines[0],{fs:{writeFileSync:(_,v)=>{row=JSON.parse(v)}},receipt:'unused',id:'capture',process:{pid:100},archive:'test',rendererPid:101,rendererStartTicks:'13',evidence,digest:()=> 'hash',baseline:Buffer.alloc(262144)});
    assert.equal(row.errno,'ENOSPC'); assert.equal(row.cycles.length,n); assert.equal(row.startTicks,'12');
    assert.equal(row.reportBytes,262144);
}
