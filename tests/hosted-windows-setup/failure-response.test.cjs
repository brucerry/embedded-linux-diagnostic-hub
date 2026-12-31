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
    readRollbackProbe,
    currentRollbackResponse,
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
    fs.writeFileSync(request, ini({ ...choices, operation: 'repair', launch: '1' }));
    assert.throws(() => currentRepairFailure(root, target), /repair-request/);
});

test('rollback reply binds the fresh recovery probe, target and later consent', (t) => {
    const namespace = fs.realpathSync.native(
        fs.mkdtempSync(path.join(os.tmpdir(), 'hub-rollback-reply-')),
    );
    const requestPath = path.join(namespace, 'setup-request.ini');
    const responsePath = path.join(namespace, 'setup-response.ini');
    t.after(() => {
        fs.unlinkSync(requestPath);
        fs.unlinkSync(responsePath);
        fs.rmdirSync(namespace);
    });

    const root = 'C:\\Users\\Fixture\\Hub';
    const profile = 'C:\\Users\\Fixture\\Profiles\\Hub';
    const version = '0.6.0';
    const token = 'a'.repeat(64);
    const request = {
        operation: 'probe',
        root,
        token: '',
        consent: '0',
        startMenu: '1',
        desktop: '0',
        launch: '0',
        uninstaller: path.win32.join(namespace, 'Uninstall Diagnostic Hub.exe'),
    };
    const probe = {
        product: 'DiagnosticHub',
        ok: '1',
        root,
        state: 'recovery',
        installedVersion: version,
        candidateVersion: version,
        actions: 'rollback',
        profile,
        reviewToken: token,
        options: '[object Object]',
        needsRepair: 'false',
        caninstall: '0',
        canlaunch: '0',
        canrepair: '0',
        canupdate: '0',
        canrollback: '1',
        canfinalize: '0',
        canfinishremove: '0',
        startMenu: '1',
        desktop: '0',
        launch: '0',
        message: 'A previous setup needs confirmation or recovery.',
    };
    const expected = { namespace, root, profile, version };
    fs.writeFileSync(requestPath, ini(request));
    fs.writeFileSync(responsePath, ini({ ...probe, canrollback: '0' }));
    assert.throws(() => readRollbackProbe(namespace, expected), /rollback-probe/);
    fs.writeFileSync(responsePath, ini(probe));
    const bound = readRollbackProbe(namespace, expected);
    assert.equal(bound.token, token);
    assert.throws(
        () => readRollbackProbe(namespace, { ...expected, profile: root }),
        /rollback-probe/,
    );

    const rollback = { ...request, operation: 'rollback', token, consent: '1' };
    fs.writeFileSync(requestPath, ini(rollback));
    assert.throws(() => currentRollbackResponse(namespace, { ...bound, root }), /changed/);
    fs.writeFileSync(responsePath, failure('Review the current recovery state.'));
    assert.equal(currentRollbackResponse(namespace, { ...bound, root }), 'recovery-review');
    fs.writeFileSync(requestPath, ini({ ...rollback, operation: 'repair' }));
    assert.throws(() => currentRollbackResponse(namespace, { ...bound, root }), /rollback-request/);
    fs.writeFileSync(requestPath, ini({ ...rollback, token: 'b'.repeat(64) }));
    assert.throws(() => currentRollbackResponse(namespace, { ...bound, root }), /rollback-request/);
    fs.writeFileSync(requestPath, ini({ ...rollback, consent: '0' }));
    assert.throws(() => currentRollbackResponse(namespace, { ...bound, root }), /rollback-request/);
    fs.writeFileSync(requestPath, ini(rollback));
    const recovered = {
        product: 'DiagnosticHub',
        ok: '1',
        recovered: 'true',
        root,
        message: 'Operation completed.',
        warnings: '',
    };
    fs.writeFileSync(responsePath, ini(recovered));
    assert.equal(
        currentRollbackResponse(namespace, { ...bound, root }),
        'worker-reported-recovered',
    );
    fs.writeFileSync(responsePath, ini({ ...recovered, root: profile }));
    assert.throws(
        () => currentRollbackResponse(namespace, { ...bound, root }),
        /rollback-response/,
    );
});
