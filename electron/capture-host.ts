import {
    NativeCaptureStore,
    saveCaptureExport,
    isCaptureExportCleanupFailure,
    captureExportCleanupFailure,
} from './capture-store';
import { ownedNativeExport } from './capture-export-owner';
import { CaptureRpcServer, captureRpcRequest, type CaptureRpcReply } from '../shared/capture-rpc';
import { CaptureStorageError } from '../shared/capture-store';
import { captureScope } from '../shared/capture-query';
import {
    streamCaptureReport,
    type CaptureReportFormat,
    type CaptureReportScope,
} from '../shared/capture-report';

/** Destination selection remains in trusted main; renderer requests contain no paths. */
export class NativeCaptureHost {
    private server: CaptureRpcServer;
    private exports = new Set<Promise<boolean>>();
    private legacyExports = new Set<Promise<boolean>>();
    private shutting?: Promise<void>;
    private closing = false;
    private ownedResultsExport = ownedNativeExport(isCaptureExportCleanupFailure);
    private constructor(
        private store: NativeCaptureStore,
        private destination: (format: CaptureReportFormat) => Promise<string | null>,
    ) {
        this.server = new CaptureRpcServer(store, (format, scope) => {
            if (this.ownedResultsExport.status() !== 'idle')
                return Promise.reject(
                    new CaptureStorageError('busy', 'Native Results export owns the destination.'),
                );
            return this.save(format, scope);
        });
    }
    static async open(
        profile: string,
        ownership: { profileOwned: true },
        destination: (format: CaptureReportFormat) => Promise<string | null>,
    ) {
        return new NativeCaptureHost(
            await NativeCaptureStore.open(profile, ownership),
            destination,
        );
    }
    dispatch(request: unknown) {
        if (this.closing)
            return Promise.resolve<CaptureRpcReply>({
                ok: false,
                error: { code: 'io', message: 'Native capture storage is shutting down.' },
            });
        if (this.ownedResultsExport.status() === 'unresolved') {
            // Renderer reload/reset cannot clear the native unresolved owner.
            try {
                if (captureRpcRequest(request).op === 'delete')
                    return Promise.resolve<CaptureRpcReply>({
                        ok: false,
                        error: { code: 'busy', message: 'Native export cleanup is not confirmed.' },
                    });
            } catch {
                // Preserve the ordinary RPC validation reply for malformed requests.
            }
        }
        return this.server.dispatch(request);
    }
    reset() {
        return this.server.reset();
    }
    exportOwned(owner: object, id: number, format: CaptureReportFormat, scope: CaptureReportScope) {
        if (this.closing || this.exports.size)
            throw new CaptureStorageError('busy', 'Finish another native capture export first.');
        return this.ownedResultsExport.start(owner, id, (signal) =>
            this.save(format, scope, signal),
        );
    }
    cancelOwnedExport(owner: object, id: number) {
        return this.ownedResultsExport.cancel(owner, id);
    }
    resetOwnedExport(owner: object) {
        return this.ownedResultsExport.reset(owner);
    }
    private save(format: CaptureReportFormat, scope: CaptureReportScope, signal?: AbortSignal) {
        if (this.closing || this.exports.size >= 2)
            return Promise.reject(
                new CaptureStorageError('busy', 'Finish another native capture export first.'),
            );
        scope = captureScope(scope);
        const pending = (async () => {
            const pin = await this.store.pin();
            let originalFailure: unknown;
            try {
                const file = await this.destination(format);
                if (!file) return false;
                // Native Save dialog confirmation is the sole authority to replace a destination.
                await saveCaptureExport(
                    file,
                    streamCaptureReport(this.store, format, scope, pin.through),
                    true,
                    signal,
                );
                return true;
            } catch (error) {
                originalFailure = error;
                throw error;
            } finally {
                try {
                    await pin.release();
                } catch (cleanup) {
                    if (signal) throw captureExportCleanupFailure([cleanup], originalFailure);
                    throw cleanup;
                }
            }
        })();
        this.exports.add(pending);
        if (!signal) this.legacyExports.add(pending);
        void pending
            .finally(() => {
                this.exports.delete(pending);
                this.legacyExports.delete(pending);
            })
            .catch(() => {});
        return pending;
    }
    shutdown() {
        return (this.shutting ??= (async () => {
            this.closing = true;
            // The registry joins the owned writer's typed outcome, not its raw rejection.
            // Ordinary legacy writer joins retain their prior failure behavior.
            const joined = await Promise.allSettled([
                this.server.dispose(),
                this.ownedResultsExport.shutdown(),
                ...this.legacyExports,
            ]);
            const failures: unknown[] = joined.flatMap((outcome) =>
                outcome.status === 'rejected' ? [outcome.reason] : [],
            );
            try {
                await this.store.close();
            } catch (error) {
                failures.push(error);
            }
            if (failures.length)
                throw new AggregateError(
                    failures,
                    'Native capture shutdown failed after cleanup attempts: ' +
                        failures.map((error) => String(error).slice(0, 512)).join('; '),
                );
        })());
    }
}
