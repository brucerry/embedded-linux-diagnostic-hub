import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { readFile, readdir } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import type { RequestListener } from 'node:http';
import { openWebArchiveBytes } from '../scripts/lib/inner-archive-inspection.mjs';
const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const prefix = '/staged/diagnostic-hub/';

export async function serveArchive(file: string, expected: string, controller?: RequestListener) {
    const zip = await readFile(file);
    const archive = { name: path.basename(file), bytes: zip.length, sha256: hash(zip) };
    assert.equal(archive.sha256, expected);
    const directory = path.resolve('dist-site');
    const entries = await readdir(directory, { recursive: true, withFileTypes: true });
    const payload = [];
    for (const entry of entries) {
        if (entry.isDirectory()) continue;
        assert.ok(entry.isFile());
        const full = path.join(entry.parentPath, entry.name);
        const data = await readFile(full);
        payload.push({
            path: path.relative(directory, full).split(path.sep).join('/'),
            bytes: data.length,
            sha256: hash(data),
        });
    }
    payload.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    const members = new Set(payload.map((entry) => entry.path));
    const contents = openWebArchiveBytes(zip, { archive, payload });
    const mime: Record<string, string> = {
        '.html': 'text/html',
        '.js': 'text/javascript',
        '.css': 'text/css',
        '.svg': 'image/svg+xml',
        '.png': 'image/png',
    };
    const serve: RequestListener = (request, response) => {
        if (controller && request.url?.startsWith('/controller/'))
            return controller(request, response);
        const url = new URL(request.url ?? '/', 'http://127.0.0.1');
        const name = url.pathname.startsWith(prefix)
            ? decodeURIComponent(url.pathname.slice(prefix.length)) || 'index.html'
            : '';
        if (!members.has(name)) {
            response.writeHead(404).end();
            return;
        }
        response
            .writeHead(200, {
                'Content-Type': mime[path.extname(name)] ?? 'application/octet-stream',
            })
            .end(contents.read(name));
    };
    const site = createServer(serve);
    site.listen(0, '127.0.0.1');
    await once(site, 'listening', { signal: AbortSignal.timeout(5000) });
    const origin = 'http://127.0.0.1:' + (site.address() as AddressInfo).port;
    return {
        archive,
        origin,
        siteURL: origin + prefix,
        async close() {
            try {
                await new Promise<void>((resolve, reject) => {
                    site.close((error) => (error ? reject(error) : resolve()));
                    site.closeAllConnections();
                });
            } finally {
                contents.releaseBytes();
            }
        },
    };
}
