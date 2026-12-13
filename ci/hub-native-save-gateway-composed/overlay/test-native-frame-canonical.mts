import assert from 'node:assert/strict';
import test from 'node:test';
import { base64Bytes, bytesBase64, CAPTURE_STORAGE } from '../../shared/capture-store';

test('raw frame decoding round-trips empty, all byte values and maximum-size frames', () => {
    for (const size of [0, 1, 2, 3, 255, 256, CAPTURE_STORAGE.frameBytes - 1, CAPTURE_STORAGE.frameBytes]) {
        const bytes = Uint8Array.from({ length: size }, (_, i) => i & 255);
        assert.deepEqual(base64Bytes(bytesBase64(bytes)), bytes);
    }
});

test('raw frame decoding refuses every noncanonical unused sextet for both padding forms', () => {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    for (let i = 0; i < alphabet.length; i++) {
        for (const [text, significantBits] of [
            ['A' + alphabet[i] + '==', 15],
            ['AA' + alphabet[i] + '=', 3],
        ] as const) {
            if ((i & significantBits) === 0) assert.equal(bytesBase64(base64Bytes(text)), text);
            else assert.throws(() => base64Bytes(text), /Noncanonical stored raw encoding/);
        }
    }
});

test('raw frame decoding still refuses invalid grammar and oversized evidence', () => {
    for (const input of ['A', 'AAAA\n', 'AA AA', 'A===', '--__', 'QQ=', 'QQ===', 'A'.repeat(CAPTURE_STORAGE.frameBytes * 4)]) {
        assert.throws(() => base64Bytes(input), /Invalid stored raw byte encoding/);
    }
});

test('encoded-length ceiling does not admit one or two extra decoded bytes', () => {
    for (const extra of [1, 2]) {
        const oversized = Buffer.alloc(CAPTURE_STORAGE.frameBytes + extra).toString('base64');
        assert.equal(oversized.length, Math.ceil(CAPTURE_STORAGE.frameBytes / 3) * 4);
        assert.throws(() => base64Bytes(oversized), /bounded frame budget/);
    }
});
