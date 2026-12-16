import assert from 'node:assert/strict';
import { constants, promises as fs } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
const digest = b => createHash('sha256').update(b).digest('hex');
const name = 'Diagnostic-Hub-Gateway-0.6.0.tar.gz';
const expected = '403eb1d71171ba3b6b1c2c9867ba371c955682e5291791bd7c2c508727a96861';
export async function placeGuardedArchive(source,release) {
    assert.equal(await fs.realpath(source),source);
    assert.equal(await fs.realpath(release),release);
    assert.notEqual(source,release);
    assert.ok((await fs.lstat(release)).isDirectory());
    const input = await fs.open(path.join(source,name),constants.O_RDONLY|constants.O_NOFOLLOW);
    let bytes;
    try {
        const before=await input.stat();
        assert.ok(before.isFile()&&before.size>0&&before.size<=8*1024*1024);
        bytes=await input.readFile();
        const after=await input.stat();
        assert.equal(after.size,before.size);assert.equal(bytes.length,before.size);
        assert.equal(digest(bytes),expected);
    } finally { await input.close(); }
    const temp=await fs.mkdtemp(path.join(release,'.gateway-placement-'));
    const provisional=path.join(temp,name);
    try {
        await fs.writeFile(provisional,bytes,{flag:'wx',mode:0o644});
        assert.equal(digest(await fs.readFile(provisional)),expected);
        await fs.link(provisional,path.join(release,name)); // Exclusive without replacing a prior producer's output.
        return {name,sha256:expected,bytes:bytes.length};
    } finally { await fs.rm(temp,{recursive:true,force:true}); }
}
