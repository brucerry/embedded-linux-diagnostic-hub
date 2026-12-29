'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const {
    classifySetupFailure,
    currentInstallFailure,
    currentRepairFailure,
    currentRepairResult,
} = require('./location-probe-channel.cjs');

function ini(entries) {
    const lines = Object.entries(entries).map(([key, value]) => `${key}=${value}`);
    return Buffer.from(`\uFEFF[setup]\r\n${lines.join('\r\n')}\r\n`, 'utf16le');
}

function failure(message) {
    return ini({ product: 'DiagnosticHub', ok: '0', message });
}

test('protected response uses finite categories and rejects malformed success claims', () => {
    assert.equal(
        classifySetupFailure(
            failure(
                'spawnSync C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe ETIMEDOUT',
            ),
        ),
        'powershell-timeout',
    );
    assert.equal(
        classifySetupFailure(
            failure('Command failed: [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey(…)'),
        ),
        'registry-read',
    );
    assert.equal(classifySetupFailure(failure('Cannot attest setup process.')), 'owner-identity');
    assert.equal(
        classifySetupFailure(
            failure('Windows PowerShell timed out during the uninstall registration read.'),
        ),
        'registry-read-timeout',
    );
    assert.equal(
        classifySetupFailure(failure('Windows PowerShell timed out during the unknown operation.')),
        'other',
    );
    assert.equal(
        classifySetupFailure(failure('unclassified private path C:\\Profiles\\Other')),
        'other',
    );
    assert.throws(
        () => classifySetupFailure(ini({ product: 'DiagnosticHub', ok: '1', message: 'success' })),
        /failure-response/,
    );
    assert.throws(() => classifySetupFailure(Buffer.alloc(65537)), /ini-format/);
});

test('only a current reviewed request can classify a distinct failure response', (t) => {
    const root = fs.realpathSync.native(
        fs.mkdtempSync(path.join(os.tmpdir(), 'hub-setup-response-')),
    );
    const request = path.join(root, 'setup-request.ini');
    const response = path.join(root, 'setup-response.ini');
    t.after(() => {
        fs.unlinkSync(request);
        fs.unlinkSync(response);
        fs.rmdirSync(root);
    });

    const token = 'a'.repeat(64);
    const target = 'C:\\Users\\Fixture\\Hub';
    const bytes = failure('Cannot attest setup process.');
    const responseSHA256 = createHash('sha256').update(bytes).digest('hex');
    const choices = {
        operation: 'install',
        root: target,
        token,
        consent: '1',
        startMenu: '1',
        desktop: '0',
        launch: '0',
        uninstaller: path.win32.join(root, 'Uninstall Diagnostic Hub.exe'),
    };
    fs.writeFileSync(request, ini(choices));
    fs.writeFileSync(response, bytes);

    const expected = { root: target, token, probeSHA256: 'b'.repeat(64) };
    assert.equal(currentInstallFailure(root, expected), 'owner-identity');
    assert.throws(
        () => currentInstallFailure(root, { ...expected, token: 'c'.repeat(64) }),
        /install-request/,
    );
    assert.throws(
        () => currentInstallFailure(root, { ...expected, probeSHA256: responseSHA256 }),
        /changed/,
    );
    fs.writeFileSync(request, ini({ ...choices, operation: 'probe' }));
    assert.throws(() => currentInstallFailure(root, expected), /install-request/);

    fs.writeFileSync(request, ini({ ...choices, operation: 'repair' }));
    fs.writeFileSync(
        response,
        failure('Close this installation before setup; no process will be terminated.'),
    );
    assert.equal(currentRepairFailure(root, target), 'busy-live');
    assert.throws(() => currentRepairFailure(root, target + '-different'), /repair-request/);
    const repair = {
        root: target,
        version: '0.6.0',
        installationId: '00000000-0000-4000-8000-000000000000',
        profile: 'C:\\Users\\Fixture\\Profile',
    };
    const success = {
        product: 'DiagnosticHub',
        ok: '1',
        ...repair,
        previousRetained: 'true',
        launchRequested: 'false',
        message: 'Operation completed.',
        warnings: '',
    };
    fs.writeFileSync(response, ini(success));
    assert.equal(currentRepairResult(root, repair), 'repair-success');
    assert.throws(
        () => currentRepairResult(root, { ...repair, version: '0.6.1' }),
        /repair-response/,
    );
    fs.writeFileSync(
        response,
        ini({
            product: 'DiagnosticHub',
            ok: '1',
            root: target,
            profile: repair.profile,
            state: 'owned',
            reviewToken: token,
            candidateVersion: repair.version,
            installedVersion: repair.version,
        }),
    );
    assert.equal(currentRepairResult(root, repair), 'prior-probe');
    fs.writeFileSync(request, ini({ ...choices, operation: 'repair', launch: '1' }));
    assert.throws(() => currentRepairFailure(root, target), /repair-request/);
});
