import assert from 'node:assert/strict';
import {constants as F,open,lstat} from 'node:fs/promises';
import {scanReceiptStream} from './framing.mjs';
import {verify} from './forced-receipt.mjs';
const LIMIT=4*1024*1024;
const same=(a,b)=>a.ino===b.ino&&a.dev===b.dev&&a.size===b.size&&a.mtimeNs===b.mtimeNs&&a.ctimeNs===b.ctimeNs;
function valid(s){
  return s.isFile()&&s.nlink===1n&&s.uid===BigInt(process.getuid())&&(s.mode&0o777n)===0o600n&&s.size>0n&&s.size<=BigInt(LIMIT);
}
export async function readForcedReceipt(file,expect){
  const pathBefore=await lstat(file,{bigint:true});
  assert(valid(pathBefore),'Receipt must be a bounded, private regular file');
  const f=await open(file,F.O_RDONLY|F.O_NOFOLLOW|F.O_NONBLOCK);
  try{
    const before=await f.stat({bigint:true});
    assert(valid(before)&&same(before,pathBefore),'Receipt identity changed at open');
    const stream=f.createReadStream({autoClose:false,start:0,end:Number(before.size)-1,highWaterMark:65536});
    const rows=[];
    const r=await scanReceiptStream(stream,row=>rows.push(row),{maxRows:244});
    const outcome=verify(rows,expect);
    const after=await f.stat({bigint:true}), pathAfter=await lstat(file,{bigint:true});
    assert(valid(after)&&valid(pathAfter)&&same(before,after)&&same(before,pathAfter)&&BigInt(r.bytes)===before.size,'Receipt identity or contents changed');
    return {...outcome,bytes:r.bytes,sha256:r.sha256};
  } finally{await f.close()}
}

if(process.argv.length===4){
 const result=await readForcedReceipt(process.argv[2],process.argv[3]);
 console.log(JSON.stringify(result));
}
