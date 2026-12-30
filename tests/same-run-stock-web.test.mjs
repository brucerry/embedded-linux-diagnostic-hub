import assert from 'node:assert/strict';
import test from 'node:test';
import {
    inspectStockWebServiceUpload,
    readStockWebPortabilityCases,
    stockWebCaseTitle,
    stockWebEngines,
    stockWebJSON,
    stockWebRepository,
    stockWebUploadNames,
} from '../scripts/lib/same-run-stock-web.mjs';

const selected = { name: 'Diagnostic-Hub-Web-0.6.0.zip', bytes: 20, sha256: 'a'.repeat(64) };
const source = {
    repository: stockWebRepository,
    commit: 'a'.repeat(40),
    tree: 'b'.repeat(40),
    version: '0.6.0',
    runId: '53400000001',
    runAttempt: '1',
};
function report() {
    return {
        stats: { expected: 3, skipped: 0, unexpected: 0, flaky: 0 },
        errors: [],
        suites: [
            {
                file: 'website.spec.ts',
                specs: stockWebEngines.map((browser) => ({
                    ok: true,
                    title: stockWebCaseTitle,
                    tests: [
                        {
                            projectName: browser,
                            status: 'expected',
                            expectedStatus: 'passed',
                            results: [
                                {
                                    status: 'passed',
                                    retry: 0,
                                    attachments: [
                                        {
                                            name: 'portable-web-archive',
                                            contentType: 'application/json',
                                            body: Buffer.from(
                                                JSON.stringify({
                                                    archive: selected,
                                                    browser,
                                                    version: '26.6',
                                                }),
                                            ).toString('base64'),
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                })),
            },
        ],
    };
}

test('stock cases independently name their engine, version and exact packaged archive', () => {
    const result = readStockWebPortabilityCases(stockWebJSON(report()), selected);
    assert.deepEqual(Object.keys(result), stockWebEngines);
    assert.equal(result.webkit.browserVersion, '26.6');
    assert.notEqual(result.webkit.attachmentSHA256, result.chromium.attachmentSHA256);
    assert.throws(() =>
        readStockWebPortabilityCases(stockWebJSON(report()), { ...selected, bytes: 21 }),
    );
});

test('skipped, retried, duplicate, and differently scoped cases refuse stock portability selection', () => {
    for (const mutate of [
        (v) => {
            v.stats.skipped = 1;
        },
        (v) => {
            v.suites[0].specs[0].tests[0].results[0].retry = 1;
        },
        (v) => {
            v.suites[0].specs[0].tests[0].projectName = 'firefox';
        },
        (v) => {
            v.suites[0].specs[0].title = 'arbitrary other workload';
        },
    ]) {
        const value = report();
        mutate(value);
        assert.throws(() => readStockWebPortabilityCases(stockWebJSON(value), selected));
    }
});

test('the existing upload digest must correlate with the independently selected artifact, repository, current run and exact commit', () => {
    const asset = { id: '18174000001', name: stockWebUploadNames.package, sha256: 'e'.repeat(64) };
    const provider = {
        id: Number(asset.id),
        name: asset.name,
        expired: false,
        digest: 'sha256:' + asset.sha256,
        size_in_bytes: 120,
        workflow_run: {
            id: Number(source.runId),
            head_sha: source.commit,
            head_repository_id: 1405501450,
            repository_id: 1405501450,
        },
    };
    assert.deepEqual(inspectStockWebServiceUpload(stockWebJSON(provider), source, asset), {
        ...asset,
        bytes: 120,
    });
    const workflowCommit = 'c'.repeat(40);
    const separateWorkflow = {
        ...provider,
        workflow_run: { ...provider.workflow_run, head_sha: workflowCommit },
    };
    assert.deepEqual(
        inspectStockWebServiceUpload(stockWebJSON(separateWorkflow), source, asset, workflowCommit),
        { ...asset, bytes: 120 },
    );
    assert.throws(() =>
        inspectStockWebServiceUpload(stockWebJSON(separateWorkflow), source, asset),
    );
    for (const mutate of [
        (v) => {
            v.id++;
        },
        (v) => {
            v.digest = 'sha256:' + 'f'.repeat(64);
        },
        (v) => {
            v.workflow_run.id++;
        },
        (v) => {
            v.workflow_run.head_sha = 'f'.repeat(40);
        },
        (v) => {
            v.workflow_run.head_repository_id++;
        },
        (v) => {
            v.expired = true;
        },
        (v) => {
            v.size_in_bytes = 2 ** 30;
        },
    ]) {
        const value = structuredClone(provider);
        mutate(value);
        assert.throws(() => inspectStockWebServiceUpload(stockWebJSON(value), source, asset));
    }
});
