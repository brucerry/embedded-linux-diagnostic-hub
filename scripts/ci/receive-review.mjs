// Reviews are data on a separate ref, never scripts or signing material. No checkout
// of this mutable ref runs in the publication job. A subject substitution is fatal.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { verifyReleaseReview, reviewSubject } from '../lib/release-review.mjs';
import { readBoundedReceiptBytes } from '../lib/bounded-receipt-json.mjs';
import { authorizedPolicy } from '../lib/shipping-calibration.mjs';
import { canonicalInput } from '../lib/shipping-proof.mjs';
import { parseRecord } from '../lib/installer-proof.mjs';

const [role, name, input, output] = process.argv.slice(2);
assert.ok(['installer', 'memory'].includes(role));
assert.match(name, /^[a-z0-9-]{1,64}$/);
const repo = 'brucerry/embedded-linux-diagnostic-hub';
const {
    GITHUB_RUN_ID: run,
    GITHUB_RUN_ATTEMPT: attempt,
    GITHUB_REPOSITORY,
    GITHUB_ACTIONS,
    GH_TOKEN,
} = process.env;
assert.equal(GITHUB_ACTIONS, 'true');
assert.equal(GITHUB_REPOSITORY, repo);
assert.match(run, /^[1-9]\d{0,24}$/);
assert.equal(attempt, '1');
assert.ok(GH_TOKEN);
const branch = 'reviews/v060-' + run + '-' + attempt;
const file = 'reviews/' + role + '/' + name + '.json';
const url = new URL('https://api.github.com/repos/' + repo + '/contents/' + file);
url.searchParams.set('ref', branch);
const bytes = await readBoundedReceiptBytes(input, 4 * 1024 ** 2);
console.log(JSON.stringify({ branch, file, expected: reviewSubject(bytes) }));
const start = performance.now();
let failures = 0;
for (;;) {
    assert.ok(
        performance.now() - start < (role === 'memory' ? 180 : 120) * 60 * 1000,
        'Timed out awaiting independent review. Publication remains blocked.',
    );
    const response = await fetch(url, {
        signal: AbortSignal.timeout(30000),
        redirect: 'error',
        headers: {
            'User-Agent': 'diagnostic-hub-release-review',
            Accept: 'application/vnd.github.raw+json',
            Authorization: 'Bearer ' + GH_TOKEN,
            'X-GitHub-Api-Version': '2022-11-28',
        },
    });
    if (response.status === 200) {
        const chunks = [];
        let size = 0;
        for await (const chunk of response.body) {
            size += chunk.byteLength;
            assert.ok(size <= (role === 'memory' ? 65536 : 16384), 'Oversize review.');
            chunks.push(chunk);
        }
        const raw = Buffer.concat(chunks);
        if (role === 'memory' && name.startsWith('result-')) {
            const receipt = canonicalInput(bytes);
            assert.equal(name, 'result-' + receipt.scope.replace(/^desktop-/, ''));
            assert.equal(receipt.runId, run);
            assert.equal(receipt.runAttempt, attempt);
            assert.equal(receipt.sourceCommit, process.env.GITHUB_SHA);
            assert.equal(receipt.qualificationScope, 'full-product');
            verifyReleaseReview(role, canonicalInput(raw), bytes);
        } else if (role === 'memory') {
            const report = canonicalInput(bytes);
            assert.equal(report.selection.runId, run);
            assert.equal(report.selection.runAttempt, attempt);
            assert.equal(report.selection.sourceCommit, process.env.GITHUB_SHA);
            assert.equal(name, report.selection.kind + '-' + report.selection.mode);
            authorizedPolicy(report, raw);
        } else verifyReleaseReview(role, parseRecord(raw), bytes);
        await writeFile(output, raw, { flag: 'wx', mode: 0o600 });
        console.log('Verified independent review of exact retained bytes.');
        break;
    }
    await response.body?.cancel();
    if (response.status !== 404) {
        assert.ok(
            [500, 502, 503, 504].includes(response.status) && ++failures <= 4,
            'Could not retrieve independent review (HTTP ' + response.status + ').',
        );
    }
    await delay(role === 'memory' ? 120000 : 30000);
}
