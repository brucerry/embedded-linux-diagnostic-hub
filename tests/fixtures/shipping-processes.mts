import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { setTimeout as wait } from 'node:timers/promises';
import { ProcessSampler, type ProcessRow } from './memory-resource-processes';
import { validateProcessSample } from '../../scripts/lib/memory-assessment.mjs';
import { stagedAssetHash } from './staged-workload';
import type { QualificationDriver } from './memory-resource-core';

export type Sample = Awaited<ReturnType<QualificationDriver['sampleProcesses']>>[number];
export type Mode = 'normal' | 'forced';

// Windows retains the creating PID after the parent exits. A pre-existing
// process can point at a *later* unrelated instance of that PID. In both
// observers we snapshot before spawning the first owned root. Break only
// the impossible edge, never remove a process or forget a tracked instance.
export function windowsAncestry(before: ProcessRow[]) {
    const initial = new Map(before.map((row) => [row.pid, { ...row }]));
    assert.equal(initial.size, before.length, 'Ambiguous Windows process baseline.');
    const instant = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{7}Z$/;
    return (rows: ProcessRow[]) => {
        const live = new Map(rows.map((row) => [row.pid, row]));
        assert.equal(live.size, rows.length, 'Ambiguous Windows process snapshot.');
        return rows.map((row) => {
            const previous = initial.get(row.pid);
            const parent = live.get(row.parent);
            if (
                previous &&
                parent &&
                row.pid !== row.parent &&
                previous.created === row.created &&
                previous.parent === row.parent &&
                initial.get(row.parent)?.created !== parent.created &&
                instant.test(row.created) &&
                instant.test(parent.created) &&
                row.created < parent.created
            )
                return { ...row, parent: 0 };
            return row;
        });
    };
}

// Reuse one bounded read-only CIM projection on Windows. Starting another shell every
// quarter second obscures the application being measured and perturbs its working set.
export async function processTable() {
    if (process.platform === 'linux') {
        assert.equal(process.arch, 'x64');
        return {
            read: async () => {
                // Native procfs fields, including the kernel start time in ticks. The hosted
                // x86-64 Linux page size is 4096 bytes. No shell processes or command text needed.
                const rows: ProcessRow[] = [];
                for (const name of readdirSync('/proc')) {
                    if (!/^\d+$/.test(name)) continue;
                    try {
                        const raw = readFileSync('/proc/' + name + '/stat', 'utf8');
                        const fields = raw.slice(raw.lastIndexOf(')') + 2).split(' ');
                        if (['Z', 'X', 'x'].includes(fields[0])) continue;
                        rows.push({
                            pid: Number(name),
                            parent: Number(fields[1]),
                            created: fields[19],
                            rssBytes: Number(fields[21]) * 4096,
                        });
                    } catch (error) {
                        if (
                            !['ENOENT', 'ESRCH'].includes(
                                (error as NodeJS.ErrnoException).code ?? '',
                            )
                        )
                            throw error;
                    }
                }
                return rows;
            },
            close: async () => {},
        };
    }
    const mac = process.platform === 'darwin';
    assert.ok(mac || process.platform === 'win32');
    const script = String.raw`
$ErrorActionPreference="Stop"
while ($null -ne [Console]::ReadLine()) {
  $rows = @(Get-CimInstance -ClassName Win32_Process -Property ProcessId,ParentProcessId,CreationDate,WorkingSetSize | ForEach-Object {
    if ($_.CreationDate) {
      [pscustomobject]@{pid=[int]$_.ProcessId; parent=[int]$_.ParentProcessId; created=$_.CreationDate.ToUniversalTime().ToString('o'); rssBytes=[long]$_.WorkingSetSize}
    }
  })
  [Console]::WriteLine((ConvertTo-Json -InputObject $rows -Compress))
}`;
    const child = spawn(
        mac ? process.env.HUB_MACOS_SAMPLER! : 'powershell.exe',
        mac ? [] : ['-NoProfile', '-NonInteractive', '-Command', script],
        {
            windowsHide: true,
            stdio: ['pipe', 'pipe', 'ignore'],
        },
    );
    const exit = once(child, 'close');
    void exit.catch(() => {});
    const lines = createInterface({ input: child.stdout, crlfDelay: Infinity })[
        Symbol.asyncIterator
    ]();
    let current: Promise<ProcessRow[]> | undefined;
    async function sample() {
        child.stdin.write('sample\n');
        const data = await Promise.race([lines.next(), wait(10000, null, { ref: false })]);
        assert.ok(data && !data.done && data.value.length < 4194304);
        const records: ProcessRow[] = JSON.parse(data.value);
        assert.ok(Array.isArray(records) && records.length > 1);
        return records;
    }
    const read = () =>
        (current ??= sample().finally(() => {
            current = undefined;
        }));
    let projection: ReturnType<typeof windowsAncestry> | undefined;
    try {
        const before = await read();
        if (!mac) projection = windowsAncestry(before);
    } catch (error) {
        child.stdin.end();
        throw error;
    }
    let observedReuse = false;
    return {
        read: async () => {
            const rows = await read();
            if (!projection) return rows;
            const values = projection(rows);
            if (!observedReuse && values.some((r, i) => r !== rows[i])) {
                observedReuse = true;
                console.log('Observed a pre-launch Windows process with a reused parent PID.');
            }
            return values;
        },
        close: async () => {
            child.stdin.end();
            assert.deepEqual(await Promise.race([exit, wait(8000, null, { ref: false })]), [
                0,
                null,
            ]);
        },
    };
}

