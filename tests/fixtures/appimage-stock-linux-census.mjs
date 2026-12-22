import assert from 'node:assert/strict';
import { open, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';

const noProcess = (e) => e?.code === 'ESRCH' || e?.code === 'ENOENT';
const denied = (e) => e?.code === 'EPERM' || e?.code === 'EACCES';
const bounded = async (pid, leaf, limit) => {
    const f = await open('/proc/' + pid + '/' + leaf, 'r');
    try {
        const data = Buffer.alloc(limit + 1);
        let used = 0;
        while (used < data.length) {
            const { bytesRead } = await f.read(data, used, data.length - used, null);
            if (!bytesRead) break;
            used += bytesRead;
        }
        assert.ok(used > 0 && used <= limit);
        return new TextDecoder('utf-8', { fatal: true }).decode(data.subarray(0, used));
    } finally {
        await f.close();
    }
};

export function groupProcStat(raw, pid) {
    assert.ok(raw.startsWith(pid + ' (') && raw.length <= 8192);
    const end = raw.lastIndexOf(') ');
    assert.ok(end > 0);
    const f = raw
        .slice(end + 2)
        .trim()
        .split(/ +/);
    assert.ok(f.length >= 22 && /^[A-Zt]$/.test(f[0]));
    const fields = f.slice(1, 4).map(Number);
    assert.ok(fields.every((x) => Number.isSafeInteger(x) && x >= 0));
    assert.match(f[19], /^(0|[1-9][0-9]*)$/);
    return { pid, state: f[0], ppid: fields[0], pgid: fields[1], sid: fields[2], start: f[19] };
}

export function groupSmaps(raw) {
    const bytes = (name) => {
        const items = raw.split('\n').filter((l) => l.startsWith(name + ':'));
        assert.equal(items.length, 1);
        const match = /^[A-Za-z_]+:[ \t]+([0-9]+) kB$/.exec(items[0]);
        assert.ok(match);
        const n = Number(match[1]) * 1024;
        assert.ok(Number.isSafeInteger(n) && n >= 0);
        return n;
    };
    return {
        rssBytes: bytes('Rss'),
        pssBytes: bytes('Pss'),
        privateCleanBytes: bytes('Private_Clean'),
        privateDirtyBytes: bytes('Private_Dirty'),
        privateHugeTlbBytes: bytes('Private_Hugetlb'),
    };
}

export function groupMaps(raw, expectedExecutable, expectedInode, expectedDevice) {
    const dev = BigInt.asUintN(64, BigInt(expectedDevice));
    const major = ((dev >> 8n) & 0xfffn) | ((dev >> 32n) & 0xfffff000n);
    const minor = (dev & 0xffn) | ((dev >> 12n) & 0xffffff00n);
    let fileExecutableMappings = 0,
        anonymousExecutableMappings = 0,
        exactStockExecutableMappings = 0;
    const packageRoot = path.dirname(expectedExecutable),
        files = new Map();
    const lines = raw.trimEnd().split('\n');
    assert.ok(lines.length > 0 && lines.length <= 16384);
    for (const line of lines) {
        const m =
            /^([a-f0-9]+)-([a-f0-9]+) ([r-][w-][x-][ps]) ([a-f0-9]+) ([a-f0-9]+):([a-f0-9]+) ([0-9]+)(?: +(.+))?$/.exec(
                line.trimEnd(),
            );
        assert.ok(m);
        const [, , end, perms, off, devMajor, devMinor, inode, leaf] = m;
        assert.ok(BigInt('0x' + end) > BigInt('0x' + m[1]));
        if (perms[2] !== 'x') continue;
        if (!leaf?.startsWith('/') || inode === '0') {
            anonymousExecutableMappings++;
            continue;
        }
        fileExecutableMappings++;
        if (leaf === expectedExecutable) {
            assert.equal(BigInt(inode), BigInt.asUintN(64, BigInt(expectedInode)));
            assert.equal(BigInt('0x' + devMajor), major);
            assert.equal(BigInt('0x' + devMinor), minor);
            exactStockExecutableMappings++;
        }
        if (leaf.startsWith(packageRoot + '/')) {
            assert.ok(!leaf.endsWith(' (deleted)'));
            const name = path.relative(packageRoot, leaf);
            const key = JSON.stringify({
                name,
                inode,
                devMajor,
                devMinor,
                offsetHex: off,
                flags: perms,
            });
            files.set(key, (files.get(key) ?? 0) + 1);
        }
    }
    const stockPackageMappings = [...files]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, ranges]) => ({ ...JSON.parse(key), ranges }));
    assert.ok(stockPackageMappings.length <= 256);
    return {
        fileExecutableMappings,
        anonymousExecutableMappings,
        exactStockExecutableMappings,
        stockPackageMappings,
        inventorySHA256: createHash('sha256')
            .update(JSON.stringify(stockPackageMappings))
            .digest('hex'),
    };
}

