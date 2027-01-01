/** Historical test inputs only. Never import or execute retained application source. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { retainedPageReader } from './memory-product-e5-page';
import { decodeHistoricalProductSources } from './memory-product-96a-sources';

const supplemental = new Set([
    'gateway/server.ts',
    'src/services/GatewayClient.ts',
    'electron/automation-activity.ts',
    'electron/capture-host.ts',
    'electron/capture-store.ts',
    'src/features/automation/capture/indexeddb-store.ts',
]);
const retainedMain = 'electron/main.ts';
const retainedMainSHA = 'db6c3bbc4d16df23f2abb35b90684d73123217d0e9fc91a053170b41a0e208a5';
// Inert copies from d883ccc7; each matches the existing e5 source pin.
const retainedSSH = [
    [
        'backend/ssh/monitor.ts',
        'memory-product-d883-monitor.txt',
        '668d48ff0a8e817a3f419b5b8916059dafe6699abadb227985a24c38aec8aaac',
        3161,
    ],
    [
        'backend/ssh/session.ts',
        'memory-product-d883-session.txt',
        '8cae1798cf782af8e6afe95c111d8dd177f69d525bacdd09df70c62b9460520f',
        34921,
    ],
    [
        'backend/ssh/stream-host.ts',
        'memory-product-d883-stream-host.txt',
        '224f9914811347f2b01de205b7c8d2664fdb5596a2524a38047109d1f7043e5c',
        12503,
    ],
    [
        'electron/connection-attempts.ts',
        'memory-product-d883-connection-attempts.txt',
        '5a32f0a7d165c02e7ca6177838addb37820115d25d4e59340d90163f02e7baa7',
        5811,
    ],
    [
        'src/features/automation/capture/ssh-stream-client.ts',
        'memory-product-d883-ssh-stream-client.txt',
        'a1b81822296844c8ae3abe5a97a486ff5eb5d9ad53f6520594f6d9ecf15599a3',
        6181,
    ],
] as const;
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
        for (const [name, fixture, hash, length] of retainedSSH) {
            if (file !== path.join(root, name)) continue;
            const bytes = await fs.readFile(new URL('./' + fixture, import.meta.url));
            assert.equal(bytes.length, length);
            assert.equal(createHash('sha256').update(bytes).digest('hex'), hash);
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