export async function monitorPids(
    roots: number[],
    read: () => Promise<ProcessRow[]>,
    sampled: boolean,
) {
    assert.equal(new Set(roots).size, roots.length);
    assert.ok(roots.every((pid) => Number.isSafeInteger(pid) && pid > 1));
    const monitor = new ProcessSampler(roots, read);
    let open = true,
        collect = sampled;
    const peaks = new Map<string, number>();
    let samples = 0,
        first = 0,
        last = 0,
        maxGap = 0;
    let current: ReturnType<typeof monitor.sample> | undefined, failure: unknown;
    const take = async () => {
        if (failure) throw failure;
        const rows = await monitor.sample();
        const now = performance.now();
        if (!samples) first = now;
        else maxGap = Math.max(maxGap, now - last);
        last = now;
        samples++;
        for (const row of rows)
            if (row.state === 'running' && row.rssBytes !== null) {
                const k = row.pid + '/' + row.created;
                peaks.set(k, Math.max(peaks.get(k) ?? 0, row.rssBytes));
            }
        return rows;
    };
    const inspect = () =>
        (current ??= take().finally(() => {
            current = undefined;
        }));
    await inspect();
    const loop = (async () => {
        // Measure each cadence from the prior sampling start, including the
        // time spent reading CIM/libproc. Never queue a concurrent or catch-up read.
        while (open) {
            const began = performance.now();
            if (collect) await inspect();
            await wait(Math.max(1, 250 - (performance.now() - began)));
        }
    })().catch((e) => {
        failure = e;
    });
    return {
        inspect,
        shutdown() {
            collect = true;
        },
        async join() {
            try {
                const deadline = performance.now() + 15000;
                let result;
                for (;;) {
                    result = await inspect();
                    if (result.every((p) => p.state === 'terminated')) break;
                    assert.ok(
                        performance.now() < deadline,
                        'An owned process was still running after normal exit.',
                    );
                    await wait(200);
                }
                await monitor.assertExited();
                if (failure) throw failure;
                return {
                    roots,
                    sampled,
                    samples,
                    first,
                    last,
                    maxGap,
                    history: result.map(({ pid, created, state }) => ({
                        pid,
                        created,
                        state,
                        peakRssBytes: peaks.get(pid + '/' + created) ?? null,
                    })),
                };
            } finally {
                open = false;
                await loop;
            }
        },
    };
}