const stat = async (pid) => groupProcStat(await bounded(pid, 'stat', 8192), pid);
const table = async () => {
    const names = (await readdir('/proc')).filter((n) => /^[1-9][0-9]*$/.test(n));
    assert.ok(names.length <= 8192);
    const rows = new Map();
    for (const n of names)
        try {
            rows.set(Number(n), await stat(Number(n)));
        } catch (error) {
            if (!noProcess(error) && !denied(error)) throw error;
        }
    return rows;
};
const proof = (row) => [row.pid, row.ppid, row.pgid, row.sid, row.start];
const live = (row) => row && !['Z', 'X'].includes(row.state);
const comparable = (row) => [row.pid, row.start, row.pgid, row.sid];

export async function createStockAppImageCensus({
    rootPid,
    launcherPid,
    executable,
    executableInode,
    executableDevice,
}) {
    assert.equal(process.platform, 'linux');
    assert.ok(
        Number.isSafeInteger(rootPid) &&
            rootPid > 1 &&
            Number.isSafeInteger(launcherPid) &&
            launcherPid > 1,
    );
    const root = await stat(rootPid),
        launcher = await stat(launcherPid);
    assert.ok(rootPid === launcherPid || root.ppid === launcherPid);
    assert.equal(launcher.ppid, process.pid);
    assert.ok(root.start !== '0' && launcher.start !== '0');
    const privatePgid =
        launcher.pgid === launcherPid &&
        launcher.sid === launcherPid &&
        root.pgid === launcherPid &&
        root.sid === launcherPid
            ? launcherPid
            : null;
    const owned = new Map([
            [root.pid, root],
            [launcher.pid, launcher],
        ]),
        all = new Map(owned);
    function admit(rows) {
        const anchor = rows.get(rootPid);
        assert.ok(live(anchor) && anchor.start === root.start);
        const found = new Map();
        for (const [pid, prior] of owned) {
            const row = rows.get(pid);
            if (live(row) && row.start === prior.start) found.set(pid, row);
        }
        for (const row of rows.values())
            if (
                live(row) &&
                privatePgid !== null &&
                row.pgid === privatePgid &&
                row.sid === privatePgid
            )
                found.set(row.pid, row);
        let added = true;
        while (added) {
            added = false;
            for (const row of rows.values())
                if (live(row) && !found.has(row.pid) && found.has(row.ppid)) {
                    found.set(row.pid, row);
                    added = true;
                }
        }
        assert.ok(found.size > 0 && found.size <= 64);
        return [...found.values()].sort((a, b) => a.pid - b.pid);
    }
    async function optional(pid, leaf, limit, parse) {
        try {
            return { reason: null, value: parse(await bounded(pid, leaf, limit)) };
        } catch (error) {
            if (denied(error)) return { reason: 'procfs-permission-denied', value: null };
            throw error;
        }
    }
    return Object.freeze({
        privatePgid,
        async capture(rendererPid) {
            const first = admit(await table());
            const measures = [];
            assert.ok(first.some((v) => v.pid === rendererPid && v.pid !== rootPid));
            for (const row of first) {
                const smaps = await optional(row.pid, 'smaps_rollup', 32768, groupSmaps);
                const maps = await optional(row.pid, 'maps', 2 * 1024 ** 2, (raw) =>
                    groupMaps(raw, executable, executableInode, executableDevice),
                );
                const last = await stat(row.pid);
                assert.deepEqual(comparable(last), comparable(row));
                if (row.pid === rootPid) {
                    assert.ok(smaps.value?.rssBytes > 0);
                    assert.ok(maps.value?.exactStockExecutableMappings > 0);
                }
                measures.push({
                    pid: row.pid,
                    ppid: row.ppid,
                    pgid: row.pgid,
                    session: row.sid,
                    startTicks: row.start,
                    role:
                        row.pid === rootPid
                            ? 'main'
                            : row.pid === rendererPid
                              ? 'window-renderer'
                              : 'other-observed',
                    smaps,
                    maps,
                    unsupportedManagedMetrics:
                        row.pid === rootPid
                            ? []
                            : row.pid === rendererPid
                              ? ['arrayBuffers', 'external']
                              : ['heapUsed', 'heapTotal', 'arrayBuffers', 'external'],
                });
            }
            const second = admit(await table());
            assert.deepEqual(
                second.map(proof),
                first.map(proof),
                'Process membership changed during sample.',
            );
            for (const row of second) {
                const prior = owned.get(row.pid);
                if (prior) assert.equal(row.start, prior.start);
                owned.set(row.pid, row);
                all.set(row.pid, row);
            }
            return measures;
        },
        async retired() {
            const now = await table();
            const held = [...all.values()].filter((v) => {
                const row = now.get(v.pid);
                // A zombie is not reaped. No pass before its known PID/start disappears.
                return row && row.start === v.start;
            });
            const group =
                privatePgid === null
                    ? []
                    : [...now.values()].filter(
                          (v) => v.pgid === privatePgid && v.sid === privatePgid,
                      );
            return {
                knownRetired: held.length === 0 && group.length === 0,
                knownIdentities: all.size,
                remainingKnown: held.length,
                remainingScopedPgid: group.length,
            };
        },
    });
}
