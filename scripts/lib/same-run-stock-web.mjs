import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { githubMetadataNumericLexeme, parseGitHubMetadataJSON } from './github-metadata-json.mjs';
import { openWebArchiveBytes } from './inner-archive-inspection.mjs';

export const stockWebEngines = Object.freeze(['chromium', 'firefox', 'webkit']);
export const webArchiveLimit = 128 * 1024 ** 2;
export const stockRecordLimit = 1024 ** 2;
const sha = /^[a-f0-9]{64}$/;
const oid = /^[a-f0-9]{40}$/;
const id = /^[1-9][0-9]{0,31}$/;
export const stockWebRepository = 'brucerry/embedded-linux-diagnostic-hub';
export const stockWebUploadNames = Object.freeze({
    package: 'Diagnostic-Hub-web-portable',
    build: 'web-portability-evidence',
});
export const stockWebCaseTitle =
    'portable production website works at a nested URL on desktop and mobile';
const hash = (data) => createHash('sha256').update(data).digest('hex');
export const stockWebBytes = (name, data) => ({ name, bytes: data.length, sha256: hash(data) });
export const stockWebJSON = (value) => Buffer.from(JSON.stringify(value) + '\n');

function json(bytes, limit) {
    assert.ok(Buffer.isBuffer(bytes) && bytes.length > 0 && bytes.length <= limit);
    return JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes));
}
function exact(value, keys) {
    assert.ok(value && typeof value === 'object' && !Array.isArray(value));
    assert.deepEqual(Object.keys(value).sort(), [...keys].sort());
}
export function checkStockWebSource(value) {
    exact(value, ['repository', 'commit', 'tree', 'version', 'runId', 'runAttempt']);
    assert.equal(value.repository, stockWebRepository);
    assert.match(value.commit, oid);
    assert.match(value.tree, oid);
    assert.ok(typeof value.version === 'string' && value.version.length <= 160);
    assert.match(
        value.version,
        /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-[A-Za-z0-9.-]+)?$/,
    );
    assert.match(value.runId, id);
    assert.match(value.runAttempt, id);
    return value;
}

/** The actual portability step must have recorded all three successful stock cases on these bytes. */
export function readStockWebPortabilityCases(reportBytes, archive) {
    const report = json(reportBytes, stockRecordLimit);
    for (const [key, value] of Object.entries({ expected: 3, skipped: 0, unexpected: 0, flaky: 0 }))
        assert.equal(report.stats[key], value);
    assert.deepEqual(report.errors, []);
    assert.equal(report.suites.length, 1);
    const [suite] = report.suites;
    assert.equal(suite.file, 'website.spec.ts');
    assert.equal(suite.specs.length, 3);
    const cases = new Map();
    for (const spec of suite.specs) {
        assert.equal(spec.ok, true);
        assert.equal(spec.title, stockWebCaseTitle);
        assert.equal(spec.tests.length, 1);
        const [test] = spec.tests;
        assert.ok(stockWebEngines.includes(test.projectName) && !cases.has(test.projectName));
        assert.equal(test.status, 'expected');
        assert.equal(test.expectedStatus, 'passed');
        assert.equal(test.results.length, 1);
        const [result] = test.results;
        assert.equal(result.status, 'passed');
        assert.equal(result.retry, 0);
        const attachments = result.attachments.filter(
            (item) => item.name === 'portable-web-archive',
        );
        assert.equal(attachments.length, 1);
        const [attachment] = attachments;
        exact(attachment, ['name', 'contentType', 'body']);
        assert.equal(attachment.contentType, 'application/json');
        assert.equal(typeof attachment.body, 'string');
        assert.ok(attachment.body.length <= 4096);
        const raw = Buffer.from(attachment.body, 'base64');
        assert.equal(raw.toString('base64'), attachment.body);
        const observed = json(raw, 3072);
        exact(observed, ['archive', 'browser', 'version']);
        assert.deepEqual(observed.archive, archive);
        assert.equal(observed.browser, test.projectName);
        assert.match(observed.version, /^[A-Za-z0-9.]+$/);
        assert.ok(observed.version.length <= 64);
        cases.set(observed.browser, {
            browserVersion: observed.version,
            attachmentSHA256: hash(raw),
        });
    }
    return Object.fromEntries(stockWebEngines.map((name) => [name, cases.get(name)]));
}

/** Bind stock output and receipt bytes to the current source. This is a package census, not a build attestation. */
export function inspectStockWebBuild(source, archiveBytes, checksumBytes, reportBytes, payload) {
    checkStockWebSource(source);
    const name = `Diagnostic-Hub-Web-${source.version}.zip`;
    const archive = stockWebBytes(name, archiveBytes);
    assert.ok(checksumBytes.equals(Buffer.from(`${archive.sha256}  ${name}\n`)));
    openWebArchiveBytes(archiveBytes, { archive, payload }).releaseBytes();
    return {
        kind: 'stock-web-package-and-portability/v1',
        source,
        archive,
        checksum: stockWebBytes(name + '.sha256', checksumBytes),
        report: stockWebBytes('web-portability.json', reportBytes),
        payload,
        cases: readStockWebPortabilityCases(reportBytes, archive),
        releaseAcceptance: false,
    };
}

export function readSameRunStockWebBuild(
    source,
    archiveBytes,
    checksumBytes,
    reportBytes,
    buildBytes,
) {
    const value = json(buildBytes, stockRecordLimit);
    const expected = inspectStockWebBuild(
        source,
        archiveBytes,
        checksumBytes,
        reportBytes,
        value.payload,
    );
    assert.ok(
        buildBytes.equals(stockWebJSON(expected)),
        'Stock Web build record differs on readback.',
    );
    return expected;
}

function wireId(value) {
    const exactNumber = githubMetadataNumericLexeme(value);
    if (exactNumber !== null) {
        assert.match(exactNumber, id);
        return exactNumber;
    }
    assert.ok(Number.isSafeInteger(value) && value > 0);
    return String(value);
}

/** The caller requests the independently selected artifact ID from the GitHub service. */
export function inspectStockWebServiceUpload(
    raw,
    source,
    expected,
    workflowCommit = source.commit,
) {
    checkStockWebSource(source);
    assert.match(workflowCommit, oid);
    assert.ok(Object.values(stockWebUploadNames).includes(expected.name));
    assert.match(expected.id, id);
    assert.match(expected.sha256, sha);
    const artifact = parseGitHubMetadataJSON(raw);
    assert.equal(wireId(artifact.id), expected.id);
    assert.equal(artifact.name, expected.name);
    assert.equal(artifact.expired, false);
    assert.equal(artifact.digest, 'sha256:' + expected.sha256);
    assert.equal(wireId(artifact.workflow_run.id), source.runId);
    assert.equal(artifact.workflow_run.head_sha, workflowCommit);
    assert.equal(wireId(artifact.workflow_run.repository_id), '1405501450');
    assert.equal(wireId(artifact.workflow_run.head_repository_id), '1405501450');
    const bytes = Number(wireId(artifact.size_in_bytes));
    assert.ok(Number.isSafeInteger(bytes) && bytes <= 2 * webArchiveLimit);
    return { ...expected, bytes };
}
