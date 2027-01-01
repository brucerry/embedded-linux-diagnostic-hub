import assert from 'node:assert/strict';

export function requireNewRelease({ tag, version, commit, tagCommit, repository }) {
    assert.equal(repository.private, false, 'Mac release staging requires a public repository.');
    assert.equal(tag, 'v' + version);
    assert.match(tag, /^v\d+\.\d+\.\d+(?:-[\w.-]+)?$/);
    assert.ok(!['v0.2.0', 'v0.3.0', 'v0.3.1'].includes(tag), 'Preserve prior releases.');
    assert.match(commit, /^[a-f0-9]{40}$/);
    assert.equal(tagCommit, commit, 'Tag must point to the qualified source.');
    return 'Diagnostic Hub guarded draft; source=' + commit + '; tag=' + tag;
}
export function requireOwnedDraft(release, { tag, commit, marker }) {
    assert.equal(release.tag_name, tag);
    assert.equal(release.draft, true, 'Never modify a published release.');
    assert.equal(release.target_commitish, commit);
    assert.ok(
        tag === 'v0.6.0' ? release.body === marker : release.body.includes(marker),
        'Draft does not belong to this source and release run.',
    );
    assert.ok(Number.isSafeInteger(release.id));
    return release;
}

export function selectOwnedDraft(releases, context) {
    assert.ok(Array.isArray(releases), 'Invalid authenticated releases listing.');
    const matches = releases.filter((release) => release.tag_name === context.tag);
    assert.equal(matches.length, 1, 'Expected exactly one existing release for this tag.');
    return requireOwnedDraft(matches[0], context);
}

// A draft requested for the first tag attempt must never be borrowed from a
// different run, even if that run used the very same Git commit.
export function firstAttemptMarker(marker, env) {
    assert.equal(env.GITHUB_ACTIONS, 'true');
    assert.equal(env.GITHUB_REPOSITORY, 'brucerry/embedded-linux-diagnostic-hub');
    assert.equal(env.GITHUB_EVENT_NAME, 'push');
    assert.equal(env.GITHUB_REF, 'refs/tags/v0.6.0');
    assert.equal(env.GITHUB_RUN_ATTEMPT, '1');
    assert.match(env.GITHUB_RUN_ID, /^[1-9]\d{0,24}$/);
    return marker + '; run=' + env.GITHUB_RUN_ID + '; attempt=1';
}

// Never treat a throttle, transport problem, or arbitrary response as a request
// for a maintainer. Do not print potentially sensitive GitHub error bodies.
export async function draftPermissionDenied(response) {
    if (
        response.status !== 403 ||
        response.headers.has('retry-after') ||
        response.headers.get('x-ratelimit-remaining') === '0' ||
        !response.body
    )
        return false;
    const reader = response.body.getReader();
    try {
        const chunks = [];
        let bytes = 0;
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            bytes += value.byteLength;
            if (bytes > 4096) return false;
            chunks.push(value);
        }
        const message = JSON.parse(
            new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)),
        ).message;
        return message === 'Resource not accessible by integration';
    } catch {
        return false;
    } finally {
        await reader.cancel();
    }
}

export function requireConfirmedDraft(release, context, id) {
    requireOwnedDraft(release, context);
    if (context.tag === 'v0.6.0') {
        assert.match(id, /^[1-9]\d*$/);
        assert.equal(String(release.id), id, 'Confirmed draft ID changed.');
    }
    return release;
}

export function requireNewDraftId(created, expected, previous, repository) {
    assert.ok(Array.isArray(previous));
    assert.ok(previous.every((id) => Number.isSafeInteger(id) && id > 0));
    assert.ok(!previous.includes(created.id), 'A previously existing release cannot be reused.');
    if (expected !== 'awaiting') {
        assert.equal(String(created.id), expected);
        return;
    }
    assert.equal(repository.id, 1405501450);
    assert.equal(repository.owner.type, 'User');
    assert.equal(repository.owner.login, 'brucerry');
    assert.equal(repository.owner.id, 88369201);
    assert.equal(created.author.type, 'User');
    assert.equal(
        created.author.id,
        repository.owner.id,
        'Only the repository owner can supply the draft.',
    );
}

export function requireEmptyDraft(release, context) {
    requireOwnedDraft(release, context);
    assert.ok(release.id > 0);
    assert.equal(release.name, context.tag);
    assert.equal(release.published_at, null);
    assert.equal(release.prerelease, false);
    assert.deepEqual(release.assets, []);
    return release;
}

