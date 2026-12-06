'use strict';
const fs=require('node:fs'), assert=require('node:assert/strict'), {createHash}=require('node:crypto');
const [out,mode,id,n]=process.argv.slice(2),result={id,bytes:Number(n)};
assert.ok(['verify','file'].includes(mode));
assert.ok([1048576,34603008].includes(result.bytes));
const seed=new Uint8Array(16128).fill(65);
const hash=b=>createHash('sha256').update(b).digest('hex');
        const fd=fs.openSync(out,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
        let data;
        try {
            const s=fs.fstatSync(fd); assert.ok(s.isFile()&&s.uid===process.getuid()&&s.size>0&&s.size<=80*1024**2);
            data=fs.readFileSync(fd);
            assert.equal(data.byteLength,s.size);
        } finally { fs.closeSync(fd); }
if(mode==='file'){console.log(JSON.stringify({fileDigest:hash(data)}));process.exit(0);}
        const saved=JSON.parse(data);assert.equal(saved.captures.length,1);
        const captured=saved.captures[0];assert.equal(captured.capture.id,result.id);
        let got=0;const actual=createHash('sha256'),expected=createHash('sha256');
        for(const obs of captured.rawObservations){
            const bytes=Buffer.from(obs.base64,'base64');got+=bytes.length;actual.update(bytes);
        }
        for(let offset=0;offset<result.bytes;offset+=seed.length)expected.update(seed.subarray(0,Math.min(seed.length,result.bytes-offset)));
        assert.equal(got,result.bytes);
        const digest=actual.digest('hex');assert.equal(digest,expected.digest('hex'));
console.log(JSON.stringify({digest,fileDigest:hash(data)}));
