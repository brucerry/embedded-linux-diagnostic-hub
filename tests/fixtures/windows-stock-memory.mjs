import assert from 'node:assert/strict';
import path from 'node:path';
const positive = (n) => assert.ok(Number.isSafeInteger(n) && n > 0);
export function stockWindowsRow(native, managed, expected) {
    assert.ok(['main', 'window-renderer'].includes(expected.role));
    assert.equal(native.pid, expected.pid);
    assert.match(native.created, /^[1-9][0-9]{0,18}$/);
    if (expected.created) assert.equal(native.created, expected.created);
    assert.ok(path.win32.isAbsolute(native.image) && path.win32.isAbsolute(expected.executable));
    assert.equal(
        path.win32.normalize(native.image).toLowerCase(),
        path.win32.normalize(expected.executable).toLowerCase(),
    );
    positive(native.workingSetBytes);
    positive(native.privateCommitBytes);
    positive(managed.usedSize);
    positive(managed.totalSize);
    assert.ok(managed.usedSize <= managed.totalSize);
    const main = expected.role === 'main';
    assert.equal(
        managed.probe,
        main ? 'electron-main-process-memoryUsage' : 'renderer-CDP-Runtime.getHeapUsage',
    );
    if (main)
        for (const n of [managed.externalBytes, managed.arrayBuffersBytes])
            assert.ok(Number.isSafeInteger(n) && n >= 0);
    return {
        pid: native.pid,
        created: native.created,
        role: expected.role,
        state: 'running',
        rssBytes: native.workingSetBytes,
        privateCommitBytes: native.privateCommitBytes,
        heapUsedBytes: managed.usedSize,
        heapTotalBytes: managed.totalSize,
        externalBytes: main ? managed.externalBytes : null,
        arrayBuffersBytes: main ? managed.arrayBuffersBytes : null,
        sources: {
            native: 'K32GetProcessMemoryInfo/PROCESS_MEMORY_COUNTERS_EX',
            identity: 'GetProcessTimes/FILETIME',
            managed: managed.probe,
        },
        unsupported: main
            ? []
            : ['CDP probe does not separate renderer external and ArrayBuffer bytes'],
    };
}
export function stockWindowsExit(close, retirement) {
    assert.deepEqual(close, { code: 0, signal: null });
    assert.equal(retirement.length, 2);
    assert.ok(
        retirement.every((r) =>
            ['pid-absent', 'different-instance', 'exited-instance'].includes(r.state),
        ),
    );
    return {
        rootNormalExit: true,
        mainAndWindowRendererRetired: true,
        rendererNormalExit: null,
        descendantRetirement: null,
        releaseAcceptance: false,
    };
}
