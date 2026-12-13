import { captureScope, type CaptureScope } from './capture-query';
import type { CaptureReportFormat } from './capture-report';
import { CaptureStorageError } from './capture-store';
export type NativeCaptureExportRequest =
    | { op: 'start'; id: number; format: CaptureReportFormat; scope: CaptureScope }
    | { op: 'cancel'; id: number };
const invalid = () => new CaptureStorageError('invalid', 'Invalid native capture export request.');
/** Renderer cannot select a path; destination selection remains in native main. */
export function parseNativeCaptureExportRequest(input: unknown): NativeCaptureExportRequest {
    if (
        !input ||
        typeof input !== 'object' ||
        ![Object.prototype, null].includes(Object.getPrototypeOf(input))
    )
        throw invalid();
    const fields = Object.getOwnPropertyDescriptors(input);
    const keys = Reflect.ownKeys(fields);
    if (keys.some((k) => typeof k !== 'string' || !Object.hasOwn(fields[k], 'value')))
        throw invalid();
    const op = fields.op?.value,
        id = fields.id?.value;
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1 || id > 0x7fffffff)
        throw invalid();
    if (op === 'cancel' && keys.length === 2) return { op, id };
    const format = fields.format?.value;
    if (
        op !== 'start' ||
        keys.length !== 4 ||
        !Object.hasOwn(fields, 'scope') ||
        !['json', 'csv', 'markdown', 'text'].includes(format)
    )
        throw invalid();
    return { op, id, format, scope: captureScope(fields.scope.value) };
}

export type NativeCaptureExportReply =
    | { ok: true; value: 'saved' | 'dismissed' | 'cancelled' }
    | { ok: false; error: { code: 'cleanup' | 'rejected'; message: string } };
export type NativeCaptureExportTransport = (
    request: NativeCaptureExportRequest,
) => Promise<NativeCaptureExportReply>;
