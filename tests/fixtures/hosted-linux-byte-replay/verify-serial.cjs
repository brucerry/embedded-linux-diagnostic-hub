'use strict';
const fs=require('node:fs'),a=require('node:assert/strict'),path=require('node:path'),{createHash}=require('node:crypto'),{crc32}=require('node:zlib');
const bodyBytes=33*1024**2,tail=Buffer.from('rawtail33mibmarker'),prompt=Buffer.from('\r\nqualification# ');
const expected=Buffer.concat([Buffer.alloc(bodyBytes-tail.length,120),tail,prompt]);
function verify(work,out,id) {
    a.match(id,/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/);
    a.equal(fs.realpathSync(work),work);
    const dir=fs.lstatSync(work);a.ok(dir.isDirectory()&&dir.uid===process.getuid()&&!dir.isSymbolicLink()&&(dir.mode&0o077)===0);
    a.equal(out,path.join(work,'capture-family.json'));
    const fd=fs.openSync(out,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
    let data;
    try{
       const before=fs.fstatSync(fd,{bigint:true});
       a.ok(before.isFile()&&before.uid===BigInt(process.getuid())&&before.nlink===1n&&before.size>0n&&before.size<=75n*1024n**2n);
       data=fs.readFileSync(fd); a.equal(BigInt(data.length),before.size);
       const after=fs.fstatSync(fd,{bigint:true});
       for(const k of ['dev','ino','uid','nlink','size','mtimeNs','ctimeNs'])a.equal(after[k],before[k]);
    } finally {fs.closeSync(fd);}
    const report=JSON.parse(data); a.equal(report.schemaVersion,3);
    a.ok(Array.isArray(report.captures)); a.equal(report.captures.length,1);
    a.equal(report.summary.captures,1);a.equal(report.summary.complete,1);a.equal(report.summary.incomplete,0);a.equal(report.summary.verifiedCommittedBytes,expected.length);
    const doc=report.captures[0],row=doc.capture; a.equal(doc.schemaVersion,3);a.equal(doc.captureComplete,true);a.equal(doc.verifiedCommittedBytes,expected.length);
    a.equal(row.id,id);a.equal(row.header.transport,'serial');a.equal(row.state,'complete');
    a.equal(row.committedBytes,expected.length);a.equal(row.observedBytes,expected.length);
    a.equal(doc.outcome.completion,'prompt-observed');a.equal(doc.outcome.exitCode,null);a.equal(doc.outcome.truncated,false);
    a.ok(Array.isArray(doc.rawObservations));a.equal(doc.rawObservations.length,row.committedFrames);
    let observed=0; const raw=createHash('sha256');
    for(const frame of doc.rawObservations){
       a.equal(frame.stream,'serial');
       a.equal(typeof frame.base64,'string');a.ok(frame.base64.length<=21848);
       const b=Buffer.from(frame.base64,'base64');a.equal(frame.base64,b.toString('base64'));
       a.ok(b.length>0&&b.length<=16384&&observed+b.length<=expected.length);
       a.equal(crc32(b).toString(16).padStart(8,'0'),frame.crc32);
       a.ok(b.equals(expected.subarray(observed,observed+b.length)));
       observed+=b.length;raw.update(b);
    }
    a.equal(observed,expected.length);
    return {bodyBytes,promptBytes:prompt.length,observed,fileBytes:data.length,rawSha256:raw.digest('hex'),fileSha256:createHash('sha256').update(data).digest('hex')};
}
module.exports={verify};
if(require.main===module) console.log(JSON.stringify(verify(process.argv[2],process.argv[3],process.argv[4])));
