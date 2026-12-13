import { captureRpcRequest, type CaptureRpcRequest } from './capture-rpc';
import { CaptureStorageError } from './capture-store';

export function ownedExportRequest(
    input: unknown,
):
    | { operationId: string; action: 'start'; operation: CaptureRpcRequest }
    | { operationId: string; action: 'cancel' } {
    if (!input || typeof input !== 'object' || Array.isArray(input))
        throw new CaptureStorageError('invalid', 'Invalid owned export request.');
    const request = input as Record<string, unknown>;
    if (request.op !== 'export-start-owned' && request.op !== 'export-cancel-owned')
        throw new CaptureStorageError('invalid', 'Invalid owned export request.');
    const fields =
        request.op === 'export-start-owned'
            ? ['op', 'operationId', 'format', 'scope']
            : ['op', 'operationId'];
    const keys = Object.keys(request);
    if (
        keys.length !== fields.length ||
        !fields.every((key) => Object.hasOwn(request, key)) ||
        !keys.every((key) => fields.includes(key)) ||
        typeof request.operationId !== 'string' ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
            request.operationId,
        )
    )
        throw new CaptureStorageError('invalid', 'Invalid owned export request.');
    if (request.op === 'export-cancel-owned')
        return { operationId: request.operationId, action: 'cancel' };
    return {
        operationId: request.operationId,
        action: 'start',
        operation: captureRpcRequest({
            op: 'export',
            format: request.format,
            scope: request.scope,
        }),
    };
}
