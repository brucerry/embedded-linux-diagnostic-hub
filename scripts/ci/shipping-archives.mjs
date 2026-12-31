import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { unzipSync } from 'fflate';
import { repository } from './shipping-job.mjs';
import { stockControls } from '../lib/shipping-sensitivity.mjs';
import { reviewSubject } from '../lib/release-review.mjs';

const MiB = 1024 ** 2;
const observationFiles = {
    'assessment.json': MiB,
    'timeline.jsonl': 64 * MiB,
    'closure.json': MiB,
};
export function expectedMembers(type) {
    const limits = new Map();
    if (type === 'web') {
        const zip = 'Diagnostic-Hub-Web-0.6.0.zip';
        limits.set(zip, 64 * MiB);
        limits.set(zip + '.sha256', 4096);
        limits.set('web-build.json', 16 * MiB);
        limits.set('web-startup-selection.json', 16384);
        for (const name of ['chromium', 'firefox', 'webkit']) {
            limits.set(name + '-startup.json', MiB);
            limits.set(name + '-direct-browser.json', 128 * 1024);
            limits.set(name + '-namespace-retirement.json', 128 * 1024);
        }
    } else {
        assert.ok(['enforcement', 'calibration'].includes(type));
        limits.set('hosted.json', 16384);
        const roots =
            type === 'calibration'
                ? ['250ms', 'disabled']
                : ['250ms', ...stockControls.map((v) => 'controls/' + v)];
        for (const dir of roots)
            for (const [file, cap] of Object.entries(observationFiles))
                limits.set(dir + '/' + file, cap);
    }
    return limits;
}

// Actions' extracted workspace alone cannot prove the digest of the ZIP. Verify
// the original service bytes first and bind every read to its unique ZIP member.
export function archivedMembers(bytes, artifact, type) {
    assert.equal(bytes.length, artifact.bytes);
    assert.equal(
        'sha256:' + reviewSubject(bytes).sha256,
        artifact.digest,
        'Original Actions ZIP digest mismatch',
    );
    const limits = expectedMembers(type);
    const seen = new Set();
    let total = 0;
    const rows = unzipSync(bytes, {
        filter({ name, originalSize, compression }) {
            assert.ok(
                limits.has(name) && !seen.has(name),
                'Unexpected or duplicate archive member',
            );
            seen.add(name);
            total += originalSize;
            assert.ok(total <= 168 * MiB && originalSize > 0 && originalSize <= limits.get(name));
            assert.ok([0, 8].includes(compression));
            return true;
        },
    });
    assert.equal(seen.size, limits.size);
    const hashes = new Map();
    for (const [name, limit] of limits) {
        assert.ok(rows[name]?.length && rows[name].length <= limit);
        hashes.set(name, reviewSubject(Buffer.from(rows[name])));
    }
    return hashes;
}
async function original(artifact) {
    const url =
        'https://api.github.com/repos/' + repository + '/actions/artifacts/' + artifact.id + '/zip';
    const headers = {
        'User-Agent': 'diagnostic-hub-evidence-verification',
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        Authorization: 'Bearer ' + process.env.GH_TOKEN,
    };
    const redirect = await fetch(url, {
        headers,
        redirect: 'manual',
        signal: AbortSignal.timeout(45000),
    });
    await redirect.body?.cancel();
    assert.equal(redirect.status, 302);
    const target = new URL(redirect.headers.get('location'));
    // The signed delivery URL is ephemeral. Never include it in exceptions,
    // log it, write it to disk, or forward the repository credential to storage.
    assert.ok(
        target.protocol === 'https:' &&
            !target.port &&
            !target.username &&
            !target.password &&
            [
                '.blob.core.windows.net',
                '.actions.githubusercontent.com',
                '.githubusercontent.com',
                '.github.com',
            ].some((v) => target.hostname.endsWith(v)),
    );
    const source = await fetch(target, { redirect: 'error', signal: AbortSignal.timeout(120000) });
    assert.equal(source.status, 200);
    const parts = [];
    let used = 0;
    for await (const chunk of source.body) {
        used += chunk.length;
        assert.ok(used <= artifact.bytes);
        parts.push(chunk);
    }
    return Buffer.concat(parts);
}
export async function heldArchive(raw, artifact, type) {
    assert.match(artifact.id, /^[1-9]\d+$/);
    assert.match(artifact.name, /^[a-z0-9-]+$/);
    assert.ok(artifact.bytes > 0 && artifact.bytes <= 128 * MiB);
    assert.ok(process.env.GH_TOKEN);
    let data;
    for (let i = 0; i < 4; i++) {
        try {
            data = await original(artifact);
            break;
        } catch {
            if (i === 3) throw Error('Cannot retrieve original Actions archive ' + artifact.id);
            await delay(3000 * 2 ** i);
        }
    }
    const hashes = archivedMembers(data, artifact, type);
    return async (name, limit) => {
        assert.ok(hashes.has(name));
        const bytes = await raw(artifact.name + '/' + name, limit);
        assert.deepEqual(
            reviewSubject(bytes),
            hashes.get(name),
            'Extracted member differs from original service archive',
        );
        return bytes;
    };
}
