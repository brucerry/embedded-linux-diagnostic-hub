import assert from 'node:assert/strict';
import {open,lstat} from 'node:fs/promises';
import {constants} from 'node:fs';
import {randomBytes} from 'node:crypto';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const asset='Diagnostic-Hub-linux-x64.tar.gz';
const keys=['dev','ino','mode','size','nlink','mtimeNs','ctimeNs'];
export async function tarAsarDigest(file, expectedHash, source) {
  assert.equal(path.basename(file),asset);
  assert.match(expectedHash,/^[a-f0-9]{64}$/);
  const lib=name=>pathToFileURL(path.resolve(source,'scripts','lib',name)).href;
  const {observeLinuxGzipTar,linuxObservationWindow,LINUX_ARCHIVE_LIMITS}=await import(lib('linux-archive-members.mjs'));
  const {normalizeLinuxPackagerCensus}=await import(lib('linux-release-observation.mts'));
  const fd=await open(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try {
    const first=await fd.stat({bigint:true});
    assert(first.isFile()&&first.nlink===1n&&first.size>0n&&first.size<=BigInt(LINUX_ARCHIVE_LIMITS.compressed));
    const startedMs=performance.now();
    const window=linuxObservationWindow({requestId:randomBytes(16).toString('hex'),startedMs,deadlineMs:startedMs+120000,now:()=>performance.now()});
    const census=await observeLinuxGzipTar(fd.createReadStream({autoClose:false}),{bytes:Number(first.size),sha256:expectedHash},window);
    for (const check of [await fd.stat({bigint:true}),await lstat(file,{bigint:true})])
      for (const k of keys) assert.equal(check[k],first[k],'Pinned archive changed while reading');
    const matches=normalizeLinuxPackagerCensus(census,asset).payloadEntries.filter(x=>x.path==='resources/app.asar');
    assert.equal(matches.length,1,'Expected a single bundled ASAR');
    assert(matches[0].kind==='file'&&matches[0].bytes>0,'Bundled ASAR is not a nonempty regular file');
    return matches[0].sha256;
  }finally{await fd.close();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  assert.equal(process.argv.length,5);
  console.log(await tarAsarDigest(process.argv[2],process.argv[3],process.argv[4]));
}
