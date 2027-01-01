import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    frozenPublicationInventory,
    requireNewRelease,
    requireOwnedDraft,
    requireAnonymousDenial,
    firstAttemptMarker,
    draftPermissionDenied,
    requireConfirmedDraft,
    requireEmptyDraft,
    confirmNewDraft,
} from '../scripts/lib/release-draft.mjs';
const context = {
    tag: 'v0.4.0',
    version: '0.4.0',
    commit: 'a'.repeat(40),
    tagCommit: 'a'.repeat(40),
    repository: { private: false },
};

const source = { ...context, tag: 'v0.6.0', version: '0.6.0' };
const env = {
    GITHUB_ACTIONS: 'true',
    GITHUB_REPOSITORY: 'brucerry/embedded-linux-diagnostic-hub',
    GITHUB_EVENT_NAME: 'push',
    GITHUB_REF: 'refs/tags/v0.6.0',
    GITHUB_RUN_ATTEMPT: '1',
    GITHUB_RUN_ID: '123456789',
};
const base = requireNewRelease(source);
const run = { ...source, marker: firstAttemptMarker(base, env) };
const fresh = {
    id: 42,
    tag_name: source.tag,
    target_commitish: source.commit,
    name: source.tag,
    draft: true,
    body: run.marker,
    published_at: null,
    prerelease: false,
    assets: [],
};

test('v0.6.0 drafts remain bound to exactly one release run, including after staging', () => {
    for (const [key, alternate] of Object.entries({
        GITHUB_ACTIONS: 'false',
        GITHUB_REPOSITORY: 'other/repo',
        GITHUB_EVENT_NAME: 'workflow_dispatch',
        GITHUB_REF: 'refs/heads/main',
        GITHUB_RUN_ATTEMPT: '2',
        GITHUB_RUN_ID: '0',
    }))
        assert.throws(() => firstAttemptMarker(base, { ...env, [key]: alternate }));
    const previous = firstAttemptMarker(base, { ...env, GITHUB_RUN_ID: '12345678' });
    assert.notEqual(run.marker, previous);
    const staged = { ...fresh, assets: [{ id: 1 }] };
    assert.equal(requireOwnedDraft(staged, run), staged);
    assert.equal(requireConfirmedDraft(staged, run, '42'), staged);
    for (const id of [undefined, '', '041', '42.0', '43'])
        assert.throws(() => requireConfirmedDraft(staged, run, id));
    assert.throws(() => requireConfirmedDraft({ ...staged, id: 43 }, run, '42'));
    assert.throws(() => requireOwnedDraft(staged, { ...run, marker: previous }));
    for (const edit of [
        { body: base },
        { body: previous },
        { body: run.marker + ' ' },
        { target_commitish: 'main' },
        { tag_name: 'v0.6.1' },
        { draft: false },
        { published_at: '2026-10-15T00:00:00.000Z' },
        { prerelease: true },
        { id: -1 },
        { name: 'other' },
        staged,
    ])
        assert.throws(() => requireEmptyDraft({ ...fresh, ...edit }, run));
});

test('only an explicit GitHub integration denial permits a maintainer to supply the draft', async () => {
    const rejected = { message: 'Resource not accessible by integration' };
    const permission = (body: unknown, status = 403, headers = {}) =>
        draftPermissionDenied(new Response(JSON.stringify(body), { status, headers }));
    assert.ok(await permission(rejected));
    for (const body of [
        null,
        {},
        { message: 'secondary rate limit' },
        { ...rejected, extra: 'x'.repeat(4096) },
    ])
        assert.equal(await permission(body), false);
    for (const headers of [{ 'retry-after': '10' }, { 'x-ratelimit-remaining': '0' }])
        assert.equal(await permission(rejected, 403, headers), false);
    for (const status of [401, 404, 429, 500])
        assert.equal(await permission(rejected, status), false);
    assert.equal(await draftPermissionDenied(new Response('{', { status: 403 })), false);
});

