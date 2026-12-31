import assert from 'node:assert/strict';

function attachment(result, name) {
    const rows = result.attachments.filter((item) => item.name === name);
    assert.equal(rows.length, 1);
    const [{ contentType, body }] = rows;
    assert.equal(contentType, 'application/json');
    const bytes = Buffer.from(body, 'base64');
    assert.equal(bytes.toString('base64'), body);
    return JSON.parse(new TextDecoder('utf8', { fatal: true }).decode(bytes));
}

// Playwright clears its output directory on the next run. Verify the two
// independently retained reports against the exact ZIP that will be uploaded.
export function webFunctionalVersions(report, archive, gcMode) {
    assert.ok(['normal', 'forced'].includes(gcMode));
    assert.deepEqual(report.errors, []);
    assert.equal(report.stats.expected, 3);
    for (const key of ['unexpected', 'flaky', 'skipped']) assert.equal(report.stats[key], 0);
    const versions = {};
    assert.equal(report.suites.length, 1);
    const [suite] = report.suites;
    assert.equal(suite.file, 'website.spec.ts');
    for (const spec of suite.specs) {
        assert.equal(spec.ok, true);
        for (const attempt of spec.tests) {
            const browser = attempt.projectName;
            assert.ok(['chromium', 'firefox', 'webkit'].includes(browser));
            assert.ok(!Object.hasOwn(versions, browser));
            assert.equal(attempt.status, 'expected');
            assert.equal(attempt.expectedStatus, 'passed');
            assert.equal(attempt.results.length, 1);
            const [result] = attempt.results;
            assert.equal(result.status, 'passed');
            assert.equal(result.retry, 0);
            const identity = attachment(result, 'portable-web-archive');
            const { version } = identity;
            assert.ok(typeof version === 'string' && version.length > 0 && version.length < 100);
            assert.deepEqual(identity, { archive, browser, version });
            assert.deepEqual(attachment(result, 'shipped-web-functional-gc'), {
                kind: 'shipped-web-functional-gc',
                archive,
                browser,
                version,
                gcMode,
                gcCheckpoints:
                    gcMode === 'forced'
                        ? ['imported-report-exported', 'gateway-session-disconnected']
                        : [],
                releaseAcceptance: false,
            });
            versions[browser] = version;
        }
    }
    assert.deepEqual(Object.keys(versions).sort(), ['chromium', 'firefox', 'webkit']);
    return versions;
}
