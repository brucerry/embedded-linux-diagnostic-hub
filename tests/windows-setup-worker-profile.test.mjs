import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const nsi = readFileSync(new URL('../build/windows-setup.nsi', import.meta.url), 'utf8');
const worker = readFileSync(new URL('../electron/setup-worker.ts', import.meta.url), 'utf8');

test('both NSIS modes run their worker bootstrap inside the private extraction', () => {
    const rows = nsi
        .split('\n')
        .filter((row) => row.includes('ExecWait') && row.includes('--diagnostic-hub-setup-worker'));
    assert.equal(rows.length, 1);
    assert.ok(
        rows[0].includes(
            String.raw`--user-data-dir=$\"$PLUGINSDIR\hub-worker-bootstrap$\" --diagnostic-hub-setup-worker`,
        ),
    );
    assert.ok(
        rows[0].includes(String.raw`--request=$\"$HubRequest$\" --response=$\"$HubResponse$\"`),
    );
    assert.ok(rows[0].includes('--${HUB_NATIVE_SHA_SWITCH}=${HUB_NATIVE_SHA256}'));
    assert.ok(nsi.indexOf('kernel32::CreateFileW') < nsi.indexOf(rows[0]));
    assert.ok(nsi.indexOf(rows[0]) < nsi.indexOf('kernel32::CloseHandle', nsi.indexOf(rows[0])));
    assert.match(nsi, /!insertmacro WorkerFunctions ""\n!insertmacro WorkerFunctions "un\."/);
    assert.match(
        nsi,
        /Function \$\{PREFIX\}ExtractWorker\n  InitPluginsDir\n  SetOutPath "\$PLUGINSDIR\\payload"/,
    );
});

test('worker keeps its separate per-install lock and runtime scratch data', () => {
    assert.match(
        worker,
        /const lockProfile = path\.join\(appData, 'DiagnosticHub', 'setup-locks', lockKey\)/,
    );
    assert.match(worker, /app\.setPath\('userData', lockProfile\)/);
    assert.match(worker, /app\.setPath\('sessionData', scratch\)/);
    assert.equal(worker.includes('hub-worker-bootstrap'), false);
});
