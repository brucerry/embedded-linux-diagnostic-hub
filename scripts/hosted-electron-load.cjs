const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
assert.equal(process.platform, 'linux');
assert.equal(process.arch, 'x64');
assert.equal(process.versions.electron, '44.5.1');
assert.ok(process.getuid() > 0 && process.getuid() === process.geteuid());
assert.equal(process.env.ELECTRON_RUN_AS_NODE, '1');
const root = process.argv[2];
assert.equal(process.execPath, path.join(root, 'vendor/electron'));
assert.equal(fs.readlinkSync('/proc/self/exe'), process.execPath);
const selected = path.join(root, 'diagnostic_hub_rename_noreplace.node');
const digest = fs.readFileSync(path.join(root, 'helper-build.sha256'), 'utf8').trim();
assert.match(digest, /^[a-f0-9]{64}$/);
const fd = fs.openSync(selected, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
try {
    const before = fs.fstatSync(fd);
    assert.ok(before.isFile() && before.uid === process.getuid() && before.nlink === 1);
    const read = () => {
        const buffer = Buffer.alloc(before.size);
        assert.equal(fs.readSync(fd, buffer, 0, buffer.length, 0), buffer.length);
        return buffer;
    };
    assert.equal(sha(read()), digest);
    assert.equal(fs.realpathSync('/proc/self/fd/' + fd), selected);
    const addon = { exports: {} };
    process.dlopen(addon, '/proc/self/fd/' + fd,
        os.constants.dlopen.RTLD_NOW | os.constants.dlopen.RTLD_LOCAL);
    const after = fs.fstatSync(fd);
    for (const key of ['dev','ino','size','mtimeMs','ctimeMs']) assert.equal(after[key], before[key]);
    assert.equal(sha(read()), digest);
    const api = addon.exports;
    assert.deepEqual(Object.keys(api).sort(),
        ['abiVersion','arch','napiVersion','platform','renameNoReplace','statusVersion','unlinkOwned']);
    assert.equal(api.abiVersion, 2);
    assert.equal(api.napiVersion, 8);
    assert.equal(api.statusVersion, 1);
    assert.equal(api.platform, 'linux');
    assert.equal(api.arch, 'x64');
    assert.equal(typeof api.renameNoReplace, 'function');
    assert.equal(typeof api.unlinkOwned, 'function');
    console.log('Same-job helper loaded in Electron 44.5.1, ABI2 exports verified; no operations invoked');
} finally {
    fs.closeSync(fd);
}
