/** Private diagnostic wrappers. Install only after a trusted test creates its own host/profile. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { NativeCaptureHost } from '../../electron/capture-host';
import type { CaptureRepository } from '../../shared/capture-store';
import { witnessNativeCatalog } from './native-aggregate-catalog-witness';
import { observeNativeCapture } from './memory-product-native-main-state';
import type { NativeExportObservation } from './native-aggregate-export-observation';

type BoundHost = { store: CaptureRepository; ownedResultsExport: { status(): unknown } };
type Intent = { owner: object; id: number };
function hash(data: string | Buffer) {
    return createHash('sha256').update(data).digest('hex');
}
function phase(value: unknown): 'idle' | 'active' | 'unresolved' {
    assert.ok(value === 'idle' || value === 'active' || value === 'unresolved');
    return value;
}
export async function createNativeAggregateExportWitness(input: {
    host: NativeCaptureHost;
    output: string;
    countDestinationSelections(): number;
    countBrowserDownloads(): number;
    frame(): { url: string; mainFrame: boolean };
    routerPhase(): unknown;
}) {
    const {host, output} = input;
    assert.equal(await fs.realpath(output), output);
    const dir = await fs.lstat(output);
    assert.ok(dir.isDirectory() && !dir.isSymbolicLink() && (dir.mode & 0o777) === 0o700);
    assert.equal(dir.uid, process.getuid?.());
    const target = path.join(output, 'report.json');
    const initial = await fs.lstat(target);
    assert.ok(initial.isFile() && !initial.isSymbolicLink() && initial.nlink === 1 && initial.size <= 4096);
    const assertDirectory = async () => {
        const d = await fs.lstat(output);
        assert.ok(d.isDirectory() && !d.isSymbolicLink());
        assert.deepEqual([d.dev,d.ino,d.uid,d.mode], [dir.dev,dir.ino,dir.uid,dir.mode]);
    };
    const bound = host as unknown as BoundHost;
    const exportOwned = host.exportOwned, cancelOwnedExport = host.cancelOwnedExport;
    assert.equal(phase(bound.ownedResultsExport.status()), 'idle');
    assert.equal(phase(input.routerPhase()), 'idle');
    let active: Intent | undefined;
    let lastCancel: number | null = null;
    let cancelDeliveries = 0;
    const start: typeof exportOwned = function(this: NativeCaptureHost,owner,id,format,scope) {
        assert.equal(this,host);
        assert.equal(active,undefined,'A previous observed export has not retired.');
        const next = exportOwned.call(host,owner,id,format,scope); // capture only accepted calls
        const identity = { owner,id };
        active = identity;
        const settle = () => {
            if (active === identity && phase(bound.ownedResultsExport.status()) === 'idle')
                active = undefined;
        };
        void next.then(settle,settle).catch(() => {}); // never alter product promise or outcome
        return next;
    };
    const cancel: typeof cancelOwnedExport = function(this: NativeCaptureHost,owner,id) {
        assert.equal(this,host);
        const result = cancelOwnedExport.call(host,owner,id); // rejected calls don't count
        if (owner === active?.owner && id === active.id) {
            lastCancel = id;
            cancelDeliveries++;
        }
        return result;
    };
    host.exportOwned = start;
    host.cancelOwnedExport = cancel;
    const observe = () => {
        const capture = observeNativeCapture(host);
        assert.ok(capture?.services.storeOpen);
        const { owners } = capture;
        return { owners, activeRequest: active?.id ?? null,
            router: phase(input.routerPhase()), registry: phase(bound.ownedResultsExport.status()) };
    };
    return Object.freeze({
        async snapshot(): Promise<NativeExportObservation> {
            await assertDirectory();
            const state = observe();
            const file = await fs.lstat(target);
            assert.ok(file.isFile() && !file.isSymbolicLink() && file.nlink === 1 && file.size <= 4096);
            assert.deepEqual([file.dev,file.ino], [initial.dev,initial.ino], 'Original destination identity changed.');
            const raw = await fs.readFile(target);
            const rows = await fs.readdir(output);
            assert.ok(rows.includes('report.json') && rows.length <= 2);
            const partial = rows.filter(n => n !== 'report.json');
            let bytes = 0;
            for (const name of partial) {
                assert.match(name,/^\.diagnostic-hub-export-[a-f0-9-]{36}\.tmp$/);
                const meta = await fs.lstat(path.join(output,name));
                assert.ok(meta.isFile() && !meta.isSymbolicLink() && meta.nlink === 1);
                bytes += meta.size;
            }
            let catalogSHA256: string | null = null;
            if (state.registry === 'idle' && state.router === 'idle') {
                assert.ok(Object.values(state.owners).every(count => count === 0), 'Catalog sample requires a quiescent capture store.');
                const catalog = await witnessNativeCatalog(bound.store);
                const repeated = await witnessNativeCatalog(bound.store);
                assert.deepEqual(repeated, catalog, 'Catalog was unstable during bounded observation.');
                catalogSHA256 = catalog.sha256;
            }
            assert.deepEqual(observe(), state, 'Native state transitioned while collecting this snapshot.');
            const frame = input.frame();
            return {
                frameURL: frame.url, mainFrame: frame.mainFrame, router: state.router,
                registry: state.registry, activeRequest: state.activeRequest, cancelRequest: lastCancel,
                cancelDeliveries, destinationSelections: input.countDestinationSelections(),
                browserDownloads: input.countBrowserDownloads(), writers: state.owners.export,
                readers: state.owners.reader, pins:state.owners.pin, stagingFiles:partial.length,
                stagingBytes:bytes, destinationSHA256:hash(raw), catalogSHA256,
            };
        },
        restore() {
            const state = observe();
            assert.equal(state.router,'idle');
            assert.equal(state.registry,'idle');
            assert.equal(state.activeRequest,null);
            assert.equal(host.exportOwned,start);
            assert.equal(host.cancelOwnedExport,cancel);
            host.exportOwned = exportOwned;
            host.cancelOwnedExport = cancelOwnedExport;
        },
    });
}
