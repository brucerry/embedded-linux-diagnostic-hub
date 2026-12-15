import assert from 'node:assert/strict';
import {constants as F, openSync, closeSync, writeSync, fchmodSync} from 'node:fs';
import {open,lstat} from 'node:fs/promises';
import {checkWindow} from './window.mjs';

const LIMIT=4*1024*1024;
export function newReceipt(file){
  const fd=openSync(file,F.O_CREAT|F.O_EXCL|F.O_WRONLY|F.O_NOFOLLOW,0o600);
  let bytes=0, closed=false;
  try{fchmodSync(fd,0o600)}catch(e){closeSync(fd);throw e}
  return {
    emit(row){
      assert(!closed);
      const b=Buffer.from(JSON.stringify(row)+'\n');
      assert(b.length<=4097&&bytes+b.length<=LIMIT);
      for(let n=0;n<b.length;){
        const count=writeSync(fd,b,n,b.length-n);
        assert(count>0);
        n+=count;
      }
      bytes+=b.length;
    },
    close(){if(!closed){closed=true;closeSync(fd);}}
  };
}
const same=(a,b)=>a.ino===b.ino&&a.dev===b.dev&&a.size===b.size&&a.mtimeNs===b.mtimeNs&&a.ctimeNs===b.ctimeNs;
function valid(s){
  return s.isFile()&&s.nlink===1n&&s.uid===BigInt(process.getuid())&&(s.mode&0o777n)===0o600n&&s.size>0n&&s.size<=BigInt(LIMIT);
}
export async function readReceipt(file,expect){
  const pathBefore=await lstat(file,{bigint:true});
  assert(valid(pathBefore),'Receipt must be a bounded, private regular file');
  const f=await open(file,F.O_RDONLY|F.O_NOFOLLOW|F.O_NONBLOCK);
  try{
    const before=await f.stat({bigint:true});
    assert(valid(before)&&same(before,pathBefore),'Receipt identity changed at open');
    const stream=f.createReadStream({autoClose:false,start:0,end:Number(before.size)-1,highWaterMark:65536});
    const r=await checkWindow(stream,expect);
    const after=await f.stat({bigint:true}), pathAfter=await lstat(file,{bigint:true});
    assert(valid(after)&&valid(pathAfter)&&same(before,after)&&same(before,pathAfter)&&BigInt(r.bytes)===before.size,'Receipt identity or contents changed');
    return r;
  } finally{await f.close()}
}
