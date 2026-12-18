import assert from 'node:assert/strict';
import test from 'node:test';
import {
    consumeClosedExportScope,
    visiblyClosedExportScope,
} from '../src/features/automation/capture/closed-export-scope';
const fault = Error('read');
const cleanup = Error('release');
const open = async () => ({ sentinel: true });
const report = async function* () {
    throw fault;
    yield new Uint8Array();
};
test('proof is exact, one-shot and cannot cross concurrent iterators sharing an error object', async () => {
    let resume!: (value: true) => void;
    const pending = new Promise<true>((r) => {
        resume = r;
    });
    const a = visiblyClosedExportScope(open, report, async () => true);
    const b = visiblyClosedExportScope(open, report, () => pending);
    const result = b.next();
    void result.catch(() => {});
    await assert.rejects(a.next(), (e) => e === fault);
    assert.equal(consumeClosedExportScope(b, fault), false);
    assert.equal(consumeClosedExportScope(a, Error('read')), false);
    assert.equal(consumeClosedExportScope(a, fault), true);
    assert.equal(consumeClosedExportScope(a, fault), false);
    resume(true);
    await assert.rejects(result, (e) => e === fault);
    assert.equal(consumeClosedExportScope(b, fault), true);
});
test('release and open failures never issue proof', async () => {
    const a = visiblyClosedExportScope(open, report, async () => {
        throw cleanup;
    });
    const b = visiblyClosedExportScope(
        async () => {
            throw fault;
        },
        report,
        async () => true,
    );
    await assert.rejects(a.next(), (e) => e === cleanup);
    await assert.rejects(b.next(), (e) => e === fault);
    assert.equal(consumeClosedExportScope(a, cleanup), false);
    assert.equal(consumeClosedExportScope(a, fault), false);
    assert.equal(consumeClosedExportScope(b, fault), false);
});
