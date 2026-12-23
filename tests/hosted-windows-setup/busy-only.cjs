'use strict';
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { createHash } = require('node:crypto');
const { constants, createReadStream, promises: fs, realpathSync } = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const selected = 'native-busy-payload';
const imageLeaf = 'Diagnostic Hub.exe';
const initial = 'HUB_PACKAGED_WIN32_BUSY_OBSERVER positive=owned negative=unseen releaseAcceptance=false';
const settled = 'HUB_ASSISTED_SETUP_NATIVE_BUSY_OBSERVER_VERIFIED releaseAcceptance=false';
const digest = (data) => createHash('sha256').update(data).digest('hex');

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
    assert(path.win32.isAbsolute(root) && path.win32.normalize(root) === root &&
        /^HubAssistedSetupCI-[a-f0-9]{32}$/.test(path.basename(root)));
    assert.equal(realpathSync.native(root).toLowerCase(), root.toLowerCase());
    const source = path.resolve('release/win-unpacked');
    const rows = await walk(source);
    const target = path.join(root, selected);
    await fs.mkdir(target);
    for (const row of rows) {
        const destination = path.join(target, row.relative);
        if (row.type === 'directory') await fs.mkdir(destination);
        else await fs.copyFile(path.join(source, row.relative), destination, constants.COPYFILE_EXCL);
    }
    assert.deepEqual(await walk(source), rows);
    assert.deepEqual(await walk(target), rows);
    const bytes = Buffer.from(JSON.stringify(rows) + '\n', 'utf8');
    assert(bytes.length <= 2 * 1024 ** 2);
    await fs.writeFile(path.join(root, selected + '.json'), bytes, { flag:'wx' });
    process.stdout.write(digest(bytes) + '\n');
}

async function observe(expected) {
    assert(/^[0-9a-f]{64}$/.test(expected));
    const root = __dirname;
    assert(/^HubAssistedSetupCI-[a-f0-9]{32}$/.test(path.basename(root)));
    const manifest = await fs.open(path.join(root, selected + '.json'), 'r');
    let bytes;
    try {
        const stat = await manifest.stat();
        assert(stat.isFile() && stat.nlink === 1 && stat.size > 0 && stat.size <= 2 * 1024 ** 2);
        bytes = await manifest.readFile();
        assert.equal(bytes.length, stat.size);
    } finally { await manifest.close(); }
    assert.equal(digest(bytes), expected);
    const rows = JSON.parse(bytes.toString('utf8'));
    const directory = path.join(root, selected);
    assert.deepEqual(await walk(directory), rows);
    const image = path.join(directory, imageLeaf);
    const scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'hub-busy-only-'));
    const profile = path.join(scratch, 'hub-busy-worker-profile');
    await fs.mkdir(profile);
    assert.equal(realpathSync.native(profile).toLowerCase(), profile.toLowerCase());
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
        /^(?:systemroot|windir|temp|tmp|userprofile|appdata|localappdata)$/i.test(key)));
    await new Promise((resolve, reject) => {
        const deadline = performance.now() + 15000;
        const child = spawn(image, ['--user-data-dir=' + profile, '--diagnostic-hub-setup-busy-observer'], {
            cwd: directory, env, shell:false, windowsHide:true, stdio:['ignore','pipe','pipe'],
        });
        let bad = false, late = false, exitZero = false, seen = 0;
        const parts = [];
        const mark = setTimeout(() => { late = true; }, 15000);
        child.on('error', () => { bad = true; });
        child.stdout.on('error', () => { bad = true; });
        child.stderr.on('error', () => { bad = true; });
        child.stderr.on('data', () => { bad = true; });
        child.stdout.on('data', (b) => {
            if (bad || late) return;
            seen += b.length;
            if (seen > 128) { bad = true; return; }
            parts.push(b);
        });
        child.once('exit', (code, signal) => { exitZero = code === 0 && signal === null; });
        child.once('close', (code, signal) => {
            clearTimeout(mark);
            const line = Buffer.concat(parts).toString('latin1');
            if (bad || late || performance.now() >= deadline ||
                !exitZero || code !== 0 || signal !== null ||
                (line !== initial + '\n' && line !== initial + '\r\n')) {
                reject(Error('Native busy worker observation refused.'));
            } else resolve();
        });
    });
    assert.deepEqual(await walk(directory), rows);
    process.stdout.write(settled + '\n');
}

(async () => {
    assert(process.platform === 'win32' && process.arch === 'x64');
    const [mode, input] = process.argv.slice(2);
    assert.equal(process.argv.length,4);
    if (mode === 'stage') await stage(input);
    else if (mode === 'observe') await observe(input);
    else throw Error('Native busy worker control refused.');
})().catch(() => {
    process.stderr.write('HUB_ASSISTED_SETUP_FAILURE phase=native-busy-observer code=OTHER\n');
    process.exitCode = 1;
});
