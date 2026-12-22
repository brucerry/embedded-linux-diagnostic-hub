import assert from 'node:assert/strict';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import test from 'node:test';
import { groupMaps, groupProcStat, groupSmaps } from './fixtures/appimage-stock-linux-census.mjs';

test('Linux proc stat handles close parens in comm and keeps opaque start ticks', () => {
    const fields = Array(22).fill('1');
    fields[0] = 'S';
    fields[1] = '12';
    fields[2] = '33';
    fields[3] = '77';
    fields[19] = '9223372036854775808';
    const line = '44 (stock ) with parentheses) ' + fields.join(' ');
    assert.deepEqual(groupProcStat(line, 44), {
        pid: 44,
        state: 'S',
        ppid: 12,
        pgid: 33,
        sid: 77,
        start: fields[19],
    });
    assert.throws(() => groupProcStat(line, 43));
    assert.throws(() => groupProcStat(line.replace('9223372036854775808', '-1'), 44));
});

test('Linux smaps_rollup requires singly present private metrics with byte conversion', () => {
    const rows = [
        'Rss: 64 kB',
        'Pss: 42 kB',
        'Private_Clean: 8 kB',
        'Private_Dirty: 24 kB',
        'Private_Hugetlb: 0 kB',
    ].join('\n');
    assert.deepEqual(groupSmaps(rows), {
        rssBytes: 65536,
        pssBytes: 43008,
        privateCleanBytes: 8192,
        privateDirtyBytes: 24576,
        privateHugeTlbBytes: 0,
    });
    assert.throws(() => groupSmaps(rows + '\nPrivate_Dirty: 24 kB'));
    assert.throws(() => groupSmaps(rows.replace('Pss: 42 kB', 'Pss: 42 MB')));
    assert.throws(() => groupSmaps(rows.replace('Rss: 64 kB', 'Rss: 99999999999999999 kB')));
});

test('executable maps require exact device and unsigned inode; system/anonymous remain separate', () => {
    const rows = [
        '1000-2000 r-xp 00000000 08:01 9223372036854775810 /mount/stock',
        '2000-3000 r-xp 00000000 08:02 22 /system/private-library.so',
        '3000-4000 r-xp 00000000 00:00 0 ',
        '4000-5000 r--p 00000000 08:01 42 /mount/resources/app.asar',
    ].join('\n');
    const report = groupMaps(rows, '/mount/stock', '-9223372036854775806', '2049');
    assert.equal(report.fileExecutableMappings, 2);
    assert.equal(report.anonymousExecutableMappings, 1);
    assert.equal(report.exactStockExecutableMappings, 1);
    assert.deepEqual(
        report.stockPackageMappings.map((row) => row.name),
        ['stock'],
    );
    assert.match(report.inventorySHA256, /^[a-f0-9]{64}$/);
    assert.throws(() => groupMaps(rows, '/mount/stock', '-9223372036854775806', '2050'));
    assert.throws(() => groupMaps(rows, '/mount/stock', '17', '2049'));
    assert.throws(() =>
        groupMaps(
            rows.replace('/mount/stock', '/mount/stock (deleted)'),
            '/mount/stock',
            '-9223372036854775806',
            '2049',
        ),
    );
});

test(
    'actual Linux tester procfs byte/private/map parser validates its own executable identity',
    { skip: process.platform !== 'linux' },
    () => {
        const executable = realpathSync('/proc/self/exe');
        const identity = statSync(executable, { bigint: true });
        assert.equal(
            groupProcStat(readFileSync('/proc/self/stat', 'utf8'), process.pid).ppid,
            process.ppid,
        );
        assert.ok(groupSmaps(readFileSync('/proc/self/smaps_rollup', 'utf8')).pssBytes > 0);
        assert.ok(
            groupMaps(
                readFileSync('/proc/self/maps', 'utf8'),
                executable,
                String(identity.ino),
                String(identity.dev),
            ).exactStockExecutableMappings > 0,
        );
    },
);
