import type { NativeCaptureStore } from './capture-store';
import type { CaptureReportFormat, CaptureReportScope } from '../shared/capture-report';
import type { CaptureRpcRequest } from '../shared/capture-rpc';
import { CaptureStorageError } from '../shared/capture-store';
import { NativeExportOwnership } from './native-export-ownership.mjs';
import { cancellableNativeExport } from './cancellable-capture-export';

type Terminal = 'saved' | 'dismissed' | 'cancelled';

/** Export owner identity is from the trusted handler, not the renderer payload. */
export function createOwnedExportEndpoint(
    store: NativeCaptureStore,
    trustedDestination: (format: CaptureReportFormat) => Promise<string | null>,
    dispatch: (request: unknown) => unknown,
) {
    const ownerOperations = new WeakMap<object, Map<string, string>>();
    const ownership = new NativeExportOwnership();
    return {
        dispatch,
        async begin(owner: object, id: string, request: CaptureRpcRequest) {
            const map = ownerOperations.get(owner) ?? new Map<string, string>();
            if (map.has(id)) throw new CaptureStorageError('busy', 'Export is already active.');
            const format = request.format as CaptureReportFormat,
                scope = request.scope as CaptureReportScope;
            const job = ownership.start(owner, (signal: AbortSignal) =>
                cancellableNativeExport(
                    store,
                    () => trustedDestination(format),
                    format,
                    scope,
                    signal,
                ),
            );
            map.set(id, job.handle);
            ownerOperations.set(owner, map);
            try {
                return (await job.completion) as Terminal;
            } finally {
                map.delete(id);
            }
        },
        async cancel(owner: object, id: string): Promise<Terminal | 'not-active'> {
            const handle = ownerOperations.get(owner)?.get(id);
            return handle ? await ownership.cancel(owner, handle) : 'not-active';
        },
        async retire(owner: object) {
            const settled = await ownership.retire(owner);
            ownerOperations.delete(owner);
            return settled;
        },
    };
}
