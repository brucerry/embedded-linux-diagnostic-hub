import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyBrowserCoverage } from '../scripts/lib/windows-browser-coverage.mjs';

function fixture() {
    const files = ['a', 'b', 'c', 'd'].map((id) => ({
        id,
        file: id + '.spec.ts',
        title: 'exercise ' + id,
        tests: [{ status: 'expected', results: [{ status: 'passed', retry: 0 }] }],
    }));
    return {
        list: { specs: files.map(({ id }) => ({ id })) },
        reports: files.map((spec) => ({ errors: [] as string[], suites: [{ specs: [spec] }] })),
        last: files[3],
    };
}

test('Windows batches cover the complete discovered inventory once, including nested suites', () => {
    const { list, reports, last } = fixture();
    assert.deepEqual(verifyBrowserCoverage(list, reports), { total: 4, passed: 4, skipped: 0 });
    last.file = 'terminal.spec.ts';
    last.title = 'actual Bash PTY handles continuations, subshells, loops and Ctrl+L cursor redraw';
    last.tests[0].status = 'skipped';
    last.tests[0].results[0].status = 'skipped';
    assert.deepEqual(verifyBrowserCoverage(list, reports), { total: 4, passed: 3, skipped: 1 });
});

test('Windows rejects dropped, duplicate, retried, failed and unexpectedly skipped tests', () => {
    for (const change of ['dropped', 'duplicate', 'retried', 'failed', 'skipped', 'error']) {
        const { list, reports, last } = fixture();
        if (change === 'dropped') reports.pop();
        if (change === 'duplicate') last.id = 'a';
        if (change === 'retried') last.tests[0].results.push({ status: 'passed', retry: 1 });
        if (change === 'failed') last.tests[0].results[0].status = 'failed';
        if (change === 'skipped') last.tests[0].results[0].status = 'skipped';
        if (change === 'error') reports[0].errors.push('setup error');
        assert.throws(() => verifyBrowserCoverage(list, reports), change);
    }
});
