/* Native review boundary only, with no possibility of affirmative consent. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const VERSION = '0.6.0-qualification.0';
const COMMIT = '8078fb5f83b4d87c70e9806b1f90881a5c26da05';
const sha = x => createHash('sha256').update(x).digest('hex');
const exact = (request, detail) => {
    const prefix = 'Diagnostic Hub Linux setup\nOperation: install\nApplication: ' + request.target
        + '\nCandidate version: ' + VERSION + '\nInstalled version: none\nSettings/reports: '
        + request.appData + '/DiagnosticHub/profiles/';
    const tail = '\nPrevious payloads are retained. No Finalize or removal is performed.';
    return detail.startsWith(prefix) && detail.endsWith(tail)
        && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(detail.slice(prefix.length, -tail.length));
};
module.exports = { exact };

if (require.main === module) void (async () => {
    assert.equal(process.argv.length, 3);
    assert.ok(process.versions.electron && process.env.ELECTRON_RUN_AS_NODE === '1');
    const root = fs.realpathSync(process.argv[2]);
    const home = path.join(root, 'pty-home');
    const caseDir = path.join(home, 'case');
    const envelope = path.join(caseDir, 'envelope-a');
    const op = path.join(caseDir, 'operations/install');
    assert.equal(process.env.HOME, home);
    assert.equal(process.cwd(), op);
    assert.equal(process.execPath, path.join(envelope, 'app/diagnostic-hub'));
    const raw = fs.readFileSync('request.json');
    assert.equal(fs.readFileSync('request.sha256', 'ascii'), sha(raw) + '\n');
    const request = JSON.parse(raw);
    assert.deepEqual(request, {
        schema: 1, operation: 'install', version: VERSION, fixtureRoot: caseDir, envelope,
        target: path.join(caseDir, 'installed'), appData: path.join(caseDir, 'config'),
        dataHome: path.join(caseDir, 'data'), sourceCommit: COMMIT, uid: process.getuid(),
    });
    assert.ok(process.getuid() > 0 && process.getuid() === process.geteuid());
    assert.deepEqual(fs.readdirSync(caseDir).sort(), ['config','data','envelope-a','operations']);
    assert.deepEqual(fs.readdirSync(request.appData), []);
    assert.deepEqual(fs.readdirSync(request.dataHome), []);
    const { linuxPermanentArguments, runLinuxPermanentSetup, linuxPermanentSetupDiagnostics } =
        require(path.join(envelope, 'app/resources/electron/linux-permanent-setup.mjs'));
    const choices = linuxPermanentArguments(['--install-directory', request.target,
        '--version', VERSION, '--operation', 'install', '--terminal','--no-menu','--no-launch']);
    let calls = 0, promptMatched = false;
    const result = await runLinuxPermanentSetup({
        platform: 'linux', arch: 'x64', uid: request.uid, euid: request.uid,
        home, appData: request.appData, sourceRoot: envelope, version: VERSION
    }, choices, request.dataHome, {
        terminal: { hasPending: () => false, review: async value => {
            ++calls;
            promptMatched = value.menu === false && value.confirmation === 'apply' && exact(request, value.detail);
            return { status: 'cancelled' };
        }},
        gui: { hasPending: () => false, review: async () => { throw Error('UNEXPECTED_GUI'); } },
        now: () => performance.now()
    }, {});
    const diag = linuxPermanentSetupDiagnostics(result.owner);
    const unchanged = JSON.stringify(fs.readdirSync(caseDir).sort()) === JSON.stringify(['config','data','envelope-a','operations'])
        && fs.readdirSync(request.appData).length === 0 && fs.readdirSync(request.dataHome).length === 0;
    const backend = diag.backend?.backend;
    const known = new Set(['NATIVE_DIRECTORY_IDENTITY','NATIVE_PARENT_CHANGED','NATIVE_HOST_IDENTITY',
        'NATIVE_IO_UNKNOWN','NATIVE_REFUSAL','NATIVE_DEADLINE','NATIVE_PAYLOAD_CHECKSUM','NATIVE_PAYLOAD_CHANGED',
        'NATIVE_SOURCE_VERSION','NATIVE_SOURCE_CHANGED','NATIVE_LAYOUT','NATIVE_REGULAR_IDENTITY']);
    const backendCode = known.has(backend?.code) ? backend.code : backend?.failed ? 'OTHER_REFUSAL' : 'NONE';
    const receipt = { backendCode, calls, promptMatched, unchanged, result: result.status, nativeHostReady: !!diag.native,
        driverPrepared: !!diag.backend, phase: diag.phase, primarySet: diag.primarySet, affirmativeConsent: false };
    fs.writeFileSync('no-consent-readback.json', JSON.stringify(receipt)+'\n', {flag:'wx',mode:0o600});
    console.log(JSON.stringify(receipt));
})().catch(() => { process.exitCode = 1; });
