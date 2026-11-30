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
function traceProcExe(fsPort) {
    const outcome = { denied: false, vanished: false, other: false };
    const readlink = fsPort.readlinkSync;
    return {
        outcome,
        fsPort: Object.freeze({ ...fsPort, readlinkSync(...args) {
            try {
                return Reflect.apply(readlink, fsPort, args);
            } catch (error) {
                if (typeof args[0] === 'string' && /^\/proc\/[1-9][0-9]*\/exe$/.test(args[0])) {
                    if (error?.code === 'EACCES' || error?.code === 'EPERM') outcome.denied = true;
                    else if (error?.code === 'ENOENT') outcome.vanished = true;
                    else outcome.other = true;
                }
                throw error;
            }
        }}),
    };
}
module.exports = { exact, traceProcExe };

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
    const resources = path.join(envelope, 'app/resources/electron');
    const { linuxPermanentArguments } = require(path.join(resources, 'linux-permanent-setup.mjs'));
    const { createLinuxNativeHost } = require(path.join(resources, 'linux-native-host.mjs'));
    const { prepareLinuxNativeDriver } = require(path.join(resources, 'linux-native-driver.mjs'));
    const { validateInstallationManifest } = require(path.join(envelope, 'app/resources/shared/installation.mjs'));
    const manifest = validateInstallationManifest(JSON.parse(fs.readFileSync(path.join(envelope,'diagnostic-hub-setup-payload.json'))));
    assert.equal(manifest.version, VERSION);
    assert.equal(manifest.sourceCommit, COMMIT);
    const choices = linuxPermanentArguments(['--install-directory', request.target,
        '--version', VERSION, '--operation', 'install', '--terminal','--no-menu','--no-launch']);
    const startedMs = performance.now();
    let native, driver, view, text, reason, traced;
    try {
        native = await createLinuxNativeHost(envelope, manifest);
        traced = traceProcExe(native.operations.fs);
        driver = prepareLinuxNativeDriver({
            host: { platform:'linux',arch:'x64',uid:request.uid,euid:request.uid,home,
                appData:request.appData,sourceRoot:envelope,version:VERSION },
            root: choices.root, action: choices.operation, dataHome: request.dataHome, menu: choices.menu,
        }, {startedMs,deadlineMs:startedMs+120000}, Object.freeze({ ...native.operations, fs: traced.fsPort }), native.owner);
        view = await driver.inspect();
        text = driver.describe(view);
    } catch (error) {
        const known = new Map([
            ['source parent binding differs','model-source-parent'],
            ['busy or uninspectable model slot','model-slots'],
            ['complete parent identities required','model-parent-count'],
            ['unsafe model parent','model-unsafe-parent'],
            ['aliased model parents','model-parent-alias'],
            ['source version','model-source-version'],
            ['NATIVE_DIRECTORY_IDENTITY','directory-identity'],
            ['NATIVE_IO_UNKNOWN','io-unknown'],
            ['NATIVE_REFUSAL','native-refusal'],
            ['NATIVE_PARENT_CHANGED','parent-changed'],
        ]);
        reason = known.get(error?.message) ?? 'other';
    }
    const unchanged = JSON.stringify(fs.readdirSync(caseDir).sort()) === JSON.stringify(['config','data','envelope-a','operations'])
        && fs.readdirSync(request.appData).length === 0 && fs.readdirSync(request.dataHome).length === 0;
    const slotStates = view ? ['root', 'stage', 'previous'].map(key => view.activity?.[key]) : [];
    const slotActivity = !view ? 'no-view' : slotStates.some(x=>x==='unknown') ? 'unknown'
        : slotStates.some(x=>x==='active') ? 'active'
        : slotStates.every(x=>x==='inactive') ? 'inactive' : 'unclassified';
    const receipt = { procExe: traced?.outcome ?? null, slotActivity, unchanged, nativeHostReady:!!native, driverPrepared:!!driver, inspected:!!view,
        described:typeof text==='string', promptMatched:typeof text==='string'&&exact(request,text),
        reason:reason??'none', affirmativeConsent:false };
    fs.writeFileSync('no-consent-readback.json', JSON.stringify(receipt)+'\n', {flag:'wx',mode:0o600});
    console.log(JSON.stringify(receipt));
})().catch(() => { process.exitCode = 1; });
