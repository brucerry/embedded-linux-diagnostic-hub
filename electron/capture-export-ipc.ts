import type { CaptureRpcRequest } from '../shared/capture-rpc';
import { ownedExportRequest } from '../shared/capture-export-request';
import { trustedFrameReadyHandler } from './trusted-ipc';

type StoreEndpoint = {
    dispatch(request: unknown): unknown;
    begin(owner: object, operationId: string, request: CaptureRpcRequest): unknown;
    cancel(owner: object, operationId: string): unknown;
};
type WindowProvider = Parameters<typeof trustedFrameReadyHandler<StoreEndpoint>>[0];

export function exportReadyHandler(
    window: WindowProvider,
    url: string,
    current: () => { epoch: number; owner: object },
    ready: () => Promise<StoreEndpoint>,
) {
    return trustedFrameReadyHandler(
        window,
        url,
        () => current().epoch,
        ready,
        (host, input) => {
            if (!input || typeof input !== 'object' || Array.isArray(input))
                return host.dispatch(input);
            const request = input as Record<string, unknown>;
            if (request.op !== 'export-start-owned' && request.op !== 'export-cancel-owned')
                return host.dispatch(input);
            const parsed = ownedExportRequest(request),
                owner = current().owner;
            if (parsed.action === 'cancel') return host.cancel(owner, parsed.operationId);
            return host.begin(owner, parsed.operationId, parsed.operation);
        },
    );
}
