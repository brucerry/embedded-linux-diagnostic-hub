import { NativeCaptureStore, saveCaptureExport } from './capture-store';
import {
    CaptureRpcServer,
    type CaptureRpcReply,
    type CaptureRpcRequest,
} from '../shared/capture-rpc';
import { createOwnedExportEndpoint } from './capture-export-endpoint';
import { CaptureStorageError, storageError } from '../shared/capture-store';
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
    private shutting?: Promise<void>;
    private closing = false;
    private owned: ReturnType<typeof createOwnedExportEndpoint>;
    private ownedCounts = new Map<object, number>();
    private ownedPending = 0;
    private constructor(
        private store: NativeCaptureStore,
        private destination: (format: CaptureReportFormat) => Promise<string | null>,
    ) {
        this.server = new CaptureRpcServer(store, (format, scope) => this.save(format, scope));
        this.owned = createOwnedExportEndpoint(
            store,
            (format) => this.destination(format),
            (request) => this.dispatch(request),
        );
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
        return this.server.dispatch(request);
    }
    reset() {
        return this.server.reset();
    }
    private async ownedReply(operation: () => Promise<unknown>): Promise<CaptureRpcReply> {
        try {
            return { ok: true, value: await operation() };
        } catch (error) {
            const e = storageError(error);
            return { ok: false, error: { code: e.code, message: e.message } };
        }
    }
    begin(owner: object, operationId: string, request: CaptureRpcRequest) {
        return this.ownedReply(async () => {
            if (this.closing || this.ownedPending + this.exports.size >= 2)
                throw new CaptureStorageError(
                    'busy',
                    'Finish another native capture export first.',
                );
            this.ownedPending++;
            this.ownedCounts.set(owner, (this.ownedCounts.get(owner) ?? 0) + 1);
            try {
                return await this.owned.begin(owner, operationId, request);
            } finally {
                this.ownedPending--;
                const n = (this.ownedCounts.get(owner) ?? 1) - 1;
                if (n === 0) this.ownedCounts.delete(owner);
                else this.ownedCounts.set(owner, n);
            }
        });
    }
    cancel(owner: object, operationId: string) {
        return this.ownedReply(() => this.owned.cancel(owner, operationId));
    }
    async retireOwner(owner: object) {
        const joined = await this.owned.retire(owner);
        const failures = joined.flatMap((row) => (row.status === 'rejected' ? [row.reason] : []));
        if (failures.length)
            throw new AggregateError(failures, 'Owned capture export did not retire cleanly.');
    }
    private save(format: CaptureReportFormat, scope: CaptureReportScope) {
        if (this.closing || this.exports.size + this.ownedPending >= 2)
            return Promise.reject(
                new CaptureStorageError('busy', 'Finish another native capture export first.'),
            );
        scope = captureScope(scope);
        const pending = (async () => {
            const pin = await this.store.pin();
            try {
                const file = await this.destination(format);
                if (!file) return false;
                // Native Save dialog confirmation is the sole authority to replace a destination.
                await saveCaptureExport(
                    file,
                    streamCaptureReport(this.store, format, scope, pin.through),
                    true,
                );
                return true;
            } finally {
                await pin.release();
            }
        })();
        this.exports.add(pending);
        void pending.finally(() => this.exports.delete(pending)).catch(() => {});
        return pending;
    }
    shutdown() {
        return (this.shutting ??= (async () => {
            this.closing = true;
            const failures: unknown[] = [],
                pendingExports = [...this.exports],
                pendingOwners = [...this.ownedCounts.keys()].map((owner) =>
                    this.retireOwner(owner),
                );
            try {
                await this.server.dispose();
            } catch (error) {
                failures.push(error);
            }
            const exports = await Promise.allSettled([...pendingExports, ...pendingOwners]);
            for (const result of exports)
                if (result.status === 'rejected') failures.push(result.reason);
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
