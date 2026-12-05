'use strict';
const a=require('node:assert/strict'),f=require('node:fs'),path=require('node:path');
const {join}=require('./index-memory.cjs');
const [root,image,asar]=process.argv.slice(2);
const read=name=>JSON.parse(f.readFileSync(path.join(root,name),'utf8'));
const cycles=['seed','reopen-1','reopen-2'].map((name,ordinal)=>({ordinal,
    receipt:read(name+'.json'),closure:read(name+'-exit.json')}));
const indices=[1,2].map(n=>read('index-before-reopen-'+n+'.json'));
a.notEqual(indices[0].staleSHA256,indices[1].staleSHA256);
for(const [i,x] of indices.entries()){
    a.equal(x.ordinal,i+1);a.equal(x.phase,'old-index-present');
    a.match(x.staleSHA256,/^[a-f0-9]{64}$/);a.equal(x.artifactSHA256,image);
    a.equal(x.id,cycles[0].receipt.id);a.equal(x.profileInode,cycles[0].receipt.profileInode);
    a.deepEqual(x.evidence,cycles[0].receipt.evidence);
}
const result=join({image,asar,cycles});
// Sampled spread is a within-launch statistic, not a trend, limit, or GC comparison.
const sampleSpreadKiB=cycles.map(({receipt:r})=>Object.fromEntries(['main','renderer'].map(role=>{
    const values=r.indexMemory.stages.map(stage=>stage.sampled.find(p=>p.primary&&p.role===role).rssBytes);
    return [role,Math.round((Math.max(...values)-Math.min(...values))/1024)];
})));
process.stdout.write('::notice title=Packaged native index memory slice::'+
    JSON.stringify({...result,sampleSpreadKiB})+'\n');
