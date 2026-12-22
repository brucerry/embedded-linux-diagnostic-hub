import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { CaptureRepository } from '../../shared/capture-store';

const pageLimit = 10;
const recordLimit = 128;
const pageBudget = 32;
const byteBudget = 4 * 1024 * 1024;

/** Bounded complete inventory of a quiescent, owned test catalog; no data is emitted. */
export async function witnessNativeCatalog(repo: Pick<CaptureRepository, 'page'>) {
    const digest = createHash('sha256');
    const ids = new Set<string>();
    let cursor = 0, rows = 0, bytes = 0;
    for (let pageNumber = 1; pageNumber <= pageBudget; pageNumber++) {
        const page = await repo.page(cursor, pageLimit);
        assert.ok(Array.isArray(page.records) && page.records.length <= pageLimit);
        let last = cursor;
        for (const record of page.records) {
            assert.ok(Number.isSafeInteger(record.sequence) && record.sequence > last, 'Catalog sequence did not advance.');
            assert.match(record.id, /^[a-f0-9-]{36}$/);
            assert.ok(!ids.has(record.id), 'Catalog row reappeared across pages.');
            ids.add(record.id);
            assert.ok(++rows <= recordLimit, 'Catalog exceeded its diagnostic record bound.');
            const encoded = JSON.stringify(record);
            bytes += Buffer.byteLength(encoded) + 1;
            assert.ok(bytes <= byteBudget, 'Catalog exceeded its diagnostic byte bound.');
            digest.update(encoded);
            digest.update('\n');
            last = record.sequence;
        }
        if (page.next === null)
            return Object.freeze({ sha256: digest.digest('hex'), rows, pages: pageNumber });
        assert.ok(last > cursor && page.next === last, 'Catalog did not provide the exact advancing cursor.');
        cursor = last;
    }
    throw Error('Catalog did not terminate within its diagnostic page bound.');
}
