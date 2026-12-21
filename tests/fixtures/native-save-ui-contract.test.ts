import assert from 'node:assert/strict';
import test from 'node:test';
import { assertNativeResultsSaveFailure, nativeSaveRendererError, type NativeSaveSnapshot } from './native-save-ui-contract.ts';
const before: NativeSaveSnapshot = {
    rendererURL: 'app://bundle/index.html', mainFrame: true, selectionCalls: 7,
    nativeReaderEntered: false, writerOwners: 0, pinOwners: 0, readerOwners: 0,
    router: 'idle', host: 'idle', actualDownloadEvents: 0,
    destinationSHA256: 'a'.repeat(64), catalogSHA256: 'b'.repeat(64), stagedFiles: 0, stagedBytes: 0,
};
const held: NativeSaveSnapshot = {
    ...before, selectionCalls: 8, nativeReaderEntered: true, writerOwners: 1,
    pinOwners: 2, catalogSHA256: null, router: 'active', host: 'active', stagedFiles: 1, stagedBytes: 100,
};
const after: NativeSaveSnapshot = { ...before, selectionCalls: 8, nativeReaderEntered: true };
const screen = { accessiblyAnnounced: true, message: nativeSaveRendererError, downloadEnabled: true };
test('complete fixture observations are accepted only as diagnostic evidence', () => {
    assert.equal(assertNativeResultsSaveFailure(before, held, after, screen).qualification, false);
});
for (const [name, h, a, display] of [
    ['browser substitutes', { ...held, rendererURL: 'https://localhost/results' }, after, screen],
    ['never wrote bytes', { ...held, stagedBytes: 0 }, after, screen],
    ['read hook never entered', { ...held, nativeReaderEntered: false }, after, screen],
    ['duplicate Save', held, { ...after, selectionCalls: 9 }, screen],
    ['file changed', held, { ...after, destinationSHA256: 'c'.repeat(64) }, screen],
    ['catalog changed', held, { ...after, catalogSHA256: 'c'.repeat(64) }, screen],
    ['browser download started', held, { ...after, actualDownloadEvents: 1 }, screen],
    ['unresolved router', held, { ...after, router: 'unresolved' }, screen],
    ['retained pin', held, { ...after, pinOwners: 1 }, screen],
    ['temporary file left', held, { ...after, stagedFiles: 1 }, screen],
    ['unannounced failure', held, after, { ...screen, accessiblyAnnounced: false }],
    ['unrelated alert', held, after, { ...screen, message: 'Another request failed.' }],
    ['raw native message', held, after, { ...screen, message: 'Controlled native capture read failure.' }],
    ['download control stayed disabled', held, after, { ...screen, downloadEnabled: false }],
] as const) {
    test('refuses ' + name, () => assert.throws(() => assertNativeResultsSaveFailure(before, h, a, display)));
}
