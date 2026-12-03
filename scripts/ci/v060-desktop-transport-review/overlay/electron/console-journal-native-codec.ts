import { Buffer } from 'node:buffer';
import * as zlib from 'node:zlib';
import { CAPTURE_STORAGE, CaptureStorageError, frameCrc } from '../shared/capture-store';
import type { ConsoleReadCodec } from '../shared/console-journal';

export function encodeNativeJournalBytes(bytes: Uint8Array): string {
    if (bytes.length > CAPTURE_STORAGE.frameBytes)
        throw new CaptureStorageError(
            'backlog',
            'Raw byte encoder exceeded its bounded frame budget.',
        );
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
}

export const nativeJournalCodec: ConsoleReadCodec = {
    decode(value) {
        if (
            typeof value !== 'string' ||
            value.length > Math.ceil(CAPTURE_STORAGE.frameBytes / 3) * 4 ||
            !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)
        )
            throw new CaptureStorageError('integrity', 'Invalid stored raw byte encoding.');
        const bytes = Buffer.from(value, 'base64');
        if (encodeNativeJournalBytes(bytes) !== value)
            throw new CaptureStorageError('integrity', 'Noncanonical stored raw encoding.');
        return bytes;
    },
    crc(bytes) {
        return typeof zlib.crc32 === 'function' ?
            zlib.crc32(bytes).toString(16).padStart(8, '0') :
            frameCrc(bytes);
    },
};
