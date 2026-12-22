import assert from 'node:assert/strict';
import { constants } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { selectedCohort } from './selected-json.mjs';

const fileIdentity = s => [s.dev,s.ino,s.mode,s.nlink,s.uid,s.size,s.mtimeNs,s.ctimeNs];
const dirIdentity = s => [s.dev,s.ino,s.mode,s.uid];
const maxBytes = 16 * 1024 ** 2;

// Private main-side fixture. root belongs to the harness, not the renderer.
export async function bindMainSaveWitness({root, expected, held, readLive}) {
    assert.ok(path.isAbsolute(root));
    assert.ok(constants.O_NOFOLLOW);
    const expectedIds = Object.freeze([...expected]);
    const uid = BigInt(process.getuid());
    const first = readLive();
    function stillLive() {
        const current=readLive();
        for (const key of ['host','owner','frame','profile']) {
            assert.ok(first[key]);
            assert.equal(current[key],first[key],key);
        }
        assert.equal(current.router,'idle');
    }
    stillLive();
    assert.equal(await fs.realpath(root),root);
    const base = await fs.lstat(root,{bigint:true});
    assert.ok(base.isDirectory() && base.uid===uid && (base.mode & 0o777n)===0o700n);
    const filename = path.join(root,'positive.json');
    let trusted;
    async function sample() {
        stillLive();
        assert.deepEqual(dirIdentity(await fs.lstat(root,{bigint:true})),dirIdentity(base));
        const file = await fs.open(filename,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
        try {
            const before=await file.stat({bigint:true});
            assert.ok(before.isFile() && before.uid===uid && before.nlink===1n &&
                (before.mode & 0o022n)===0n && before.size>0n && before.size<=BigInt(maxBytes));
            const identity=fileIdentity(before);
            assert.deepEqual(fileIdentity(await fs.lstat(filename,{bigint:true})),identity);
            if(trusted) assert.deepEqual(identity,trusted.identity);
            const bytes = Buffer.alloc(Number(before.size));
            let pos=0;
            while(pos<bytes.length) {
                const {bytesRead}=await file.read(bytes,pos,bytes.length-pos,pos);
                assert.ok(bytesRead>0);pos+=bytesRead;
            }
            assert.deepEqual(fileIdentity(await file.stat({bigint:true})),identity);
            assert.deepEqual(fileIdentity(await fs.lstat(filename,{bigint:true})),identity);
            assert.deepEqual(dirIdentity(await fs.lstat(root,{bigint:true})),dirIdentity(base));
            const digest=createHash('sha256').update(bytes).digest('hex');
            if(trusted) assert.equal(digest,trusted.digest);
            const cohort=selectedCohort(bytes,expectedIds,held);
            stillLive();
            return {identity,digest,cohort};
        } finally { await file.close(); }
    }
    trusted=await sample();
    stillLive();
    return Object.freeze({
        async verify() {
            const result=await sample();
            stillLive();
            return result.cohort;
        },
    });
}
