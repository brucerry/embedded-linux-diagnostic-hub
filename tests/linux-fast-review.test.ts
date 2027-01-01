import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import test from 'node:test';
import { canonicalRecord, reviewSubject } from '../scripts/lib/release-review.mjs';
import {
    fastReviewLocation,
    fastReviewRef,
    linuxFastSubject,
    verifyLinuxFastDecision,
} from '../scripts/lib/linux-fast-review.mjs';

const source = { commit: 'a'.repeat(40), tree: 'b'.repeat(40), sourceSHA256: 'c'.repeat(64) };
const policy = {
    sourceSHA256: source.sourceSHA256,
    reviewed: true,
    profile: 'fast',
    runtime: 'linux/x64/v24.22.2',
    observerMode: 'sampled',
    gcMode: 'forced-diagnostic',
};
const bytes = Buffer.from(JSON.stringify(policy));

test('Main reads one commit-specific note while version runs keep their pinned review ref', () => {
    const { commit } = source;
    assert.deepEqual(fastReviewLocation(commit, 'refs/heads/main'), {
        ref: 'refs/notes/diagnostic-hub/linux-fast/' + commit,
        file: commit,
    });
    for (const ref of [
        'refs/tags/v0.6.0',
        'refs/heads/release/v060-qualified-source',
        'refs/heads/main-copy',
        undefined,
    ]) {
        assert.deepEqual(fastReviewLocation(commit, ref), {
            ref: 'refs/heads/reviews/v060-fast-' + commit,
            file: 'reviews/memory/linux-fast.json',
        });
    }
    for (const invalid of ['HEAD', '', commit + '/extra', '../' + commit]) {
        assert.throws(() => fastReviewLocation(invalid, 'refs/heads/main'));
        assert.throws(() => fastReviewLocation(invalid, 'refs/tags/v0.6.0'));
    }
});

test('Linux fast review binds the exact bytes to a distinct commit and tree', () => {
    assert.equal(fastReviewRef(source.commit), 'refs/heads/reviews/v060-fast-' + source.commit);
    assert.throws(() => fastReviewRef('HEAD'));
    const raw = linuxFastSubject(source, bytes);
    const subject = JSON.parse(raw.toString());
    assert.equal(subject.kind, 'diagnostic-hub-linux-fast-adoption');
    assert.deepEqual(subject.policy, reviewSubject(bytes));
    assert.equal(subject.sourceCommit, source.commit);
    assert.equal(subject.sourceTree, source.tree);
    assert.equal(subject.sourceSHA256, source.sourceSHA256);
    for (const field of ['commit', 'tree']) {
        assert.notDeepEqual(linuxFastSubject({ ...source, [field]: '0'.repeat(40) }, bytes), raw);
    }
    assert.notDeepEqual(
        linuxFastSubject(source, Buffer.from(JSON.stringify({ ...policy, extra: true }))),
        raw,
    );
});

test('Linux fast release rejects different scope, invalid bytes and unsigned data', () => {
    for (const diff of [
        { profile: 'scale' },
        { runtime: 'linux/x64/v24.22.3' },
        { reviewed: false },
        { sourceSHA256: 'd'.repeat(64) },
        { observerMode: 'disabled' },
        { gcMode: 'normal' },
    ])
        assert.throws(() =>
            linuxFastSubject(source, Buffer.from(JSON.stringify({ ...policy, ...diff }))),
        );
    for (const invalid of [
        canonicalRecord(policy),
        Buffer.alloc(0),
        Buffer.alloc(48001),
        Buffer.from([255]),
    ]) {
        assert.throws(() => linuxFastSubject(source, invalid));
    }
    const envelope = { policy: bytes.toString(), sha256: reviewSubject(bytes).sha256 };
    assert.throws(
        () => verifyLinuxFastDecision(source, canonicalRecord(envelope)),
        /Independent review/,
    );
    assert.throws(() =>
        verifyLinuxFastDecision(source, canonicalRecord({ ...envelope, sha256: 'd'.repeat(64) })),
    );
    assert.throws(() =>
        verifyLinuxFastDecision(source, canonicalRecord({ ...envelope, review: {}, extra: true })),
    );
});

test('Linux v0.6.0 replaces both variable inputs from the signed decision before enforcing the gate', async () => {
    const yaml = createRequire(import.meta.url)('js-yaml');
    const workflow = yaml.load(await readFile('.github/workflows/linux-portable.yml', 'utf8'));
    const step = workflow.jobs.build.steps.find((r: { run?: string }) =>
        r.run?.includes('read-linux-fast-review.mjs'),
    );
    const parts = [
        'set -euo pipefail',
        'version=$(node -p',
        'require("./package.json").version',
        '"$GITHUB_REF" == refs/tags/v0.6.0',
        'refs/heads/release/v060-qualified-*',
        '"$GITHUB_REF" == refs/heads/main',
        '"$version" == 0.6.0',
        'node scripts/ci/read-linux-fast-review.mjs\n',
        'HUB_MEMORY_POLICY_JSON=$(<validation/memory/linux-fast-policy.json)',
        'HUB_MEMORY_POLICY_SHA256=$(<validation/memory/linux-fast-policy.sha256)',
        '--entry=policy --policy-kind=fast --profile=fast',
        'npm run test:memory:fast',
    ];
    let previous = -1;
    for (const part of parts) {
        const pos = step.run.indexOf(part);
        assert.ok(pos > previous, part);
        previous = pos;
    }
    assert.equal(step['continue-on-error'], undefined);
    assert.equal(step.if, undefined);
});
