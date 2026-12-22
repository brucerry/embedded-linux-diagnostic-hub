import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { githubMetadataNumericLexeme, parseGitHubMetadataJSON } from './github-metadata-json.mjs';
import {
    inspectFinalWebStartupInput,
    verifyFinalWebStartupCase,
} from './final-web-startup-producer.mjs';
import { consumeFinalWebStartupEvidence } from './final-web-startup-evidence.mjs';

export const WEB_JOB_REPOSITORY = 'brucerry/embedded-linux-diagnostic-hub';
export const webEngines = Object.freeze(['chromium', 'firefox', 'webkit']);
const oid = /^[a-f0-9]{40}$/;
const serviceId = /^[1-9][0-9]{0,31}$/;
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const reference = (path, bytes) => ({ path, bytes: bytes.length, sha256: hash(bytes) });
const decode = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

function wireInteger(value) {
    const id = githubMetadataNumericLexeme(value);
    if (id !== null) {
        assert.match(id, serviceId);
        return id;
    }
    assert.ok(Number.isSafeInteger(value) && value > 0, 'GitHub job ID must be numeric.');
    return String(value);
}
function canonicalJSON(bytes) {
    assert.ok(Buffer.isBuffer(bytes) && bytes.length > 0 && bytes.length <= 16 * 1024 ** 2);
    const text = decode.decode(bytes),
        value = JSON.parse(text);
    assert.equal(text, JSON.stringify(value) + '\n');
    return value;
}

/** Bounded exact projection of the independently selected public GitHub job response.
 * The live reader owns HTTPS provenance. A retained JSON object alone is not authentication.
 */
export function inspectCurrentWebJob(bytes, expected, onPhase = () => {}) {
    return inspectWebJob(bytes, expected, { status: 'in_progress', conclusion: null }, onPhase);
}
function inspectWebJob(bytes, expected, terminal, onPhase = () => {}) {
    onPhase('service-expected-job');
    assert.equal(expected.repository, WEB_JOB_REPOSITORY);
    assert.match(expected.runId, serviceId);
    assert.equal(expected.runAttempt, '1');
    assert.match(expected.jobId, serviceId);
    assert.match(expected.sourceCommit, oid);
    assert.match(expected.jobKey, /^[A-Za-z_][A-Za-z0-9_-]{0,99}$/);
    onPhase('service-json-schema');
    const job = parseGitHubMetadataJSON(bytes);
    assert.ok(job && typeof job === 'object' && !Array.isArray(job));
    onPhase('service-job-binding');
    const route = expected.repository + '/actions/runs/' + expected.runId;
    assert.equal(job.run_url, 'https://api.github.com/repos/' + route);
    assert.equal(job.html_url, 'https://github.com/' + route + '/job/' + expected.jobId);
    assert.equal(wireInteger(job.id), expected.jobId);
    assert.equal(wireInteger(job.run_id), expected.runId);
    assert.equal(wireInteger(job.run_attempt), expected.runAttempt);
    assert.equal(job.head_sha, expected.sourceCommit);
    assert.equal(job.name, expected.jobKey);
    onPhase('service-running-state');
    assert.equal(job.status, terminal.status);
    assert.equal(job.conclusion, terminal.conclusion);
    return {
        repository: expected.repository,
        runId: expected.runId,
        runAttempt: expected.runAttempt,
        jobId: expected.jobId,
        jobKey: expected.jobKey,
        sourceCommit: expected.sourceCommit,
    };
}

/** Assemble only after exact canonical archive bytes and all real observation records correlate.
 * The manifest returned here is intentionally ineligible for the publication accepter.
 */
export async function assembleSameRunWebStage(
    input,
    browserEvidence,
    serviceBytes,
    wanted,
    onPhase = () => {},
) {
    onPhase('recheck-archive');
    const { record, context, observer } = inspectFinalWebStartupInput(input);
    assert.equal(context.scope, 'web');
    for (const key of ['sourceCommit', 'sourceTree', 'runId', 'runAttempt', 'jobKey'])
        assert.equal(context[key], wanted[key]);
    assert.equal(observer.toolingCommit, context.sourceCommit);
    assert.equal(observer.runId, context.runId);
    assert.equal(observer.runAttempt, context.runAttempt);
    assert.equal(observer.jobId, wanted.jobId);
    const job = inspectCurrentWebJob(serviceBytes, wanted, onPhase);
    const files = new Map([
        ['release/' + record.archive.name, input.archiveBytes],
        ['release/' + record.checksum.name, input.checksumBytes],
        ['web/web-build.json', input.buildRecordBytes],
        ['service/public-job-observation.json', serviceBytes],
    ]);
    const cases = [
        {
            id: 'web-archive-source-integrity',
            evidence: [reference('web/web-build.json', input.buildRecordBytes)],
        },
    ];
    const browserVersions = {};
    for (const engine of webEngines) {
        const item = { id: 'web-' + engine, evidence: [] };
        for (const role of ['startup', 'direct-browser', 'namespace-retirement']) {
            const name = engine + '-' + role + '.json';
            const bytes = browserEvidence.get(name);
            const maximum = role === 'startup' ? 1024 ** 2 : 128 * 1024;
            assert.ok(Buffer.isBuffer(bytes) && bytes.length > 0 && bytes.length <= maximum);
            onPhase('decode-' + engine + '-' + role);
            const checked = canonicalJSON(bytes);
            if (role === 'startup') {
                assert.equal(checked.kind, 'final-web-startup-case');
                browserVersions[engine] = checked.observation.observer.browserVersionReported;
            }
            const path = 'web/' + name;
            files.set(path, bytes);
            item.evidence.push(reference(path, bytes));
        }
        cases.push(item);
    }
    assert.equal(browserEvidence.size, webEngines.length * 3);
    const expected = {
        ...context,
        artifacts: [record.archive, record.checksum],
        webObserverJob: job,
    };
    onPhase('semantic-envelope');
    const semantic = await consumeFinalWebStartupEvidence(
        { scope: 'web', cases, browserVersions },
        expected,
        async (name, maximum) => {
            // Decoder paths come only from the locally constructed fixed evidence set.
            onPhase(
                name === 'web/web-build.json' ? 'semantic-build' : 'semantic-' + name.slice(4, -5),
            );
            const bytes = files.get(name);
            assert.ok(bytes && bytes.length <= maximum);
            return canonicalJSON(bytes);
        },
        (engine, wrapper) => {
            onPhase('semantic-' + engine + '-startup-envelope');
            const checked = verifyFinalWebStartupCase(
                files.get('web/' + engine + '-startup.json'),
                input,
                browserVersions[engine],
                engine,
            );
            assert.equal(checked.releaseAcceptance, false);
            assert.equal(wrapper.kind, 'final-web-startup-case');
            return wrapper.observation;
        },
    );
    onPhase('semantic-join');
    assert.equal(semantic.releaseAcceptance, false);
    assert.equal(semantic.jobAttribution, 'matched-independent-job-selection');
    const manifest = {
        schemaVersion: 1,
        kind: 'same-run-web-native-evidence-collection',
        status: 'exact-archive-startup-and-pid1-retirement-unqualified',
        context,
        observedJob: job,
        browserVersions,
        stagedAssets: [record.archive, record.checksum],
        retained: [...files].map(([name, bytes]) => reference(name, bytes)),
        missing: [
            'authoritative-final-product-runtime-and-loader',
            'reviewed-normal-and-forced-gc-policy-and-full-product-soak',
            'publication-authorization',
        ],
        releaseAcceptance: false,
    };
    return { files, manifest };
}

