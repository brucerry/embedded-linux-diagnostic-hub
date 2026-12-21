/** Isolated functional diagnostic. Not an application package or a release receipt. */
import assert from 'node:assert/strict';
import { mkdirSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { app, BrowserWindow } from 'electron';
import { NativeCaptureHost } from '../electron/capture-host';
import { isCaptureExportCleanupFailure } from '../electron/capture-store';
import { createNativeExportRouter } from '../electron/native-export-router';
import { CaptureWriter } from '../shared/capture-writer';
import { assertNativeExportCustodyRetired } from './fixtures/memory-product-export-custody-diagnostic';
import { observeNativeCapture } from './fixtures/memory-product-native-main-state';

const dir = realpathSync(process.env.HUB_PRIVATE_ELECTRON_SMOKE ?? '');
const venue = statSync(dir);
assert.equal(process.platform, 'darwin');
assert.equal(process.arch, 'arm64');
assert.ok(process.versions.electron);
assert.equal(path.dirname(dir), realpathSync(process.env.RUNNER_TEMP ?? ''));
assert.match(path.basename(dir), /^\.hub-electron-shutdown-[A-Za-z0-9]+$/);
assert.equal(venue.uid, process.getuid?.());
assert.equal(venue.mode & 0o777, 0o700);
const scratch = (name: string) => {
    const file = path.join(dir, name);
    mkdirSync(file, { mode: 0o700 });
    return file;
};
app.setPath('userData', scratch('profile'));
app.setPath('sessionData', scratch('session'));
const storeDir = scratch('captures');
const page = path.join(dir, 'index.html');
writeFileSync(page, '<!doctype html><meta charset="utf-8"><title>Private diagnostic</title>', {
    flag: 'wx', mode: 0o600,
});
const output = path.join(dir, 'original.json');
writeFileSync(output, 'original', { flag: 'wx', mode: 0o600 });
function deferred() {
    let resolve!: () => void;
    const promise = new Promise<void>((done) => { resolve = done; });
    return { promise, resolve };
}

async function run() {
    const entered = deferred();
    const permit = deferred();
    const host = await NativeCaptureHost.open(storeDir, { profileOwned: true }, async () => {
        entered.resolve();
        await permit.promise;
        return output;
    });
    const store = (host as unknown as { store: Parameters<typeof CaptureWriter.begin>[0] }).store;
    const stamp = '2026-12-22T00:00:00.000Z';
    const writer = await CaptureWriter.begin(store, {
        transport: 'serial', receiveTimeSource: 'local-client', runId: 'fixture', stepId: 'one',
        name: 'Synthetic result', command: 'fixture', startedAt: stamp,
    });
    await writer.append(Buffer.from('fixture bytes'), stamp, 'serial');
    const capture = await writer.finish('prompt-observed');
    const win = new BrowserWindow({ show: false, webPreferences: {
        sandbox: true, nodeIntegration: false, contextIsolation: true,
    } });
    await win.loadFile(page);
    let completed = false;
    const router = createNativeExportRouter({
        window: () => win, appUrl: pathToFileURL(page).href,
        open: async () => host, unresolved: isCaptureExportCleanupFailure,
        running: () => !completed,
    });
    const registry = (host as unknown as { ownedResultsExport: { status(): unknown } }).ownedResultsExport;
    const pending = router.dispatch({ sender: win.webContents, senderFrame: win.webContents.mainFrame }, {
        op: 'start', id: 1, format: 'json', scope: { ids: [capture.id] },
    });
    void pending.catch(() => {});
    await entered.promise;
    assert.equal(router.state(), 'active');
    assert.equal(registry.status(), 'active');
    let quitting = false;
    app.on('before-quit', (event) => {
        if (completed) return;
        event.preventDefault();
        if (quitting) return;
        quitting = true;
        const draining = router.drain();
        const closing = host.shutdown();
        permit.resolve();
        void (async () => {
            const joined = await Promise.allSettled([draining, closing, pending]);
            assert.deepEqual(joined, [
                { status: 'fulfilled', value: 'cancelled' }, { status: 'fulfilled', value: undefined },
                { status: 'fulfilled', value: 'cancelled' },
            ]);
            assertNativeExportCustodyRetired({
                readRouter: router.state,
                readHost: registry.status,
                readPendingWrites: () => observeNativeCapture(host)?.owners.export,
                captureSeen: true,
            });
            assert.equal(observeNativeCapture(host)?.services.storeOpen, false);
            assert.equal(await readFile(output, 'utf8'), 'original');
            completed = true;
            app.once('will-quit', () => console.log('HUB_NATIVE_EXPORT_QUIT_DIAGNOSTIC_PASSED'));
            app.quit();
        })().catch(failed);
    });
    app.quit();
}

function failed(error: unknown) {
    console.error(error instanceof Error ? error.message : 'unknown diagnostic failure');
    app.exit(1);
}
void app.whenReady().then(run).catch(failed);
