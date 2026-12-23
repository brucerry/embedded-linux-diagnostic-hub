import assert from 'node:assert/strict';
import test from 'node:test';
import { stockWindowsRow, stockWindowsExit } from './fixtures/windows-stock-memory.mjs';
const expected = {
    pid: 52,
    role: 'window-renderer',
    created: '134000000000001003',
    executable: 'C:\\Hub\\Hub.exe',
};
const sample = {
    pid: 52,
    created: expected.created,
    image: expected.executable,
    workingSetBytes: 2100,
    privateCommitBytes: 3200,
};
const heap = { probe: 'renderer-CDP-Runtime.getHeapUsage', usedSize: 500, totalSize: 1000 };
test('working set and private commit remain distinct; renderer unknowns stay null', () => {
    const r = stockWindowsRow(sample, heap, expected);
    assert.equal(r.rssBytes, 2100);
    assert.equal(r.privateCommitBytes, 3200);
    assert.equal(r.externalBytes, null);
    assert.equal(r.arrayBuffersBytes, null);
    const m = stockWindowsRow(
        sample,
        {
            ...heap,
            probe: 'electron-main-process-memoryUsage',
            externalBytes: 12,
            arrayBuffersBytes: 4,
        },
        { ...expected, role: 'main' },
    );
    assert.equal(m.arrayBuffersBytes, 4);
});
test('instance, executable, unsupported counters and exit violations fail closed', () => {
    for (const d of [
        { pid: 13 },
        { created: '134000000000001004' },
        { image: 'C:\\Other.exe' },
        { workingSetBytes: 0 },
        { privateCommitBytes: null },
    ])
        assert.throws(() => stockWindowsRow({ ...sample, ...d }, heap, expected));
    assert.throws(() => stockWindowsRow(sample, { ...heap, usedSize: 1400 }, expected));
    assert.throws(() => stockWindowsRow(sample, { ...heap, probe: 'estimate' }, expected));
    const exited = [{ state: 'pid-absent' }, { state: 'different-instance' }];
    const normal = { code: 0, signal: null };
    const end = stockWindowsExit(normal, exited);
    assert.equal(end.descendantRetirement, null);
    assert.equal(end.rendererNormalExit, null);
    assert.equal(end.releaseAcceptance, false);
    assert.throws(() => stockWindowsExit({ ...normal, code: 1 }, exited));
    assert.throws(() => stockWindowsExit(normal, [exited[0], { state: 'still-running' }]));
});
