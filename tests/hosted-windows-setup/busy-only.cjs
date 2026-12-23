'use strict';
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { createHash, randomBytes } = require('node:crypto');
const { constants, createReadStream, promises: fs, realpathSync } = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const selected = 'native-busy-payload';
const imageLeaf = 'Diagnostic Hub.exe';
const leaf = 'hub-native-busy-witness.json';
const settled = 'HUB_ASSISTED_SETUP_NATIVE_BUSY_OBSERVER_VERIFIED releaseAcceptance=false';
const digest = (data) => createHash('sha256').update(data).digest('hex');

let phase = 'native-busy-admission';

// Called only by the owned child's actual close event. No data is returned
// or included in the public phase, even when the private marker is malformed.
function terminalCategory(result) {
    const { late, spawnError, streamError, stderr, overflow, exitCode, exitSignal,
        closeCode, closeSignal } = result;
    if (late) return 'native-busy-worker-deadline';
    if (spawnError) return 'native-busy-worker-launch-event';
    if (streamError) return 'native-busy-worker-stream';
    if (stderr) return 'native-busy-worker-stderr';
    if (overflow) return 'native-busy-worker-output-bound';
    if (!Number.isInteger(exitCode) || closeCode !== exitCode ||
        exitSignal !== null || closeSignal !== null)
        return 'native-busy-worker-retirement';
    return exitCode === 0 ? null : 'native-busy-worker-exit';
}

function witnessBytes(nonce, manifest, workerPid) {
    assert(/^[0-9a-f]{64}$/.test(nonce) && /^[0-9a-f]{64}$/.test(manifest));
    assert(Number.isInteger(workerPid) && workerPid > 0 && workerPid <= 0x7fffffff);
    return Buffer.from(JSON.stringify({ schemaVersion:1, nonce, manifest, workerPid,
        positiveObserved:true, negativeUnseen:true, releaseAcceptance:false }) + '\n', 'ascii');
}

async function profileIdentity(profile) {
    const stat = await fs.lstat(profile, { bigint:true });
    assert(stat.isDirectory() && !stat.isSymbolicLink() && stat.ino !== 0n &&
        realpathSync.native(profile).toLowerCase() === profile.toLowerCase());
    return [stat.dev, stat.ino];
}

async function negativeAbsent(profile, admitted) {
    assert.deepEqual(await profileIdentity(profile), admitted);
    await assert.rejects(fs.lstat(path.join(profile, imageLeaf)), { code:'ENOENT' });
    assert.deepEqual(await profileIdentity(profile), admitted);
}

async function readWitness(profile, admitted, expected) {
    const filename = path.join(profile, leaf);
    assert.deepEqual(await profileIdentity(profile), admitted);
    const fields = ['dev','ino','mode','nlink','size','mtimeNs','ctimeNs'];
    const before = await fs.lstat(filename, { bigint:true });
    assert(before.isFile() && !before.isSymbolicLink() && before.nlink === 1n &&
        before.ino !== 0n && before.dev === admitted[0] && before.size === BigInt(expected.length) &&
        realpathSync.native(filename).toLowerCase() === filename.toLowerCase());
    const same = (stat) => {
        assert(stat.isFile());
        for (const field of fields) assert.equal(stat[field], before[field]);
    };
    const handle = await fs.open(filename, 'r');
    try {
        same(await handle.stat({ bigint:true }));
        const actual = Buffer.alloc(expected.length + 1);
        const { bytesRead } = await handle.read(actual, 0, actual.length, 0);
        assert(bytesRead === expected.length && actual.subarray(0, bytesRead).equals(expected));
        same(await handle.stat({ bigint:true }));
    } finally {
        await handle.close();
    }
    same(await fs.lstat(filename, { bigint:true }));
    assert.deepEqual(await profileIdentity(profile), admitted);
}

async function verifyOwnedClosure(closure, profile, admitted, nonce, manifest, setPhase, inspectPostimage) {
    setPhase('native-busy-witness-file-refused');
    await readWitness(profile, admitted, witnessBytes(nonce, manifest, closure.workerPid));
    await negativeAbsent(profile, admitted);
    // The directly observed clean closure and exact private witness permit
    // a read-only protected-payload comparison, never unknown-output success.
    // Report a later stdout refusal only after this complete postimage.
    setPhase('native-busy-inventory-after');
    await inspectPostimage();
    setPhase('native-busy-output-other-stable');
    assert.equal(closure.stdoutBytes, 0);
}

