import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { constants, type BigIntStats } from 'node:fs';
import { createHash } from 'node:crypto';

const identity = (s: BigIntStats) =>
    [s.dev,s.ino,s.uid,s.mode,s.nlink,s.size,s.mtimeNs,s.ctimeNs];
const directoryIdentity = (s: BigIntStats) => [s.dev,s.ino,s.uid,s.mode];

/** Test-owned output only. Pin identity at admission, then recheck bytes and ownership
 * before removing precisely the file this cycle generated. No recursive cleanup. */
export async function bindMeasuredOutputRetirement(input: {
    root: string; file: string; bytes: number; sha256: string;
    viewerDownload?: {ordinal:number;name:string;format:string};
}) {
    const {root,file,bytes,sha256}=input;
    assert.equal(path.dirname(file),root);
    if(input.viewerDownload){
        const {ordinal,name,format}=input.viewerDownload;
        assert.ok(Number.isSafeInteger(ordinal)&&ordinal>=0&&
            ['svg','png','pdf'].includes(format)&&
            typeof name==='string'&&name.length>0&&name.length<=200&&
            name.toLowerCase().endsWith('.'+format));
        assert.equal(path.basename(file),ordinal+'-'+name.replace(/[^a-zA-Z0-9._-]/g,'_'));
    }else assert.match(path.basename(file), /^(?:report-[a-f0-9-]{36}\.(?:json|csv|md|txt)|report\.json)$/);
    assert.ok(Number.isSafeInteger(bytes)&&bytes>0&&bytes<=128*1024**2);
    assert.match(sha256,/^[a-f0-9]{64}$/);
    assert.ok(constants.O_NOFOLLOW&&typeof process.getuid==='function');
    const dir=async()=>{
        assert.equal(await fs.realpath(root),root);
        const info=await fs.lstat(root,{bigint:true});
        assert.ok(info.isDirectory()&&!info.isSymbolicLink()&&
            info.uid===BigInt(process.getuid!())&&(info.mode&0o777n)===0o700n);
        return directoryIdentity(info);
    };
    const pinnedRoot=await dir();
    async function inspect(expected?: bigint[]) {
        assert.deepEqual(await dir(),pinnedRoot);
        const fd=await fs.open(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
        try {
            const first=await fd.stat({bigint:true});
            assert.ok(first.isFile()&&first.nlink===1n&&first.uid===pinnedRoot[2]&&
                first.size===BigInt(bytes)&&(first.mode&0o022n)===0n);
            const pinned=identity(first);
            if(expected)assert.deepEqual(pinned,expected);
            assert.deepEqual(identity(await fs.lstat(file,{bigint:true})),pinned);
            const chunk=Buffer.alloc(65536),hash=createHash('sha256');
            let pos=0;
            while(pos<bytes){
                const {bytesRead}=await fd.read(chunk,0,Math.min(chunk.length,bytes-pos),pos);
                assert.ok(bytesRead>0);hash.update(chunk.subarray(0,bytesRead));pos+=bytesRead;
            }
            assert.equal(hash.digest('hex'),sha256);
            assert.deepEqual(identity(await fd.stat({bigint:true})),pinned);
            assert.deepEqual(identity(await fs.lstat(file,{bigint:true})),pinned);
            assert.deepEqual(await dir(),pinnedRoot);
            return pinned;
        }finally{await fd.close()}
    }
    const pinned=await inspect();
    let attempted=false;
    return Object.freeze({
        verify: async()=>{assert.ok(!attempted);await inspect(pinned)},
        async retire(joined:()=>Promise<void>){
            assert.ok(!attempted);attempted=true;
            await joined();
            await inspect(pinned);
            assert.deepEqual(await dir(),pinnedRoot);
            assert.deepEqual(identity(await fs.lstat(file,{bigint:true})),pinned);
            await fs.unlink(file);
            await assert.rejects(fs.lstat(file),{code:'ENOENT'});
            assert.deepEqual(await dir(),pinnedRoot);
            return Object.freeze({bytes,sha256,removed:true});
        },
    });
}
