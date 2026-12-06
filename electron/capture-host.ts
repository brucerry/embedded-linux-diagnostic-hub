import type { NativeExportResult } from '../shared/native-export-result';
import { randomUUID } from 'node:crypto';
import { CaptureExportCancelled, NativeCaptureStore, saveCaptureExport } from './capture-store';
import { captureRpcRequest, CaptureRpcServer, type CaptureRpcReply } from '../shared/capture-rpc';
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
    private exports = new Set<Promise<NativeExportResult>>();
    private shutting?: Promise<void>;
    private closing = false;
    private epoch = 0;
    private attempts = new Map<
        string,
        {
            epoch: number;
            until: number;
            format: CaptureReportFormat;
            scope: CaptureReportScope;
            controller: AbortController;
            done?: Promise<NativeExportResult>;
        }
    >();
    private constructor(
        private store: NativeCaptureStore,
        private destination: (format: CaptureReportFormat) => Promise<string | null>,
    ) {
        this.server = new CaptureRpcServer(store, (format, scope) => this.save(format, scope));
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
        if (
            request &&
            typeof request === 'object' &&
            'op' in request &&
            ['export-prepare', 'export-run', 'export-cancel'].includes(String(request.op))
        )
            return this.ownedExport(request);
        return this.server.dispatch(request);
    }
    private async ownedExport(input: unknown): Promise<CaptureRpcReply> {
        try {
            const r = captureRpcRequest(input),
                now = performance.now();
            for (const [id, job] of this.attempts)
                if (!job.done && now >= job.until) this.attempts.delete(id);
            if (r.op === 'export-prepare') {
                if (this.attempts.size >= 2)
                    throw new CaptureStorageError(
                        'busy',
                        'Finish another native capture export first.',
                    );
                const id = randomUUID();
                this.attempts.set(id, {
                    epoch: this.epoch,
                    until: now + 15000,
                    format: r.format as CaptureReportFormat,
                    scope: captureScope(r.scope),
                    controller: new AbortController(),
                });
                return { ok: true, value: id };
            }
            const id = r.attempt as string,
                job = this.attempts.get(id);
            if (!job || job.epoch !== this.epoch) {
                if (r.op === 'export-cancel') return { ok: true, value: null };
                throw new CaptureStorageError('invalid', 'Export attempt is no longer current.');
            }
            if (r.op === 'export-cancel') {
                job.controller.abort();
                if (!job.done) {
                    this.attempts.delete(id);
                    return { ok: true, value: false };
                }
                return { ok: true, value: await job.done };
            }
            if (job.done) throw new CaptureStorageError('busy', 'Export attempt already started.');
            job.done = this.save(job.format, job.scope, job.controller.signal);
            try {
                return { ok: true, value: await job.done };
            } finally {
                if (this.attempts.get(id) === job) this.attempts.delete(id);
            }
        } catch (error) {
            const e = storageError(error);
            return { ok: false, error: { code: e.code, message: e.message } };
        }
    }
    reset() {
        this.epoch++;
        for (const [id, job] of this.attempts) if (!job.done) this.attempts.delete(id);
        return this.server.reset();
    }
    private save(format: CaptureReportFormat, scope: CaptureReportScope, signal?: AbortSignal) {
        if (this.closing || this.exports.size >= 2)
            return Promise.reject(
                new CaptureStorageError('busy', 'Finish another native capture export first.'),
            );
        scope = captureScope(scope);
        const pending = (async () => {
            const pin = await this.store.pin();
            try {
                if (signal?.aborted) return false;
                const file = await this.destination(format);
                if (!file || signal?.aborted) return false;
                // Native Save dialog confirmation is the sole authority to replace a destination.
                return await saveCaptureExport(
                    file,
                    streamCaptureReport(
                        this.store,
                        format,
                        scope,
                        pin.through,
                        () => {
                            if (signal?.aborted) throw new CaptureExportCancelled();
                        },
                        'atomic-file',
                    ),
                    true,
                    signal,
                );
            } catch (error) {
                if (error instanceof CaptureExportCancelled) return false;
                throw error;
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
            for (const [id, job] of this.attempts) if (!job.done) this.attempts.delete(id);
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
