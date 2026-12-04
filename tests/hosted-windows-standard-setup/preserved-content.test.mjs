import assert from 'node:assert/strict';
import { mkdtemp, rm, unlink, writeFile, symlink } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { assertPreservedContent, readPreservationMarker } from './preserved-content.mjs';

test('profile comparison refuses changed bytes, deletion, oversized files and aliases', async (t) => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'hub-owned-profile-'));
    t.after(() => rm(root, { recursive:true, force:true }));
    const p = path.join(root,'hub-ci-preservation.txt');
    await writeFile(p,'retained');
    const first = await readPreservationMarker(root);
    await assertPreservedContent(root, first);
    await writeFile(p,'modified');
    await assert.rejects(assertPreservedContent(root, first), /marker changed/);
    await unlink(p);
    await assert.rejects(assertPreservedContent(root, first), {code:'ENOENT'});
    await writeFile(p,'a'.repeat(129));
    await assert.rejects(assertPreservedContent(root,first), /unbounded/);
    await unlink(p);
    const target = path.join(root,'unrelated');
    await writeFile(target,'retained');
    await symlink(target,p);
    await assert.rejects(assertPreservedContent(root,first), /single-link/);
});
