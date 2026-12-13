import type { CaptureReportFormat, CaptureReportScope } from './capture-report';
import type { CaptureRpcReply, CaptureRpcRequest, CaptureRpcTransport } from './capture-rpc';
import { CaptureStorageError, storageError } from './capture-store';

export type NativeExportTerminal = 'saved' | 'dismissed' | 'cancelled';
export type NativeExportCancelResult = NativeExportTerminal | 'not-active';

export function beginOwnedNativeExport(
    bridge: CaptureRpcTransport,
    format: CaptureReportFormat,
    scope: CaptureReportScope,
    operationId: () => string = () => globalThis.crypto.randomUUID(),
) {
    const id = operationId();
    const invoke = async (
        request: CaptureRpcRequest,
        allowInactive: boolean,
    ): Promise<NativeExportCancelResult> => {
        const reply: CaptureRpcReply = await bridge(request);
        if (!reply.ok)
            throw storageError(
                new CaptureStorageError(
                    reply.error.code as CaptureStorageError['code'],
                    reply.error.message,
                ),
            );
        if (
            reply.value === 'saved' ||
            reply.value === 'dismissed' ||
            reply.value === 'cancelled' ||
            (allowInactive && reply.value === 'not-active')
        )
            return reply.value;
        throw new CaptureStorageError('integrity', 'Unknown native export result.');
    };
    // A cancel call uses the exact same nonce; it cannot supply a destination, scope, or owner.
    const completed = invoke(
        { op: 'export-start-owned', operationId: id, format, scope },
        false,
    ) as Promise<NativeExportTerminal>;
    let pending: Promise<NativeExportCancelResult> | undefined;
    let reported = false;
    void completed
        .finally(() => {
            reported = true;
        })
        .catch(() => {});
    return {
        completed,
        cancel() {
            if (reported) return Promise.resolve<NativeExportCancelResult>('not-active');
            if (pending) return pending;
            const attempt = invoke({ op: 'export-cancel-owned', operationId: id }, true);
            pending = attempt;
            void attempt
                .finally(() => {
                    if (pending === attempt) pending = undefined;
                })
                .catch(() => {});
            return attempt;
        },
    };
}
