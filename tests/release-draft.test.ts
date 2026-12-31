import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    frozenPublicationInventory,
    requireNewRelease,
    requireOwnedDraft,
    requireAnonymousDenial,
} from '../scripts/lib/release-draft.mjs';
const context = {
    tag: 'v0.4.0',
    version: '0.4.0',
    commit: 'a'.repeat(40),
    tagCommit: 'a'.repeat(40),
    repository: { private: false },
};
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
