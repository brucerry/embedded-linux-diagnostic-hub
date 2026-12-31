import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Sample } from './shipping-processes.mts';
import { stagedAssetHash } from './staged-workload';
import type { ProcessRow } from './memory-resource-processes';

function output(command: string, args: string[]) {
    return execFileSync(command, args, {
        encoding: 'utf8',
        windowsHide: true,
        timeout: 12000,
        maxBuffer: 524288,
        stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
}

async function binaryPaths(samples: Sample[]) {
    const images = new Map<number, string>();
    const ids = samples.map((row) => row.pid);
    for (const id of ids) assert.ok(Number.isSafeInteger(id) && id > 1);
    if (process.platform === 'win32') {
        const result = JSON.parse(
            output('powershell.exe', [
                '-NoProfile',
                '-NonInteractive',
                '-Command',
                '$ErrorActionPreference="Stop";$v=@(Get-Process -Id ' +
                    ids.join(',') +
                    ' | Select-Object Id,Path);ConvertTo-Json -InputObject $v -Compress',
            ]),
        );
        assert.equal(result.length, ids.length);
        for (const { Id, Path } of result) images.set(Id, Path);
    } else
        for (const id of ids) {
            if (process.platform === 'linux') {
                const file = '/proc/' + id + '/exe';
                try {
                    images.set(id, await fs.readlink(file));
                } catch (error) {
                    // Chromium can mark its own sandboxed descendants non-dumpable. The hosted
                    // test runner reads just their executable link, never memory or environment.
                    assert.equal((error as NodeJS.ErrnoException).code, 'EACCES');
                    assert.equal(process.env.GITHUB_ACTIONS, 'true');
                    images.set(id, output('sudo', ['-n', '/usr/bin/readlink', file]));
                }
            } else {
                assert.equal(process.platform, 'darwin');
                images.set(id, output('/bin/ps', ['-ww', '-p', String(id), '-o', 'comm=']));
            }
        }
    return images;
}

export async function runtimeBinaries(samples: Sample[], read: () => Promise<ProcessRow[]>) {
    const images = await binaryPaths(samples);
    const cache = new Map<string, Awaited<ReturnType<typeof stagedAssetHash>>>();
    const records = [];
    for (const { role, pid, created } of samples) {
        const file = images.get(pid);
        assert.ok(file && path.isAbsolute(file), 'Missing actual image for ' + role);
        const name = await fs.realpath(file);
        if (!cache.has(name)) cache.set(name, await stagedAssetHash(name));
        records.push({ pid, created, role, path: name, ...cache.get(name)! });
    }
    const after = await read();
    for (const { pid, created } of samples)
        assert.ok(
            after.some((row) => row.pid === pid && row.created === created),
            'PID retired during executable identification.',
        );
    return records;
}
