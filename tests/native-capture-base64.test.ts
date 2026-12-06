import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeNativeJournalBytes } from '../electron/capture-store';
import {
    base64Bytes,
    bytesBase64,
    CAPTURE_STORAGE,
    CaptureStorageError,
} from '../shared/capture-store';

test('native journal fast decoder agrees with portable decoder and owns exact-sized bytes', () => {
    for (const n of [
        0,
        1,
        2,
        3,
        4,
        7,
        257,
        CAPTURE_STORAGE.frameBytes - 2,
        CAPTURE_STORAGE.frameBytes - 1,
        CAPTURE_STORAGE.frameBytes,
    ]) {
        const bytes = Uint8Array.from({ length: n }, (_, i) => (31 * i + n) % 256);
        const encoded = bytesBase64(bytes);
        const decoded = decodeNativeJournalBytes(encoded);
        assert.deepEqual(decoded, base64Bytes(encoded));
        assert.deepEqual(decoded, bytes);
        assert.equal(decoded.byteOffset, 0);
        assert.equal(decoded.buffer.byteLength, n);
    }
    for (const value of [
        null,
        10,
        'AA',
        'AB==',
        'AAB=',
        'AAAA\n',
        'AA--',
        'AA==AAAA',
        'AAAA\0',
        '==AA',
        Buffer.alloc(CAPTURE_STORAGE.frameBytes + 1).toString('base64'),
        Buffer.alloc(CAPTURE_STORAGE.frameBytes + 5).toString('base64'),
    ]) {
        assert.throws(
            () => decodeNativeJournalBytes(value),
            (e: unknown) => e instanceof CaptureStorageError && e.code === 'integrity',
        );
    }
});
