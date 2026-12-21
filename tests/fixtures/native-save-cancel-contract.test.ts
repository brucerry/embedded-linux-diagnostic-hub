import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyNativeResultsCancel, nativeSaveCancelNotice, type CancelSaveSnapshot } from './native-save-cancel-contract';
const before: CancelSaveSnapshot = {
    rendererURL: 'app://bundle/index.html', mainFrame: true, selectionCalls: 0, cancelRequests: 0,
    nativeReaderEntered: false, writerOwners: 0, pinOwners: 0, readerOwners: 0,
    router: 'idle', host: 'idle', actualDownloadEvents: 0,
    destinationSHA256: 'a'.repeat(64), catalogSHA256: 'b'.repeat(64), stagedFiles: 0, stagedBytes: 0,
};
const held: CancelSaveSnapshot = {
    ...before, selectionCalls: 1, nativeReaderEntered: true, writerOwners: 1, readerOwners: 1,
    pinOwners: 2, catalogSHA256: null, router: 'active', host: 'active', stagedFiles: 1, stagedBytes: 100,
};
const pending = { ...held, cancelRequests: 1 };
const after = { ...before, selectionCalls: 1, cancelRequests: 1, nativeReaderEntered: true };
const ui = { notice: nativeSaveCancelNotice, downloadEnabled: true, cancelPresent: false };
test('one admitted observation is diagnostic-only', () => {
    assert.equal(verifyNativeResultsCancel(before, held, pending, after, ui).qualification, false);
});
for (const [name, h, p, a, u] of [
    ['no real read held', {...held, readerOwners:0},pending, after, ui],
    ['Cancel not received', held,{...pending,cancelRequests:0}, after, ui],
    ['duplicate Cancel', held,{...pending,cancelRequests:2}, after, ui],
    ['premature owner retirement', held,{...pending,router:'idle'}, after, ui],
    ['write ran while cancelling', held,{...pending,stagedBytes:200}, after, ui],
    ['staged output retained', held,pending, {...after,stagedFiles:1}, ui],
    ['cancelled write changed the destination', held,pending, {...after,destinationSHA256:'c'.repeat(64)}, ui],
    ['cancelled write changed the catalog', held,pending, {...after,catalogSHA256:'c'.repeat(64)}, ui],
    ['a download event escaped', held,pending, {...after,actualDownloadEvents:1}, ui],
    ['UI did not report cancellation', held,pending, after, {...ui,notice:'Export saved.'}],
    ['UI stayed busy', held,pending, after, {...ui,downloadEnabled:false}],
    ['Cancel stayed visible', held,pending, after, {...ui,cancelPresent:true}],
] as const) test('refuses '+name, () => assert.throws(() => verifyNativeResultsCancel(before,h,p,a,u)));
