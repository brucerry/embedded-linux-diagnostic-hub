/** CI preflight: production reader, exact archive and independently selected bytes; no install. */
import assert from 'node:assert/strict';
import {createReadStream} from 'node:fs';
import {lstat,readFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
const [source,asset,expectedSHA,inventory]=process.argv.slice(2);
assert.equal(process.argv.length,6);
assert.match(expectedSHA,/^[a-f0-9]{64}$/);
const info=await lstat(asset);
assert.ok(info.isFile() && info.nlink===1 && info.size>0);
const load=n=>import(pathToFileURL(path.join(source,'scripts/lib',n)));
const {observeLinuxGzipTar,linuxObservationWindow}=await load('linux-archive-members.mjs');
const {normalizeLinuxPackagerCensus}=await load('linux-release-observation.mts');
const startedMs=performance.now();
const window=linuxObservationWindow({requestId:randomBytes(16).toString('hex'),startedMs,
    deadlineMs:startedMs+30000,now:()=>performance.now()});
const report=await observeLinuxGzipTar(createReadStream(asset,{highWaterMark:65536}),
    {bytes:info.size,sha256:expectedSHA},window);
const entries=normalizeLinuxPackagerCensus(report,'Diagnostic-Hub-linux-x64.tar.gz').payloadEntries
    .filter(x=>x.kind==='file');
const expected=JSON.parse(await readFile(inventory,'utf8')).files;
assert.equal(Object.keys(expected).length,80);
assert.equal(entries.length,Object.keys(expected).length);
for(const item of entries) {
 const rel=item.path.replace(/^app\//,'');
 const record=expected[rel];
 assert.ok(record,rel);
 assert.deepEqual([item.bytes,item.sha256,item.mode],[record.bytes,record.sha256,Number(record.mode)]);
}
console.log(JSON.stringify({archiveSHA256:expectedSHA,files:entries.length,installed:false,publicationAllowed:false}));