// Only an empty draft can be supplied by a release maintainer. The job token
// itself must be able to read it by ID and verify its privacy before any build
// can use it. An ambiguous listing or an unexpected draft fails immediately.
export async function confirmNewDraft(context, list, read, wait) {
    for (let attempt = 0; attempt <= 60; attempt++) {
        if (attempt) await wait(15000);
        const releases = await list();
        if (!releases.some((r) => r.tag_name === context.tag)) continue;
        const selected = requireEmptyDraft(selectOwnedDraft(releases, context), context);
        const current = requireEmptyDraft(await read(selected.id), context);
        assert.equal(current.id, selected.id);
        return current;
    }
    throw Error('The requested private draft did not become available.');
}
export async function listAllReleases(readPage) {
    const releases = [];
    for (let page = 1; page <= 100; page++) {
        const batch = await readPage(page);
        assert.ok(Array.isArray(batch), 'Invalid releases page.');
        releases.push(...batch);
        if (batch.length < 100) return releases;
    }
    throw Error('Release listing exceeded the bounded pagination limit.');
}

export async function requireAnonymousDenial(url, request = fetch, options = {}) {
    const expectedStatus = options.expectedStatus ?? 404;
    const resource = new URL(url);
    const metadata =
        resource.hostname === 'api.github.com' &&
        !/\/releases\/assets\/\d+$/.test(resource.pathname);
    const now = options.now ?? Date.now;
    const wait = options.wait ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    const log = options.log ?? console.log;
    const deadline = now() + (options.maxWaitMs ?? 15 * 60 * 1000);
    const attempts = options.maxAttempts ?? 3;
    for (let attempt = 1; attempt <= attempts; attempt++) {
        const response = await request(url, {
            method: 'GET',
            redirect: 'manual',
            signal: AbortSignal.timeout(30000),
            headers: metadata
                ? { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' }
                : { Accept: 'application/octet-stream', Range: 'bytes=0-0' },
        });
        if (response.status === expectedStatus) {
            await response.body?.cancel();
            log(
                'Anonymous ' + expectedStatus + ' verified: ' + resource.origin + resource.pathname,
            );
            return;
        }
        // Read only a bounded JSON message. Never log credentials, signed URLs or arbitrary bodies.
        let message = '';
        if (metadata && response.body) {
            const reader = response.body.getReader();
            const { value } = await reader.read();
            await reader.cancel();
            try {
                message = String(
                    JSON.parse(new TextDecoder().decode(value?.slice(0, 4096))).message ?? '',
                )
                    .replace(/https?:\/\/\S+|\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '[redacted]')
                    .slice(0, 256);
            } catch {
                /* An unrecognized body cannot justify a retry. */
            }
        } else await response.body?.cancel();
        const rate = Object.fromEntries(
            [
                'x-ratelimit-limit',
                'x-ratelimit-remaining',
                'x-ratelimit-reset',
                'x-ratelimit-used',
                'x-ratelimit-resource',
                'retry-after',
            ]
                .map((name) => [name, response.headers.get(name)])
                .filter(([, value]) => value !== null),
        );
        const detail = JSON.stringify({
            status: response.status,
            resource: resource.origin + resource.pathname,
            message,
            rate,
        });
        const reset = Number(rate['x-ratelimit-reset']) * 1000;
        const retryAfter = Number(rate['retry-after']) * 1000;
        const rateMessage = /rate limit exceeded|secondary rate limit/i.test(message);
        const primary =
            rate['x-ratelimit-remaining'] === '0' && Number.isFinite(reset) && reset > now();
        const secondary =
            /secondary rate limit/i.test(message) && Number.isFinite(retryAfter) && retryAfter > 0;
        const until = primary ? reset + 1000 : secondary ? now() + retryAfter + 1000 : 0;
        if (
            metadata &&
            [403, 429].includes(response.status) &&
            rateMessage &&
            until > now() &&
            until <= deadline &&
            attempt < attempts
        ) {
            log(
                'Confirmed anonymous API throttling; wait until ' +
                    new Date(until).toISOString() +
                    ': ' +
                    detail,
            );
            while (now() < until) await wait(Math.min(30000, until - now()));
            continue;
        }
        throw Error(
            'Expected anonymous draft denial; transport/rate-limit errors are not privacy evidence. ' +
                detail,
        );
    }
    throw Error('Anonymous privacy retry limit exceeded.');
}

/** Compare service identities as well as content. A same-name, same-byte replacement
 * after validation still has a different asset ID and must stop the final write. */
export function frozenPublicationInventory(release, expected) {
    assert.ok(Number.isSafeInteger(release.id) && release.id > 0);
    assert.deepEqual(release.assets.map((a) => a.name).sort(), [...expected].sort());
    assert.equal(new Set(release.assets.map((a) => a.id)).size, expected.length);
    const assets = release.assets
        .map(({ id, name, size, digest, state }) => {
            assert.ok(Number.isSafeInteger(id) && id > 0);
            assert.equal(state, 'uploaded');
            assert.ok(Number.isSafeInteger(size) && size > 0);
            assert.match(digest, /^sha256:[a-f0-9]{64}$/);
            return { id, name, size, digest };
        })
        .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    return { releaseId: release.id, assets };
}
