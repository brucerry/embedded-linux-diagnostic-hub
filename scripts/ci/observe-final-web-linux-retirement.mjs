/** One browser engine on the exact final-scope ZIP, from an admitted PID namespace.
 * Caller supplies independently sourced numeric observer metadata via existing selection.
 * This runner checks its coherence, not service authentication or release eligibility.
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import * as fs from 'node:fs/promises';
import { chromium, firefox, webkit } from 'playwright';
import { createOwnedWebFiles } from '../lib/owned-web-files.mjs';
import {
    readFinalWebStartupInput,
    produceFinalWebStartupCase,
    verifyFinalWebStartupCase,
} from '../lib/final-web-startup-producer.mjs';
import {
    observeLinuxWebRetirement,
    webRetirementFailureTag,
} from '../lib/linux-web-namespace-retirement.mjs';

const [engine, selection] = process.argv.slice(2);
let phase = 'cli-admission';
async function run() {
    const engines = { chromium, firefox, webkit };
    assert.ok(Object.hasOwn(engines, engine));
    assert.equal(process.argv.length, 4);
    assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
    assert.equal(process.env.GITHUB_REPOSITORY, 'brucerry/embedded-linux-diagnostic-hub');
    assert.equal(process.env.GITHUB_RUN_ATTEMPT, '1');
    const root = await fs.realpath(process.cwd());
    assert.equal(root, process.cwd());
    assert.equal(root, process.env.GITHUB_WORKSPACE);
    const files = createOwnedWebFiles(fs);
    phase = 'selected-archive';
    const { input } = await readFinalWebStartupInput(root, selection, files.filesystem);
    files.owner.assertSettled();
    phase = 'coherent-job-selection';
    assert.equal(input.context.sourceCommit, process.env.GITHUB_SHA);
    assert.equal(input.context.jobKey, process.env.GITHUB_JOB);
    assert.equal(input.context.runId, process.env.GITHUB_RUN_ID);
    assert.equal(input.context.runAttempt, process.env.GITHUB_RUN_ATTEMPT);
    assert.equal(input.observer.runId, input.context.runId);
    assert.equal(input.observer.runAttempt, input.context.runAttempt);
    assert.equal(input.observer.toolingCommit, process.env.GITHUB_SHA);
    phase = 'output-directory';
    const out = path.join(root, path.dirname(selection));
    assert.equal(await fs.realpath(out), out);
    const { startup, retirement } = await observeLinuxWebRetirement({
        engine,
        type: engines[engine],
        onPhase: (value) => {
            phase = value;
        },
        observe: async (page, browserVersion) => {
            const result = await produceFinalWebStartupCase(input, page, undefined, engine);
            const checked = verifyFinalWebStartupCase(result.bytes, input, browserVersion, engine);
            assert.equal(checked.releaseAcceptance, false);
            return result.bytes;
        },
    });
    phase = 'retain-startup';
    await files.filesystem.writeFile(path.join(out, engine + '-startup.json'), startup, {
        flag: 'wx',
    });
    phase = 'retain-retirement';
    await files.filesystem.writeFile(
        path.join(out, engine + '-retirement.json'),
        Buffer.from(JSON.stringify(retirement) + '\n'),
        { flag: 'wx' },
    );
    phase = 'output-custody';
    files.owner.assertSettled();
    console.log(
        'Exact archive startup and Linux namespace retirement observed; no release qualification.',
    );
}

try {
    await run();
} catch {
    process.exitCode = 1;
    console.error(webRetirementFailureTag(engine, phase));
    console.error(
        'Web archive namespace observation stopped without a retirement claim; no retry or forced exit.',
    );
}
