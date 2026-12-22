import assert from 'node:assert/strict';

type Natural = number;
type Phase = 'idle' | 'active' | 'unresolved';
export type NativeExportObservation = Readonly<{
    frameURL: string; mainFrame: boolean;
    router: Phase; registry: Phase;
    activeRequest: number | null;
    cancelRequest: number | null;
    cancelDeliveries: Natural; destinationSelections: Natural; browserDownloads: Natural;
    writers: Natural; readers: Natural; pins: Natural; stagingFiles: Natural; stagingBytes: Natural;
    destinationSHA256: string; catalogSHA256: string | null;
}>;
type Ui = Readonly<{ accessible: boolean; text: string; downloadEnabled: boolean; cancelVisible: boolean }>;
type Run = Readonly<{
    before: NativeExportObservation;
    held: NativeExportObservation;
    after: NativeExportObservation;
    ui: Ui;
}> & ({ outcome: 'cancelled'; cancelling: NativeExportObservation } | { outcome: 'read-failure' });

function expectHash(value: unknown) {
    assert.ok(typeof value === 'string' && /^[a-f0-9]{64}$/.test(value), 'Missing content observation.');
}
function requestID(value: number | null): asserts value is number {
    assert.ok(value !== null && Number.isSafeInteger(value) && value >= 1, 'Missing native request identity.');
}
function inspectrow(row: NativeExportObservation) {
    assert.equal(row.frameURL, 'app://bundle/index.html');
    assert.equal(row.mainFrame, true);
    for (const n of [row.cancelDeliveries, row.destinationSelections, row.browserDownloads,
        row.writers, row.readers, row.pins, row.stagingFiles, row.stagingBytes])
        assert.ok(Number.isSafeInteger(n) && n >= 0, 'Invalid native evidence counter.');
    if (row.cancelRequest !== null) requestID(row.cancelRequest);
    expectHash(row.destinationSHA256);
}
function idle(row: NativeExportObservation) {
    assert.equal(row.router, 'idle', 'Trusted router did not retire.');
    assert.equal(row.registry, 'idle', 'Owned export did not retire.');
    assert.equal(row.activeRequest, null);
    for (const n of [row.writers, row.readers, row.pins, row.stagingFiles, row.stagingBytes])
        assert.equal(n, 0, 'Native operation or staging remains.');
    expectHash(row.catalogSHA256);
}
function live(row: NativeExportObservation, request: number) {
    assert.equal(row.activeRequest, request, 'Active request changed before release.');
    assert.equal(row.router, 'active');
    assert.equal(row.registry, 'active');
    assert.equal(row.writers, 1);
    assert.equal(row.readers, 1);
    assert.ok(row.pins > 0);
    assert.equal(row.stagingFiles, 1);
    assert.ok(row.stagingBytes > 0);
    assert.equal(row.catalogSHA256, null, 'Do not sample the catalog with an active export pin.');
}
export function verifyNativeAggregateExport(run: Run) {
    const { before, held, after, ui } = run;
    const views = run.outcome === 'cancelled' ? [before, held, run.cancelling, after] : [before, held, after];
    for (const view of views) {
        inspectrow(view);
        assert.equal(view.destinationSHA256, before.destinationSHA256, 'Original destination changed.');
        assert.equal(view.browserDownloads, before.browserDownloads, 'Unexpected browser download.');
    }
    idle(before);
    idle(after);
    assert.equal(after.catalogSHA256, before.catalogSHA256, 'Authoritative catalog changed.');
    requestID(held.activeRequest);
    const id = held.activeRequest;
    live(held, id);
    assert.ok(before.destinationSelections < Number.MAX_SAFE_INTEGER);
    assert.ok(before.cancelDeliveries < Number.MAX_SAFE_INTEGER);
    assert.equal(held.cancelDeliveries, before.cancelDeliveries);
    assert.equal(held.cancelRequest, before.cancelRequest);
    for (const view of views.slice(1)) assert.equal(view.destinationSelections, before.destinationSelections + 1);
    if (run.outcome === 'cancelled') {
        const c = run.cancelling;
        live(c, id);
        assert.equal(c.stagingBytes, held.stagingBytes, 'Writer progressed while its reader was held.');
        for (const view of [c, after]) {
            assert.equal(view.cancelRequest, id, 'Cancel was not delivered to the held request.');
            assert.equal(view.cancelDeliveries, held.cancelDeliveries + 1, 'Cancel must reach the owner exactly once.');
        }
        assert.equal(ui.text.trim(), 'Export cancelled.');
    } else {
        assert.equal(after.cancelDeliveries, before.cancelDeliveries);
        assert.equal(after.cancelRequest, before.cancelRequest);
        assert.equal(ui.text.trim(), 'Native Results export did not complete.');
    }
    assert.equal(ui.accessible, true);
    assert.equal(ui.downloadEnabled, true);
    assert.equal(ui.cancelVisible, false);
    return Object.freeze({ scope: 'native aggregate export observation', outcome: run.outcome,
        requestID: id, qualified: false as const });
}
