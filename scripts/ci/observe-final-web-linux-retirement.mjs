/** One browser engine on the exact final-scope ZIP, from an admitted PID namespace.
 * Caller supplies independently sourced numeric observer metadata via existing selection.
 * This runner checks its coherence, not service authentication or release eligibility.
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import * as fs from 'node:fs/promises';
import { chromium, firefox, webkit } from 'playwright';
import { createWebGatewayPairTrace } from '../lib/web-gateway-pair-phase.mjs';
import { createOwnedWebPairTlsProfile } from '../lib/web-pair-tls-profile.mjs';
import { createOwnedWebFiles } from '../lib/owned-web-files.mjs';
import {
    readFinalWebStartupInput,
    produceFinalWebStartupCase,
    verifyFinalWebStartupCase,
} from '../lib/final-web-startup-producer.mjs';
import {
    observeLinuxWebRetirement,
    webRetirementFailureTag,
    webCensusFailureTag,
} from '../lib/linux-web-namespace-retirement.mjs';

const [engine, selection, role] = process.argv.slice(2);
const provisional = role === '--pid1-reaper-child';
let activePairTrace;
const reportPairFailure = () => {
    const line = activePairTrace?.failureLine();
    if (line) console.error(line);
};
let phase = 'cli-admission',
    failedCensus;
async function run() {
    const engines = { chromium, firefox, webkit };
    assert.ok(Object.hasOwn(engines, engine));
    assert.equal(process.argv.length, provisional ? 5 : 4);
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
    const paired = process.env.HUB_WEB_GATEWAY_PAIR === '1';
    if (paired) {
        assert.equal(
            process.env.GITHUB_REF,
            'refs/heads/ci/v060-web-gateway-composed-close-20261222',
        );
        assert.equal(
            process.env.GITHUB_WORKFLOW_REF,
            process.env.GITHUB_REPOSITORY +
                '/.github/workflows/v060-web-canonical-gateway-ssh.yml@' +
                process.env.GITHUB_REF,
        );
        assert.ok(provisional && engine === 'chromium');
    }
    if (paired) activePairTrace = createWebGatewayPairTrace((event) => console.error(event));
    const tlsProfile = paired
        ? await createOwnedWebPairTlsProfile(
              process.env.RUNNER_TEMP,
              process.env.HUB_PRIVATE_CERTUTIL,
          )
        : null;
    let pair;
    const { startup, retirement } = await observeLinuxWebRetirement({
        engine,
        type: engines[engine],
        provisionalReaperChild: provisional,
        scopedChromiumHome: tlsProfile
            ? { environment: tlsProfile.environment, tmp: tlsProfile.tmp }
            : null,
        onCensusFailure: (value) => {
            failedCensus = value;
        },
        onPhase: (value) => {
            phase = value;
        },
        observe: async (page, browserVersion) => {
            const result = await produceFinalWebStartupCase(
                input,
                page,
                undefined,
                engine,
                paired
                    ? async (stockPage) => {
                          const { runCanonicalWebGatewayPair } =
                              await import('../../tests/fixtures/web-canonical-gateway-pair.mts');
                          activePairTrace.mark('archive-ready');
                          try {
                              pair = await runCanonicalWebGatewayPair(
                                  input,
                                  stockPage,
                                  activePairTrace,
                                  tlsProfile,
                              );
                              activePairTrace.mark('outer-web-ordinary-close');
                          } catch (error) {
                              reportPairFailure();
                              throw error;
                          }
                      }
                    : null,
            );
            const checked = verifyFinalWebStartupCase(result.bytes, input, browserVersion, engine);
            assert.equal(checked.releaseAcceptance, false);
            return result.bytes;
        },
    });
    if (tlsProfile) {
        activePairTrace.mark('profile-retirement');
        await tlsProfile.release(); // Only after the observer's ordinary direct browser close.
    }
    phase = 'retain-startup';
    await files.filesystem.writeFile(path.join(out, engine + '-startup.json'), startup, {
        flag: 'wx',
    });
    phase = 'retain-retirement';
    await files.filesystem.writeFile(
        path.join(out, engine + (provisional ? '-direct-browser.json' : '-retirement.json')),
        Buffer.from(JSON.stringify(retirement) + '\n'),
        { flag: 'wx' },
    );
    if (paired) {
        assert.ok(pair);
        await files.filesystem.writeFile(
            path.join(out, 'chromium-web-gateway-pair.json'),
            Buffer.from(
                JSON.stringify({ ...pair, startupSHA256: retirement.startupSHA256 }) + '\n',
            ),
            { flag: 'wx' },
        );
    }
    phase = 'output-custody';
    files.owner.assertSettled();
    console.log(
        provisional
            ? 'Exact archive direct browser closed; awaiting independent PID1 retirement.'
            : 'Exact archive startup and Linux namespace retirement observed; no release qualification.',
    );
}

try {
    await run();
} catch {
    process.exitCode = 1;
    reportPairFailure();
    console.error(webRetirementFailureTag(engine, phase), webCensusFailureTag(failedCensus));
    console.error(
        'Web archive namespace observation stopped without a retirement claim; no retry or forced exit.',
    );
}
