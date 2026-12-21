import assert from 'node:assert/strict';
import type { NativeSaveSnapshot } from './native-save-ui-contract';

export const nativeSaveCancelNotice = 'Export cancelled.';
export type CancelSaveSnapshot = NativeSaveSnapshot & Readonly<{ cancelRequests: number }>;

function idle(state: CancelSaveSnapshot) {
    assert.equal(state.router, 'idle');
    assert.equal(state.host, 'idle');
    assert.equal(state.writerOwners, 0);
    assert.equal(state.pinOwners, 0);
    assert.equal(state.readerOwners, 0);
    assert.equal(state.stagedFiles, 0);
    assert.equal(state.stagedBytes, 0);
}

export function verifyNativeResultsCancel(
    before: CancelSaveSnapshot,
    held: CancelSaveSnapshot,
    cancelling: CancelSaveSnapshot,
    after: CancelSaveSnapshot,
    ui: { notice: string; downloadEnabled: boolean; cancelPresent: boolean },
) {
    for (const state of [before, held, cancelling, after]) {
        assert.equal(state.rendererURL, 'app://bundle/index.html');
        assert.equal(state.mainFrame, true);
        assert.equal(state.actualDownloadEvents, before.actualDownloadEvents);
        assert.match(state.destinationSHA256, /^[0-9a-f]{64}$/);
        assert.equal(state.destinationSHA256, before.destinationSHA256);
    }
    idle(before);
    idle(after);
    for (const state of [held, cancelling]) {
        assert.equal(state.router, 'active');
        assert.equal(state.host, 'active');
        assert.equal(state.writerOwners, 1);
        assert.equal(state.readerOwners, 1);
        assert.ok(state.pinOwners >= 1);
        assert.equal(state.stagedFiles, 1);
        assert.ok(state.stagedBytes > 0);
        assert.equal(state.catalogSHA256, null);
        assert.equal(state.nativeReaderEntered, true);
    }
    assert.equal(before.nativeReaderEntered, false);
    assert.equal(after.nativeReaderEntered, true);
    assert.equal(cancelling.stagedBytes, held.stagedBytes);
    assert.equal(before.selectionCalls, 0);
    for (const state of [held, cancelling, after]) assert.equal(state.selectionCalls, 1);
    assert.equal(before.cancelRequests, 0);
    assert.equal(held.cancelRequests, 0);
    assert.equal(cancelling.cancelRequests, 1);
    assert.equal(after.cancelRequests, 1);
    assert.match(before.catalogSHA256 ?? '', /^[0-9a-f]{64}$/);
    assert.equal(after.catalogSHA256, before.catalogSHA256);
    assert.equal(ui.notice.trim(), nativeSaveCancelNotice);
    assert.equal(ui.downloadEnabled, true);
    assert.equal(ui.cancelPresent, false);
    return { scope: 'native Results Cancel diagnostic', qualification: false } as const;
}
