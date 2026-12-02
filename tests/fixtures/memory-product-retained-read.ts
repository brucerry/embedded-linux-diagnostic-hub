/** Historical test inputs only. Never import or execute retained application source. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { retainedPageReader } from './memory-product-e5-page';
import { decodeHistoricalProductSources } from './memory-product-96a-sources';

const supplemental = new Set(['gateway/server.ts', 'src/services/GatewayClient.ts']);
const retainedMain = 'electron/main.ts';
const retainedMainSHA = 'db6c3bbc4d16df23f2abb35b90684d73123217d0e9fc91a053170b41a0e208a5';
let archive: Promise<Map<string, string>> | undefined;

export function retainedTestSourceReader(root: string, realm: 'e5' | 'e9') {
    const actual = retainedPageReader(root);
    return async (file: string): Promise<Buffer> => {
        if (realm === 'e5' && file === path.join(root, retainedMain)) {
            const bytes = await fs.readFile(
                new URL('./memory-product-e5-main.txt', import.meta.url),
            );
            assert.equal(bytes.length, 40992);
            assert.equal(createHash('sha256').update(bytes).digest('hex'), retainedMainSHA);
            return bytes;
        }
        for (const name of supplemental) {
            if (file !== path.join(root, name)) continue;
            archive ??= fs
                .readFile(new URL('./memory-product-96a-sources.blobs.gz', import.meta.url))
                .then(decodeHistoricalProductSources);
            const content = (await archive).get(name);
            assert.ok(content, 'Expected retained product source.');
            return Buffer.from(content);
        }
        return actual(file);
    };
}
