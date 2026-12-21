import assert from 'node:assert/strict';

export type NativeSaveSnapshot = Readonly<{
    rendererURL: string;
    mainFrame: boolean;
    selectionCalls: number;
    nativeReaderEntered: boolean;
    writerOwners: number;
    pinOwners: number;
    readerOwners: number;
    router: 'idle' | 'active' | 'unresolved';
    host: 'idle' | 'active' | 'unresolved';
    actualDownloadEvents: number;
    destinationSHA256: string;
    catalogSHA256: string | null;
    stagedFiles: number;
    stagedBytes: number;
}>;

export const nativeSaveFaultMessage = 'Controlled native capture read failure.';
export const nativeSaveRendererError = 'Native Results export did not complete.';

function counter(value: number) {
    assert.ok(Number.isSafeInteger(value) && value >= 0, 'Malformed native evidence count.');
}
function snapshot(row: NativeSaveSnapshot) {
    assert.equal(row.rendererURL, 'app://bundle/index.html', 'Use the actual Hub renderer.');
    assert.equal(row.mainFrame, true, 'Native main frame was not independently observed.');
    for (const n of [row.selectionCalls, row.writerOwners, row.pinOwners, row.readerOwners,
        row.actualDownloadEvents, row.stagedFiles, row.stagedBytes]) counter(n);
    assert.match(row.destinationSHA256, /^[a-f0-9]{64}$/);
    if (row.catalogSHA256 !== null) assert.match(row.catalogSHA256, /^[a-f0-9]{64}$/);
    assert.equal(typeof row.nativeReaderEntered, 'boolean');
}
function idle(row: NativeSaveSnapshot) {
    assert.equal(row.router, 'idle');
    assert.equal(row.host, 'idle');
    assert.equal(row.writerOwners, 0);
    assert.equal(row.pinOwners, 0);
    assert.equal(row.readerOwners, 0);
    assert.equal(row.stagedFiles, 0);
    assert.equal(row.stagedBytes, 0);
}

/** Fixture evidence only. The caller must read the actual product sources and outputs. */
export function assertNativeResultsSaveFailure(
    before: NativeSaveSnapshot,
    held: NativeSaveSnapshot,
    after: NativeSaveSnapshot,
    screen: { accessiblyAnnounced: boolean; message: string; downloadEnabled: boolean },
) {
    for (const row of [before, held, after]) snapshot(row);
    idle(before);
    assert.equal(before.nativeReaderEntered, false);
    assert.equal(held.nativeReaderEntered, true);
    assert.equal(after.nativeReaderEntered, true);
    assert.equal(held.router, 'active');
    assert.equal(held.host, 'active');
    assert.equal(held.writerOwners, 1);
    assert.ok(held.pinOwners > 0, 'Held Save must own a real capture pin.');
    assert.equal(held.stagedFiles, 1);
    assert.ok(held.stagedBytes > 0, 'Failure must be after writing began.');
    assert.equal(held.selectionCalls, before.selectionCalls + 1);
    assert.equal(after.selectionCalls, held.selectionCalls);
    assert.equal(held.actualDownloadEvents, before.actualDownloadEvents);
    assert.equal(after.actualDownloadEvents, before.actualDownloadEvents);
    assert.equal(held.destinationSHA256, before.destinationSHA256);
    assert.equal(after.destinationSHA256, before.destinationSHA256);
    assert.ok(before.catalogSHA256 && after.catalogSHA256, 'Catalog must be sampled before and after.');
    assert.equal(held.catalogSHA256, null, 'Do not open a competing catalog read under the held pin.');
    assert.equal(after.catalogSHA256, before.catalogSHA256);
    assert.equal(screen.accessiblyAnnounced, true);
    assert.equal(screen.message.trim(), nativeSaveRendererError);
    assert.equal(screen.downloadEnabled, true);
    idle(after);
    return { scope: 'native Results Save read-failure diagnostic', qualification: false } as const;
}
