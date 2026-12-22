import assert from 'node:assert/strict';
import test from 'node:test';
import { inspectHistoricalExport } from '../scripts/lib/web-stock-historical-report.mjs';
const result = { id: 'identity', stdout: 'retained', stderr: '', truncated: false };
const expected = {
    schemaVersion: 1,
    mode: 'ssh',
    endpoint: 'scope.invalid:22',
    username: 'test',
    capturedAt: '2026-11-20T08:42:13.000Z',
    results: [result],
};
const row = { application: 'Diagnostic Hub', ...expected, diagnostics: [result] };
const wire = (x) => Buffer.from(JSON.stringify(x));
test('exact actual export receipt parser rejects unrelated/mutated reports', () => {
    assert.equal(inspectHistoricalExport(wire(row), expected).bytes, wire(row).length);
    for (const bad of [
        { ...row, endpoint: 'wrong.invalid:22' },
        { ...row, results: [{ ...result, stdout: 'wrong' }] },
        { ...row, diagnostics: [result, result] },
        { ...row, diagnostics: [{ ...result, truncated: true }] },
    ])
        assert.throws(() => inspectHistoricalExport(wire(bad), expected));
    assert.throws(() => inspectHistoricalExport(Buffer.alloc(512 * 1024 + 1), expected));
});
