import { zipSync } from 'fflate';
import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const { version } = JSON.parse(await readFile('package.json', 'utf8'));
const contents = Object.create(null);
// ZIP stores a local wall time, not a timestamp with a time-zone offset.
const archiveTime = new Date(2000, 0, 1, 12, 0, 0);
async function collect(directory, prefix = '') {
    const entries = await readdir(directory, { withFileTypes: true });
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
        const relative = prefix + entry.name;
        if (entry.isDirectory()) await collect(path.join(directory, entry.name), relative + '/');
        else if (entry.isFile())
            contents[relative] = await readFile(path.join(directory, entry.name));
    }
}
await collect('dist-site');
await mkdir('release', { recursive: true });
const destination = `release/Diagnostic-Hub-Web-${version}.zip`;
await writeFile(destination, zipSync(contents, { mtime: archiveTime }));
console.log(`Portable website: ${destination}`);
