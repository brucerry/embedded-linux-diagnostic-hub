import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
    gitObjectID,
    sourceFingerprintInventory,
    sourceDigest,
} from './committed-source-bridge.mjs';

const git = (...args) =>
    execFileSync('git', ['--no-replace-objects', ...args], {
        encoding: 'utf8',
        maxBuffer: 4 * 1024 ** 2,
    });
/** Compare every worktree byte to the pinned Git tree even on Windows. Mode claims come
 * from Git. We do not infer POSIX permissions on a Windows checkout. */
export async function shippingSource(commit) {
    assert.match(commit, /^[a-f0-9]{40}$/);
    assert.equal(git('rev-parse', 'HEAD').trim(), commit);
    const tree = git('rev-parse', commit + '^{tree}').trim();
    assert.match(tree, /^[a-f0-9]{40}$/);
    const files = git('ls-tree', '-rz', tree).split('\0');
    assert.equal(files.pop(), '');
    assert.ok(files.length > 0 && files.length <= 10000);
    const root = await fs.realpath('.');
    const records = [];
    for (const row of files) {
        const entry = /^(100644|100755) blob ([a-f0-9]{40})\t([^\t]+)$/.exec(row);
        assert.ok(entry);
        const [, mode, oid, name] = entry;
        assert.ok(
            !name.includes('\\') && !name.split('/').some((p) => !p || p === '.' || p === '..'),
        );
        const file = path.join(root, name);
        assert.equal(await fs.realpath(file), file);
        const info = await fs.lstat(file);
        assert.ok(info.isFile() && info.nlink === 1 && info.size <= 16 * 1024 ** 2);
        const raw = await fs.readFile(file);
        assert.equal(gitObjectID('blob', raw), oid, 'Worktree differs: ' + name);
        records.push({ path: name, mode, oid, sha256: sourceDigest(raw) });
    }
    const adapterHash = records.find((r) => r.path === 'tests/fixtures/shipping-host.mts')?.sha256;
    assert.ok(adapterHash);
    return {
        commit,
        tree,
        inventorySHA256: sourceDigest(JSON.stringify(records)),
        count: records.length,
        sourceSHA256: sourceFingerprintInventory(records),
        adapterHash,
    };
}
