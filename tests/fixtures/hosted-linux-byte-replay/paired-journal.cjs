'use strict';
const a=require('node:assert/strict');
const f=require('node:fs');
const path=require('node:path');
const {crc32}=require('node:zlib');
const {createHash}=require('node:crypto');
const EXPECTED_BYTES=46434527;
const EXPECTED_HASH='701df6d3436ab7d885a62c16b6f03445f224011b4a09b0ecc57f7780b52cce58';
async function captureInPage(page) {
    const seed=new Uint8Array(16128).fill(65);
    const tail='rawtail33mibmarker';
    const last=seed.slice(0,33*1024**2%seed.length||seed.length);
    last.set(new TextEncoder().encode(tail),last.length-tail.length);
    const hex=b=>crc32(b).toString(16).padStart(8,'0');
    return page.evaluate(require('./paired-write-read.cjs'),{
        MiB:33,crc32:hex(seed),lastCrc32:hex(last),tail,fixedAt:'2026-12-07T00:00:00.000Z',
    });
}
function witnessCommitted(work,profile,result) {
    a.equal(profile,path.join(work,'profile'));
    a.equal(f.realpathSync(work),work);
    a.match(result.id,/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/);
    for(const k of ['writeMs','sealMs','readMs','cycleMs'])a.ok(Number.isSafeInteger(result[k])&&result[k]>=0);
    a.equal(result.bytes,34603008);a.equal(result.frames,2146);a.equal(result.batches,537);
    a.equal(result.physicalSerialQualified,false);a.equal(result.fullMemoryQualification,false);
    const dir=path.join(profile,'captures-v1',result.id);
    const uid=process.getuid();
    for(const p of [profile,path.join(profile,'captures-v1'),dir]){
        const m=f.lstatSync(p);a.ok(m.isDirectory()&&m.uid===uid&&!m.isSymbolicLink());a.equal(f.realpathSync(p),p);
    }
    const file=path.join(dir,'raw.jsonl');
    const fd=f.openSync(file,f.constants.O_RDONLY|f.constants.O_NOFOLLOW|f.constants.O_NONBLOCK);
    let sha;
    try{
        const st=f.fstatSync(fd,{bigint:true});
        a.ok(st.isFile()&&st.uid===BigInt(uid)&&st.nlink===1n&&st.size===BigInt(EXPECTED_BYTES));
        const hash=createHash('sha256'),buf=Buffer.alloc(1024*1024);
        let total=0,n;
        while((n=f.readSync(fd,buf,0,buf.length,null))>0){
            total+=n;a.ok(total<=EXPECTED_BYTES);hash.update(buf.subarray(0,n));
        }
        a.equal(total,EXPECTED_BYTES);
        const aft=f.fstatSync(fd,{bigint:true});
        for(const k of ['dev','ino','size','uid','nlink','mtimeNs','ctimeNs'])a.equal(aft[k],st[k]);
        sha=hash.digest('hex');a.equal(sha,EXPECTED_HASH);
    }finally{f.closeSync(fd);}
    const {id,...publicReceipt}=result;
    return {...publicReceipt,journalBytes:EXPECTED_BYTES,journalSha256:sha};
}
module.exports={captureInPage,witnessCommitted};
