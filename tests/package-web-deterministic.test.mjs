import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { unzipSync, zipSync } from 'fflate';
import { deterministicWebZip } from '../scripts/lib/deterministic-web-zip.mjs';

const script = fileURLToPath(new URL('../scripts/package-web.mjs', import.meta.url));
const members = [
    ['index.html', Buffer.from('<!doctype html><title>Fixture</title>')],
    ['assets/z.js', Buffer.from('export const z = 1;')],
    ['assets/a.js', Buffer.from('export const a = 2;')],
    ['nested/images/sample.bin', Buffer.from([0, 1, 255])],
    ['nested/readme.txt', Buffer.from('Fixture content')],
    ['nested-before-slash.txt', Buffer.from('Exercise full-path ordering')],
];
const byPath = ([a], [b]) => (a < b ? -1 : a > b ? 1 : 0);

test('portable Web ZIP is identical across time zones and creation order', async () => {
    const scratch = await mkdtemp(path.join(os.tmpdir(), 'hub-web-zip-test-'));
    try {
        let reference;
        const variants = [
            ['UTC', members],
            ['Asia/Taipei', [...members].reverse()],
            ['America/Los_Angeles', [members[2], members[3], members[4], members[1], members[0], members[5]]],
        ];
        for (const [index, [timezone, files]] of variants.entries()) {
            const cwd = path.join(scratch, String(index));
            await mkdir(cwd);
            await writeFile(path.join(cwd, 'package.json'), '{"version":"0.0.0"}');
            for (const [name, bytes] of files) {
                const target = path.join(cwd, 'dist-site', name);
                await mkdir(path.dirname(target), { recursive: true });
                await writeFile(target, bytes);
            }
            execFileSync(process.execPath, [script], {
                cwd,
                env: { ...process.env, TZ: timezone },
                stdio: 'pipe',
                timeout: 10000,
            });
            const bytes = await readFile(path.join(cwd, 'release', 'Diagnostic-Hub-Web-0.0.0.zip'));
            const actual = Object.entries(unzipSync(bytes)).map(([name, value]) => [
                name,
                Buffer.from(value),
            ]);
            assert.deepEqual(actual, [...members].sort(byPath));
            const inputInReverseOrder = Object.fromEntries([...members].reverse());
            assert.deepEqual(bytes, Buffer.from(deterministicWebZip(inputInReverseOrder, zipSync)));
            if (reference) assert.deepEqual(bytes, reference, 'portable ZIP bytes diverged');
            else reference = bytes;
        }
    } finally {
        await rm(scratch, { recursive: true, force: true });
    }
});
