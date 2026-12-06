import test from 'node:test';
import assert from 'node:assert/strict';
import { base64Bytes, CAPTURE_STORAGE } from '../shared/capture-store';
import { parseResultsCsv, reportBase64Bytes } from './fixtures/memory-product-results-ui';
import { parseOriginalResultsCsv } from './fixtures/memory-product-csv-reference';

test('fast strict CSV has the same acceptance and exact cells as the original parser', () => {
    const alphabet = ['a', ',', '"', '\r', '\n', '聲'];
    const verdict = (parse: (s: string) => string[][], s: string) => {
        try { return { rows: parse(s) }; } catch { return { refused: true }; }
    };
    function check(s: string, left: number) {
        assert.deepEqual(verdict(parseResultsCsv, s), verdict(parseOriginalResultsCsv, s));
        if (left) for (const c of alphabet) check(s + c, left - 1);
    }
    check('', 5);
    const long = 'x'.repeat(65536);
    for (const s of [long, '"' + long + '""quoted\r\n聲",', '"' + long, long + '"', long + '\r']) {
        assert.deepEqual(verdict(parseResultsCsv, s), verdict(parseOriginalResultsCsv, s));
    }
});
test('Node base64 preserves exact bytes and rejects noncanonical inputs and over-budget frames', () => {
    const verdict = (decode: (s: string) => Uint8Array, s: string) => {
        try { return { bytes: Buffer.from(decode(s)).toString('hex') }; } catch { return { refused: true }; }
    };
    const frame = CAPTURE_STORAGE.frameBytes;
    for (const s of ['', 'AA==', 'AAA=', 'AB==', 'AAB=', 'A', 'AA', 'AA==', 'AA==\n', 'AA-_',
        '/w==', '////', '聲', ...[1, 2, 3, frame - 1, frame, frame + 1].map(n=>Buffer.alloc(n, 251).toString('base64'))]) {
        assert.deepEqual(verdict(reportBase64Bytes, s), verdict(base64Bytes, s));
    }
});
