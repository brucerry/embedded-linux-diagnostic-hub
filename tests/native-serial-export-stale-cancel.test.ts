import assert from 'node:assert/strict';
import test from 'node:test';
import {
    cancelOwnedCaptureExport,
    type OwnedCaptureExport,
} from '../src/features/automation/capture/owned-export-cancel';
function rejectedLater() {
    let reject!: (error: Error) => void;
    const promise = new Promise<void>((_resolve, fail) => {
        reject = fail;
    });
    return { job: { cancel: () => promise }, reject };
}
test('old Cancel rejection is ignored while replacement remains active', async () => {
    const old = rejectedLater();
    const seen: unknown[] = [];
    let current: OwnedCaptureExport | null = old.job;
    const retirement = cancelOwnedCaptureExport(
        () => current,
        (error) => seen.push(error),
    );
    const replacement = { cancel: async () => {} };
    current = replacement;
    old.reject(Error('delayed old cancellation response'));
    await retirement;
    assert.deepEqual(seen, []);
    assert.equal(current, replacement);
});
test('current job still surfaces its own failure', async () => {
    const old = rejectedLater();
    const error = Error('current cancellation failed');
    const seen: unknown[] = [];
    const retirement = cancelOwnedCaptureExport(
        () => old.job,
        (e) => seen.push(e),
    );
    old.reject(error);
    await retirement;
    assert.deepEqual(seen, [error]);
});
test('retired jobs and absence do not publish a late failure', async () => {
    const old = rejectedLater();
    const seen: unknown[] = [];
    let current: OwnedCaptureExport | null = old.job;
    const retirement = cancelOwnedCaptureExport(
        () => current,
        (e) => seen.push(e),
    );
    current = null;
    old.reject(Error('late error after completion'));
    await retirement;
    await cancelOwnedCaptureExport(
        () => current,
        (e) => seen.push(e),
    );
    assert.deepEqual(seen, []);
});