async function walk(root) {
    assert.equal(realpathSync.native(root).toLowerCase(), root.toLowerCase());
    const rows = [];
    let total = 0;
    const descend = async (rel) => {
        const parent = path.join(root, rel);
        for (const name of (await fs.readdir(parent)).sort()) {
            assert(name && name !== '.' && name !== '..' && !/[\/\\:\x00-\x1f]/.test(name));
            assert(!/[. ]$/.test(name));
            const relative = rel ? rel + '/' + name : name;
            assert(relative.length <= 200 && rows.length < 8192);
            const filename = path.join(root, relative);
            const before = await fs.lstat(filename, { bigint: true });
            assert(!before.isSymbolicLink() &&
                realpathSync.native(filename).toLowerCase() === filename.toLowerCase());
            if (before.isDirectory()) {
                rows.push({ relative, type: 'directory' });
                await descend(relative);
            } else {
                assert(before.isFile() && before.nlink === 1n && before.ino !== 0n &&
                    before.size >= 0n && before.size <= 1024n * 1024n * 1024n);
                total += Number(before.size);
                assert(total <= 2 * 1024 ** 3);
                const hash = createHash('sha256');
                let size = 0;
                for await (const chunk of createReadStream(filename)) {
                    size += chunk.length;
                    assert(size <= Number(before.size));
                    hash.update(chunk);
                }
                const after = await fs.lstat(filename, { bigint: true });
                for (const field of ['ino','dev','mode','nlink','size','mtimeNs','ctimeNs'])
                    assert.equal(after[field], before[field]);
                assert.equal(size, Number(before.size));
                rows.push({ relative, type: 'file', size, sha256: hash.digest('hex') });
            }
        }
    };
    await descend('');
    const names = rows.map(x=>x.relative.toLowerCase());
    assert(new Set(names).size === names.length);
    for (const required of [imageLeaf,'resources/app.asar','resources/windows-setup-process-identity.exe'])
        assert(rows.some(x=>x.type==='file' && x.relative===required));
    return rows;
}

async function stage(root) {
    phase = 'native-busy-stage-root';
    assert(path.win32.isAbsolute(root) && path.win32.normalize(root) === root &&
        /^HubAssistedSetupCI-[a-f0-9]{32}$/.test(path.basename(root)));
    assert.equal(realpathSync.native(root).toLowerCase(), root.toLowerCase());
    const source = path.resolve('release/win-unpacked');
    phase = 'native-busy-source-inventory';
    const rows = await walk(source);
    phase = 'native-busy-protected-copy';
    const target = path.join(root, selected);
    await fs.mkdir(target);
    for (const row of rows) {
        const destination = path.join(target, row.relative);
        if (row.type === 'directory') await fs.mkdir(destination);
        else await fs.copyFile(path.join(source, row.relative), destination, constants.COPYFILE_EXCL);
    }
    phase = 'native-busy-source-readback';
    assert.deepEqual(await walk(source), rows);
    phase = 'native-busy-stage-readback';
    assert.deepEqual(await walk(target), rows);
    phase = 'native-busy-stage-manifest';
    const bytes = Buffer.from(JSON.stringify(rows) + '\n', 'utf8');
    assert(bytes.length <= 2 * 1024 ** 2);
    await fs.writeFile(path.join(root, selected + '.json'), bytes, { flag:'wx' });
    process.stdout.write(digest(bytes) + '\n');
}

function workerEnvironment(input) {
    const env = Object.fromEntries(Object.entries(input).filter(([key]) =>
        /^(?:systemroot|windir|temp|tmp|userprofile|appdata|localappdata)$/i.test(key)));
    // Electron 44.5.1 on Windows can otherwise route stdout to a parent
    // console if the CRT does not recognize already supplied pipe handles.
    // Preserve the exact spawn pipes. This does not modify the app sandbox.
    env.ELECTRON_NO_ATTACH_CONSOLE = '1';
    return env;
}

