import assert from 'node:assert/strict';
import { constants as c } from 'node:fs';
import { lstat, open, readdir, realpath, statfs } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
const key=s=>[s.dev,s.ino].join(':');
const sha=b=>createHash('sha256').update(b).digest('hex');
async function privateDirectory(dir) {
    assert.equal(await realpath(dir),dir);
    const s=await lstat(dir,{bigint:true});
    assert.ok(s.isDirectory()&&s.uid===BigInt(process.getuid())&&(s.mode&0o777n)===0o700n);
    return s;
}
export async function beginAggregateFiles({root, token, baseline}) {
    assert.ok(path.isAbsolute(root)&&path.normalize(root)===root);
    assert.match(token,/^[a-f0-9]{32}$/); assert.equal(path.basename(root),token);
    assert.equal(path.basename(path.dirname(root)),'save-fault');
    assert.ok(Buffer.isBuffer(baseline) && baseline.length>=262144 && baseline.length<=1048576);
    const bytes=baseline.length, baselineSha256=sha(baseline);
    const full=path.join(root,'full'), retry=path.join(root,'retry');
    const initial=await Promise.all([root,full,retry].map(privateDirectory));
    const fingerprint=initial.map(key);
    const [fault, recovery]=await Promise.all([statfs(full,{bigint:true}),statfs(retry,{bigint:true})]);
    assert.ok(initial[1].dev!==initial[2].dev&&fault.type===0x01021994n);
    assert.ok(fault.bavail*fault.bsize<BigInt(bytes)&&recovery.bavail*recovery.bsize>=BigInt(bytes));
    assert.deepEqual(await readdir(full),[]);assert.deepEqual(await readdir(retry),[]);
    let failedJoined=false,finished=false;
    const stable=async()=>assert.deepEqual((await Promise.all([root,full,retry].map(privateDirectory))).map(key),fingerprint);
    const leaf='export-'+token+'.txt';
    return {baselineSha256,async assertEmptyFailure(){
        assert.ok(!failedJoined&&!finished); await stable(); assert.deepEqual(await readdir(full),[]);
        failedJoined=true;
    },async finish(){
        assert.ok(failedJoined&&!finished); finished=true;
        await stable();
        assert.deepEqual(await readdir(full),[]);assert.deepEqual(await readdir(retry),[leaf]);
        const dest=path.join(retry,leaf);
        const fd=await open(dest,c.O_RDONLY|c.O_NOFOLLOW|c.O_NONBLOCK);
        try {
            const s=await fd.stat({bigint:true});
            assert.ok(s.isFile()&&s.uid===BigInt(process.getuid())&&s.nlink===1n&&s.size===BigInt(bytes));
            const b=Buffer.alloc(bytes+1);let off=0;
            while(off<b.length){const r=await fd.read(b,off,b.length-off,off); if(r.bytesRead===0)break;off+=r.bytesRead;}
            const after=await fd.stat({bigint:true});
            assert.ok(off===bytes&&key(s)===key(after)&&s.mtimeNs===after.mtimeNs&&s.ctimeNs===after.ctimeNs);
            assert.equal(key(await lstat(dest,{bigint:true})),key(s));
            const retrySha256=sha(b.subarray(0,off));
            assert.equal(retrySha256,baselineSha256);
            await stable();
            return {retrySha256,retryBytes:off};
        }finally{await fd.close();}
    }};
}
