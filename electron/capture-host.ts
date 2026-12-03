import { NativeCaptureStore, saveCaptureExport } from './capture-store';
import { CaptureRpcServer, captureRpcRequest, type CaptureRpcReply } from '../shared/capture-rpc';
import { CaptureStorageError, storageError } from '../shared/capture-store';
import { captureScope } from '../shared/capture-query';
import {
    streamCaptureReport,
    type CaptureReportFormat,
    type CaptureReportScope,
} from '../shared/capture-report';

type SaveResult = false | { saved: true; cleanup: 'complete' | 'pending' };

/** Destination selection remains in trusted main; renderer requests contain no paths. */
export class NativeCaptureHost {
    private server: CaptureRpcServer;
    private exports = new Set<Promise<SaveResult>>();
    private shutting?: Promise<void>;
    private closing = false;
    private controlled = new Map<
        string,
        { owner: object; controller: AbortController; completion: Promise<SaveResult> }
    >();
    private constructor(
        private store: NativeCaptureStore,
        private destination: (format: CaptureReportFormat) => Promise<string | null>,
    ) {
        this.server = new CaptureRpcServer(store, async (format, scope) =>
            Boolean(await this.save(format, scope)),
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
    async dispatch(request: unknown, owner?: object): Promise<CaptureRpcReply> {
        if (this.closing)
            return Promise.resolve<CaptureRpcReply>({
                ok: false,
                error: { code: 'io', message: 'Native capture storage is shutting down.' },
            });
        try {
            const requestData = captureRpcRequest(request);
            if (requestData.op === 'export-controlled' || requestData.op === 'cancel-export') {
                if (!owner)
                    throw new CaptureStorageError('invalid', 'A trusted export owner is required.');
                const id = requestData.id as string; // captureRpcRequest validated it.
                const value =
                    requestData.op === 'cancel-export'
                        ? await this.cancelControlledExport(owner, id)
                        : await this.startControlledExport(
                              owner,
                              requestData.format as CaptureReportFormat,
                              requestData.scope as CaptureReportScope,
                              id,
                          );
                return { ok: true, value };
            }
            return this.server.dispatch(requestData);
        } catch (error) {
            const invalid = storageError(error);
            return { ok: false, error: { code: invalid.code, message: invalid.message } };
        }
    }
    async reset(owner?: object) {
        const pending = [...this.controlled.values()].filter((entry) => entry.owner === owner);
        for (const entry of pending) entry.controller.abort();
        const results = await Promise.allSettled([
            this.server.reset(),
            ...pending.map((entry) => entry.completion),
        ]);
        const failures = results
            .filter((result) => result.status === 'rejected')
            .map((result) => result.reason);
        if (failures.length) throw new AggregateError(failures, 'Capture retirement failed.');
    }
    // The owner is supplied by trusted main, never from renderer JSON.
    private startControlledExport(
        owner: object,
        format: CaptureReportFormat,
        scope: CaptureReportScope,
        id: string,
    ) {
        if (!owner || typeof owner !== 'object')
            throw new CaptureStorageError('invalid', 'A trusted export owner is required.');
        if (this.closing || this.exports.size >= 2)
            throw new CaptureStorageError('busy', 'Finish another native capture export first.');
        scope = captureScope(scope);
        if (this.controlled.has(id))
            throw new CaptureStorageError('busy', 'Native export identity already in use.');
        const controller = new AbortController();
        const completion = this.save(format, scope, controller.signal);
        this.controlled.set(id, { owner, controller, completion });
        void completion.finally(() => this.controlled.delete(id)).catch(() => {});
        return completion;
    }
    private async cancelControlledExport(owner: object, id: string) {
        const entry = this.controlled.get(id);
        if (!entry || entry.owner !== owner)
            throw new CaptureStorageError('invalid', 'Native export receipt unavailable.');
        entry.controller.abort();
        return (await entry.completion) ? 'already-saved' : 'cancelled';
    }
    private save(format: CaptureReportFormat, scope: CaptureReportScope, signal?: AbortSignal) {
        if (this.closing || this.exports.size >= 2)
            return Promise.reject(
                new CaptureStorageError('busy', 'Finish another native capture export first.'),
            );
        scope = captureScope(scope);
        const pending = (async (): Promise<SaveResult> => {
            const pin = await this.store.pin();
            try {
                const file = await this.destination(format);
                if (!file || signal?.aborted) return false;
                // Native Save dialog confirmation is the sole authority to replace a destination.
                const report = streamCaptureReport(this.store, format, scope, pin.through);
                try {
                    const result = await saveCaptureExport(file, report, true, signal);
                    return { saved: true, cleanup: result.cleanup };
                } catch (error) {
                    if (
                        signal?.aborted &&
                        error instanceof CaptureStorageError &&
                        error.code === 'io' &&
                        error.message === 'Export cancelled before file commit.'
                    )
                        return false;
                    throw error;
                }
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
                pendingExports = [...this.exports];
            try {
                await this.server.dispose();
            } catch (error) {
                failures.push(error);
            }
            const exports = await Promise.allSettled(pendingExports);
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