async function observe(expected) {
    phase = 'native-busy-protected-admission';
    assert(/^[0-9a-f]{64}$/.test(expected));
    const root = __dirname;
    assert(/^HubAssistedSetupCI-[a-f0-9]{32}$/.test(path.basename(root)));
    phase = 'native-busy-manifest-open';
    const manifest = await fs.open(path.join(root, selected + '.json'), 'r');
    let bytes;
    phase = 'native-busy-manifest-read';
    try {
        const stat = await manifest.stat();
        assert(stat.isFile() && stat.nlink === 1 && stat.size > 0 && stat.size <= 2 * 1024 ** 2);
        bytes = await manifest.readFile();
        assert.equal(bytes.length, stat.size);
    } finally {
        // Do not replace a read failure by a misleading successful close label.
        try { await manifest.close(); } catch (error) {
            phase = 'native-busy-manifest-close';
            throw error;
        }
    }
    phase = 'native-busy-manifest-hash';
    assert.equal(digest(bytes), expected);
    phase = 'native-busy-manifest-parse';
    const rows = JSON.parse(bytes.toString('utf8'));
    const directory = path.join(root, selected);
    phase = 'native-busy-inventory-before';
    assert.deepEqual(await walk(directory), rows);
    const image = path.join(directory, imageLeaf);
    phase = 'native-busy-worker-profile';
    const scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'hub-busy-only-'));
    const profile = path.join(scratch, 'hub-busy-worker-profile');
    await fs.mkdir(profile);
    const admitted = await profileIdentity(profile);
    await assert.rejects(fs.lstat(path.join(profile, leaf)), { code:'ENOENT' });
    await negativeAbsent(profile, admitted);
    const nonce = randomBytes(32).toString('hex');
    const env = workerEnvironment(process.env);
    phase = 'native-busy-worker-start';
    const closure = await new Promise((resolve, reject) => {
        const deadline = performance.now() + 15000;
        const child = spawn(image, ['--user-data-dir=' + profile, '--diagnostic-hub-setup-busy-observer',
            '--hub-busy-witness-nonce=' + nonce, '--hub-busy-witness-manifest=' + expected], {
            cwd: directory, env, shell:false, windowsHide:true, stdio:['ignore','pipe','pipe'],
        });
        let late = false, seen = 0, exitCode, exitSignal;
        let spawnError = false, streamError = false, stderr = false, overflow = false;
        const mark = setTimeout(() => { late = true; }, 15000);
        child.on('error', () => { spawnError = true; });
        child.stdout.on('error', () => { streamError = true; });
        child.stderr.on('error', () => { streamError = true; });
        child.stderr.on('data', () => { stderr = true; });
        child.stdout.on('data', (b) => {
            if (spawnError || streamError || stderr || overflow || late) return;
            seen += b.length;
            if (seen > 128) { overflow = true; return; }
        });
        child.once('exit', (code, signal) => { exitCode = code; exitSignal = signal; });
        child.once('close', (closeCode, closeSignal) => {
            clearTimeout(mark);
            const reason = terminalCategory({
                late: late || performance.now() >= deadline,
                spawnError, streamError, stderr, overflow, exitCode, exitSignal, closeCode, closeSignal,
            });
            if (reason) {
                phase = reason;
                reject(Error('Native busy worker observation refused.'));
            } else resolve({ workerPid:child.pid, stdoutBytes:seen });
        });
    });
    await verifyOwnedClosure(closure, profile, admitted, nonce, expected,
        (value) => { phase = value; }, async () => assert.deepEqual(await walk(directory), rows));
    phase = 'native-busy-result';
    process.stdout.write(settled + '\n');
}

if (require.main === module) (async () => {
    assert(process.platform === 'win32' && process.arch === 'x64');
    const [mode, input] = process.argv.slice(2);
    assert.equal(process.argv.length,4);
    if (mode === 'stage') await stage(input);
    else if (mode === 'observe') await observe(input);
    else throw Error('Native busy worker control refused.');
})().catch(() => {
    process.stderr.write('HUB_ASSISTED_SETUP_FAILURE phase=' + phase + ' code=OTHER\n');
    process.exitCode = 1;
});
module.exports = { terminalCategory, workerEnvironment, witnessBytes, profileIdentity, readWitness, verifyOwnedClosure };