export function nodeMemory(
    pid: number,
    created: string,
    role: string,
    metrics: NodeJS.MemoryUsage,
    rssBytes: number,
) {
    const embedded = role === 'electron-main';
    if (embedded)
        assert.equal(
            metrics.arrayBuffers,
            0,
            'The embedded allocator now exposes accounting. Reassess its raw counters.',
        );
    const value = {
        pid,
        created,
        role,
        state: 'running' as const,
        rssBytes,
        heapUsedBytes: metrics.heapUsed,
        externalBytes: metrics.external,
        arrayBuffersBytes: embedded ? null : metrics.arrayBuffers,
        unsupported: embedded
            ? [
                  'Embedded Node does not track ArrayBuffers. External allocation bytes and RSS are observed.',
              ]
            : [],
    };
    validateProcessSample(value);
    assert.ok(rssBytes > 0 && value.heapUsedBytes > 0);
    return value;
}

export async function linuxRole(pid: number, engine: string, root: number) {
    const line = (await fs.readFile('/proc/' + pid + '/cmdline', 'utf8'))
        .split('\0')
        .filter(Boolean);
    assert.ok(line.length && line.join('').length < 262144);
    const bin = path.basename(line[0]);
    const type = line.join(' ').match(/(?:^|\s)--type=([a-z-]+)(?:\s|$)/)?.[1];
    if (pid === root) return 'browser';
    if (engine === 'chromium' || engine === 'electron') {
        if (type === 'zygote') return 'linux-zygote';
        if (type === 'sandbox' || type === 'sandbox-helper') return 'linux-sandbox';
    }
    if (type && /^[a-z-]+$/.test(type))
        return type === 'utility' && line.some((a) => a.includes('NetworkService'))
            ? 'network'
            : type;
    if (engine === 'webkit') {
        if (/WebProcess/.test(bin)) return 'renderer';
        if (/NetworkProcess/.test(bin)) return 'network';
        if (/GPUProcess/.test(bin)) return 'gpu-process';
        if (/MiniBrowser/.test(bin)) return 'browser-host';
    }
    if (engine === 'firefox') {
        const comm = (await fs.readFile('/proc/' + pid + '/comm', 'utf8')).trim();
        const types = new Map([
            ['Socket Process', 'socket'],
            ['WebExtensions', 'extensions'],
            ['RDD Process', 'rdd'],
            ['Utility Process', 'utility'],
            ['Web Content', 'renderer'],
            ['Privileged Cont', 'privileged'],
            ['Isolated Web Co', 'renderer'],
            ['WebIsolated', 'renderer'],
        ]);
        if (types.has(comm)) return types.get(comm)!;
        if (line.includes('-contentproc')) {
            const role = line.at(-1);
            if (
                role &&
                /^(tab|socket|rdd|utility|gpu|forkserver|privilegedabout|extension)$/.test(role)
            )
                return role;
            throw Error('Unclassified Firefox content process.');
        }
        if (/forkserver/i.test(line[0])) return 'forkserver';
    }
    throw Error(
        'Missing process classification for ' + engine + ' role ' + (type ?? 'unspecified'),
    );
}

// The root executable and launch record are checked while the launched PID is live.
export async function browserBinary(pid: number) {
    const executable = await fs.realpath('/proc/' + pid + '/exe');
    const flags = (await fs.readFile('/proc/' + pid + '/cmdline', 'utf8'))
        .split('\0')
        .filter(Boolean);
    assert.ok(
        !flags.some(
            (a) => a === '--no-sandbox' || a.startsWith('--js-flags=') || a.includes('expose-gc'),
        ),
    );
    const image = await stagedAssetHash(executable);
    const launch = flags
        .filter((a) => a.startsWith('-'))
        .map((a) => a.replace(/^(--user-data-dir=).+$/, '$1<private-profile>'));
    assert.ok(launch.length < 256);
    return { executable, image, launch };
}
