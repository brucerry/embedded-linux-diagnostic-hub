// Fetch one data blob without checking out or executing anything from the review ref.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { shippingSource } from '../lib/shipping-source.mjs';
import {
    fastReviewFile,
    fastReviewRef,
    verifyLinuxFastDecision,
} from '../lib/linux-fast-review.mjs';

const { GITHUB_SHA: commit, GITHUB_REPOSITORY: repository } = process.env;
assert.equal(repository, 'brucerry/embedded-linux-diagnostic-hub');
const ref = fastReviewRef(commit);
const source = await shippingSource(commit);
const git = (...args) =>
    execFileSync('git', ['--no-replace-objects', ...args], { maxBuffer: 65536, timeout: 45000 });
git('fetch', '--no-tags', '--depth=1', 'origin', ref);
const head = git('rev-parse', '--verify', 'FETCH_HEAD^{commit}').toString().trim();
assert.match(head, /^[0-9a-f]{40}$/);
const raw = git('cat-file', 'blob', head + ':' + fastReviewFile);
const oid = git('rev-parse', head + ':' + fastReviewFile)
    .toString()
    .trim();
assert.match(oid, /^[0-9a-f]{40}$/);
assert.equal(
    git('ls-tree', '-rz', head).toString(),
    '100644 blob ' + oid + '\t' + fastReviewFile + '\0',
);
const { bytes, sha256 } = verifyLinuxFastDecision(source, raw);
const save = (name, data) =>
    writeFile('validation/memory/' + name, data, { mode: 0o600, flag: 'wx' });
await save('linux-fast-decision.json', raw);
await save('linux-fast-policy.json', bytes);
await save('linux-fast-policy.sha256', sha256);
console.log(JSON.stringify({ commit, tree: source.tree, ref, head, bytes: bytes.length, sha256 }));
