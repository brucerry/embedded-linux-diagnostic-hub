import assert from 'node:assert/strict';

export const batches = 4;
const specs = (report) => [...(report.specs ?? []), ...(report.suites ?? []).flatMap(specs)];

export function verifyBrowserCoverage(list, reports) {
    const expected = specs(list);
    const ids = expected.map((spec) => spec.id);
    assert.ok(ids.length > 0 && new Set(ids).size === ids.length);
    assert.equal(reports.length, batches);
    const actual = [];
    let skipped = 0;
    for (const report of reports) {
        assert.deepEqual(report.errors, []);
        const batch = specs(report);
        assert.ok(batch.length > 0);
        for (const spec of batch) {
            actual.push(spec.id);
            assert.equal(spec.tests.length, 1);
            const [test] = spec.tests;
            assert.equal(test.results.length, 1, 'Each test must run once');
            const [result] = test.results;
            assert.equal(result.retry, 0);
            if (result.status === 'skipped') {
                assert.equal(spec.file, 'terminal.spec.ts');
                assert.ok(spec.title.startsWith('actual Bash PTY handles '));
                skipped++;
            } else {
                assert.equal(result.status, 'passed', spec.title);
                assert.equal(test.status, 'expected', spec.title);
            }
        }
    }
    assert.deepEqual(
        actual.sort(),
        ids.sort(),
        'The batches must cover the entire suite exactly once',
    );
    return { total: ids.length, passed: ids.length - skipped, skipped };
}