/** Non-publishing post-run verifier. The caller must supply both independently selected
 * checkout/job/assets and the independently fetched terminal GitHub service response.
 * read() must be a stable descriptor read limited to a trusted stage directory.
 * The submitted manifest, submitted service snapshot and ZIP are never selection authorities.
 */
export async function verifyStagedWebNativeEvidence(wanted, terminalServiceBytes, read) {
    const selection = structuredClone(wanted);
    const job = inspectWebJob(terminalServiceBytes, selection, {
        status: 'completed',
        conclusion: 'success',
    });
    assert.match(selection.sourceTree, oid);
    assert.match(
        selection.version,
        /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-[A-Za-z0-9.-]+)?$/,
    );
    assert.ok(selection.version.length <= 160);
    const readBounded = async (name, maximum) => {
        const bytes = await read(name, maximum);
        assert.ok(Buffer.isBuffer(bytes) && bytes.length > 0 && bytes.length <= maximum);
        return Buffer.from(bytes);
    };
    const archive = 'Diagnostic-Hub-Web-' + selection.version + '.zip';
    const limit = 128 * 1024 ** 2;
    const assetNames = [
        [archive, limit],
        [archive + '.sha256', 1024],
    ];
    const assets = [];
    assert.ok(Array.isArray(selection.artifacts) && selection.artifacts.length === 2);
    for (const [name, maximum] of assetNames) {
        const expected = selection.artifacts.find((asset) => asset.name === name);
        assert.ok(expected && Number.isSafeInteger(expected.bytes));
        assert.ok(expected.bytes > 0 && expected.bytes <= maximum);
        assert.match(expected.sha256, /^[a-f0-9]{64}$/);
        const bytes = await readBounded('release/' + name, expected.bytes);
        assert.equal(bytes.length, expected.bytes);
        assert.equal(hash(bytes), expected.sha256);
        assets.push(bytes);
    }
    const context = {
        scope: 'web',
        version: selection.version,
        sourceCommit: selection.sourceCommit,
        sourceTree: selection.sourceTree,
        runId: job.runId,
        runAttempt: job.runAttempt,
        jobKey: job.jobKey,
    };
    const input = {
        context,
        observer: {
            runId: job.runId,
            runAttempt: job.runAttempt,
            jobId: job.jobId,
            toolingCommit: job.sourceCommit,
        },
        archiveBytes: assets[0],
        checksumBytes: assets[1],
        buildRecordBytes: await readBounded('web/web-build.json', 16 * 1024 ** 2),
    };
    const browser = new Map();
    for (const engine of webEngines)
        for (const role of ['startup', 'direct-browser', 'namespace-retirement']) {
            const name = engine + '-' + role + '.json';
            browser.set(
                name,
                await readBounded('web/' + name, role === 'startup' ? 1024 ** 2 : 128 * 1024),
            );
        }
    const runningService = await readBounded('service/public-job-observation.json', 1024 ** 2);
    const submitted = await readBounded('same-run-web-native-evidence.json', 128 * 1024);
    const { manifest } = await assembleSameRunWebStage(input, browser, runningService, selection);
    assert.ok(
        submitted.equals(Buffer.from(JSON.stringify(manifest) + '\n')),
        'Submitted Web stage manifest must exactly match independently recomputed records.',
    );
    return {
        kind: 'independently-verified-web-native-staging-only',
        context,
        job,
        memoryRequired: [
            'authoritative-final-product-runtime-and-loader-for-exact-published-bytes',
            'genuine-multi-engine-product-workloads-and-owned-resource-retirement',
            'independently-reviewed-normal-and-forced-gc-policy-with-calibration',
            'raw-normal-and-forced-product-soak-replay-for-all-required-metrics',
        ],
        releaseAcceptance: false,
    };
}