test('new draft confirmation rechecks the release ID, source, and every empty-draft condition', async () => {
    let calls = 0;
    const observed = await confirmNewDraft(
        run,
        async () => (++calls === 1 ? [] : [fresh]),
        async (id: number) => {
            assert.equal(id, fresh.id);
            return fresh;
        },
        async (ms: number) => {
            assert.equal(ms, 15000);
        },
    );
    assert.equal(observed, fresh);
    assert.equal(calls, 2);
    const noWait = () => {
        throw Error('unexpected wait');
    };
    for (const edit of [
        { body: base },
        { id: 43 },
        { assets: [{ id: 1 }] },
        { draft: false },
        { target_commitish: 'b'.repeat(40) },
    ]) {
        await assert.rejects(
            confirmNewDraft(
                run,
                async () => [fresh],
                async () => ({ ...fresh, ...edit }),
                noWait,
            ),
        );
    }
    await assert.rejects(
        confirmNewDraft(
            run,
            async () => [fresh, fresh],
            async () => fresh,
            noWait,
        ),
        /exactly one/,
    );
    let waited = 0;
    await assert.rejects(
        confirmNewDraft(
            run,
            async () => [],
            async () => fresh,
            async (ms: number) => {
                waited += ms;
            },
        ),
        /did not become available/,
    );
    assert.equal(waited, 15 * 60 * 1000);
});
test('release draft guards refuse old tags, unrelated sources and published releases', () => {
    const marker = requireNewRelease(context);
    for (const modified of [
        { tag: 'v0.3.1', version: '0.3.1' },
        { tagCommit: 'b'.repeat(40) },
        { repository: { private: true } },
        { tag: 'v0.4.1' },
    ]) {
        assert.throws(() => requireNewRelease({ ...context, ...modified }));
    }
    const draft = {
        id: 1,
        tag_name: context.tag,
        draft: true,
        target_commitish: context.commit,
        body: marker,
    };
    assert.equal(requireOwnedDraft(draft, { ...context, marker }), draft);
    for (const modified of [
        { draft: false },
        { tag_name: 'v0.3.1' },
        { target_commitish: 'main' },
        { body: 'unowned' },
    ])
        assert.throws(() => requireOwnedDraft({ ...draft, ...modified }, { ...context, marker }));
});
test('draft privacy accepts denial and rejects redirects or successful anonymous assets', async () => {
    for (const status of [404])
        await requireAnonymousDenial(
            'https://example.test',
            async () => new Response(null, { status }),
        );
    for (const status of [200, 302, 307, 401, 403, 500])
        await assert.rejects(
            requireAnonymousDenial(
                'https://example.test',
                async () => new Response(null, { status }),
            ),
        );
    await assert.rejects(
        requireAnonymousDenial('https://example.test', async () => {
            throw Error('network');
        }),
    );
});

test('publication checks every staged asset ID and byte identity again across the final write', () => {
    const assets = ['windows.exe', 'macos.zip', 'linux.AppImage', 'web.zip'].map((name, index) => ({
        id: 100 + index,
        name,
        size: 300 + index,
        state: 'uploaded',
        digest: 'sha256:' + 'a'.repeat(64),
    }));
    const expected = assets.map((a) => a.name);
    const locked = frozenPublicationInventory({ id: 77, assets }, expected);
    const verify = (rows: typeof assets, id = 77) =>
        assert.deepEqual(frozenPublicationInventory({ id, assets: rows }, expected), locked);
    verify([...assets].reverse());
    assert.throws(() => verify(assets, 88));
    assert.throws(() => verify(assets.slice(1)));
    assert.throws(() => verify([...assets, assets[0]]));
    for (const mutation of [
        { id: 501 },
        { id: 103 },
        { size: 1 },
        { state: 'open' },
        { name: 'other' },
        { digest: 'sha256:' + 'b'.repeat(64) },
    ])
        assert.throws(() => verify([{ ...assets[0], ...mutation }, ...assets.slice(1)]));
});
