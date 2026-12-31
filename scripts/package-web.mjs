import assert from 'node:assert/strict';
import { unzipSync, zipSync } from 'fflate';
import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const { version } = JSON.parse(await readFile('package.json', 'utf8'));
const contents = {};
async function collect(directory, prefix = '') {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
        const relative = prefix + entry.name;
        if (entry.isDirectory()) await collect(path.join(directory, entry.name), relative + '/');
        else if (entry.isFile())
            contents[relative] = await readFile(path.join(directory, entry.name));
    }
}
await collect('dist-site');
await mkdir('release', { recursive: true });
const destination = `release/Diagnostic-Hub-Web-${version}.zip`;
if (process.env.HUB_OWNED_WEB_BUILD === '1') {
    const archive = await readFile(path.join('validation/stock-web', path.basename(destination)));
    const decoded = unzipSync(archive);
    assert.deepEqual(Object.keys(decoded).sort(), Object.keys(contents).sort());
    for (const [name, bytes] of Object.entries(contents))
        assert.deepEqual(Buffer.from(decoded[name]), bytes);
    await writeFile(destination, archive, { flag: 'wx' });
} else await writeFile(destination, zipSync(contents));
console.log(`Portable website: ${destination}`);
