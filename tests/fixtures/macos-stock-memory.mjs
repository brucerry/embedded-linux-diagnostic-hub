import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { lstatSync, realpathSync } from 'node:fs';
import path from 'node:path';

const positive = (n) => Number.isSafeInteger(n) && n > 0;
const nonnegative = (n) => Number.isSafeInteger(n) && n >= 0;

function nativeSample(probe, pid, image) {
    assert.ok(path.isAbsolute(probe) && realpathSync(probe) === probe);
    assert.ok(path.isAbsolute(image) && realpathSync(image) === image);
    const st = lstatSync(probe);
    assert.ok(st.isFile() && !st.isSymbolicLink() && st.nlink === 1 && (st.mode & 0o022) === 0);
    assert.ok(positive(pid) && pid > 1);
    const bytes = execFileSync(probe, [String(pid), image], {
        encoding: 'utf8',
        timeout: 5000,
        maxBuffer: 1024,
        env: { PATH: '/usr/bin:/bin' },
    });
    const row = JSON.parse(bytes);
    assert.deepEqual(Object.keys(row).sort(), [
        'physicalFootprintBytes',
        'pid',
        'residentBytes',
        'startedEpochSeconds',
        'startedMicroseconds',
    ]);
    assert.equal(row.pid, pid);
    assert.ok(positive(row.startedEpochSeconds));
    assert.ok(nonnegative(row.startedMicroseconds) && row.startedMicroseconds < 1000000);
    assert.equal(row.residentBytes === null, row.physicalFootprintBytes === null);
    for (const n of [row.residentBytes, row.physicalFootprintBytes])
        assert.ok(n === null || positive(n));
    return row;
}

export function canaryMacMemoryProbe(probe) {
    const image = realpathSync(process.execPath);
    const good = nativeSample(probe, process.pid, image);
    assert.ok(positive(good.residentBytes) && positive(good.physicalFootprintBytes));
    const otherImage = realpathSync('/usr/bin/false');
    assert.notEqual(image, otherImage);
    assert.throws(
        () => nativeSample(probe, process.pid, otherImage),
        (error) => error?.status === 3,
    );
    console.log(
        JSON.stringify({
            macMemoryProbeCanary: 'live-parent-identity-and-native-units',
            isolated: false,
        }),
    );
}

export async function sampleOwnedMacMemory({ desktop, probe, pid, exe, page }) {
    const before = nativeSample(probe, pid, exe);
    const main = await desktop.evaluate(() => {
        const m = process.memoryUsage();
        return {
            pid: process.pid,
            residentBytes: m.rss,
            heapTotalBytes: m.heapTotal,
            heapUsedBytes: m.heapUsed,
            externalBytes: m.external,
            arrayBufferBytes: m.arrayBuffers,
        };
    });
    assert.equal(main.pid, pid);
    assert.ok(positive(main.residentBytes));
    for (const name of ['heapTotalBytes', 'heapUsedBytes', 'externalBytes', 'arrayBufferBytes'])
        assert.ok(nonnegative(main[name]));
    assert.ok(main.heapUsedBytes <= main.heapTotalBytes);
    let renderer = null;
    const cdp = await desktop.owner.wait(
        page.context().newCDPSession(page),
        'memory-renderer-attach',
    );
    try {
        try {
            const heap = await desktop.owner.wait(
                cdp.send('Runtime.getHeapUsage'),
                'memory-renderer-heap',
            );
            assert.ok(
                nonnegative(heap.usedSize) &&
                    positive(heap.totalSize) &&
                    heap.usedSize <= heap.totalSize,
            );
            renderer = {
                heapUsedBytes: heap.usedSize,
                heapTotalBytes: heap.totalSize,
                embedderHeapUsedBytes: heap.embedderHeapUsedSize ?? null,
                backingStorageBytes: heap.backingStorageSize ?? null,
            };
            assert.ok(
                renderer.embedderHeapUsedBytes === null ||
                    nonnegative(renderer.embedderHeapUsedBytes),
            );
            assert.ok(
                renderer.backingStorageBytes === null || nonnegative(renderer.backingStorageBytes),
            );
        } catch (error) {
            if (
                !(error instanceof Error) ||
                !/Runtime\.getHeapUsage.*(?:method not found|wasn't found|not supported)/i.test(
                    error.message,
                )
            )
                throw error;
        }
    } finally {
        await desktop.owner.wait(cdp.detach(), 'memory-renderer-detach');
    }
    const after = nativeSample(probe, pid, exe);
    assert.equal(before.startedEpochSeconds, after.startedEpochSeconds);
    assert.equal(before.startedMicroseconds, after.startedMicroseconds);
    return {
        sampleKind: 'one-owned-main-process-checkpoint/v1',
        nativeMethod: 'libproc/proc_pid_rusage/RUSAGE_INFO_V4',
        nativeMain: before,
        electronMain: main,
        rendererMethod: renderer === null ? null : 'CDP/Runtime.getHeapUsage',
        ownedPageRendererHeap: renderer,
        wholeTreeMeasured: false,
        forcedGc: false,
    };
}
