import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { once } from 'node:events';

assert.equal(process.version, 'v24.21.0');
assert.equal(process.arch, 'arm64');
assert.equal(process.platform, 'darwin');
const control = fs.realpathSync(process.argv[2]);
const p = fs.realpathSync(process.argv[3]);
const allowed = path.join(p, 'allowed');
const outside = path.join(p, 'outside');
const profile = path.join(p, 'scope.sb');
const fixture = path.join(p, 'input');
for (const a of [allowed, outside]) fs.mkdirSync(a, { mode: 0o700 });
fs.writeFileSync(fixture, 'read-only input\n', { flag: 'wx' });
fs.writeFileSync(profile, `(version 1)
(allow default)
(deny network*)
(deny file-write*)
(allow file-write* (subpath ${JSON.stringify(allowed)}))
`, { flag: 'wx' });
const server = net.createServer(socket => socket.end());
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const args = [fixture, allowed, outside, String(server.address().port)];
const env = { PATH: '/usr/bin:/bin', HOME: allowed, TMPDIR: allowed + '/', TZ: 'UTC', LANG: 'C' };
try {
    const invoke = async (command, argv) => {
        const child = spawn(command, argv, { env, cwd: allowed, stdio: 'inherit' });
        let timeout;
        try {
            await Promise.race([
                once(child, 'exit').then(([code, signal]) => assert.deepEqual([code, signal], [0, null])),
                new Promise((_, reject) => { timeout = setTimeout(() => {
                    child.kill('SIGKILL'); reject(new Error('scope control timed out'));
                }, 9000); }),
            ]);
        } finally { clearTimeout(timeout); }
    };
    await invoke(process.execPath, [control, 'baseline', ...args]);
    assert.equal(fs.readFileSync(path.join(outside, 'marker'), 'utf8'), 'baseline');
    fs.writeFileSync(path.join(p, 'baseline-ok'), 'ok', { flag: 'wx' });
    fs.unlinkSync(path.join(outside, 'marker'));
    const digestBefore = fs.readFileSync(fixture);
    const tool = '/usr/bin/sandbox-exec';
    // Use Node's native access check rather than depending on a second utility path.
    assert.ok(fs.statSync(tool).isFile());
    fs.accessSync(tool, fs.constants.X_OK);
    fs.writeFileSync(path.join(p, 'tool-ok'), 'ok', { flag: 'wx' });
    const checkProfile = spawnSync(tool, ['-f', profile, '/usr/bin/true'], { env, timeout: 4000 });
    assert.ifError(checkProfile.error);
    assert.equal(checkProfile.status, 0);
    fs.writeFileSync(path.join(p, 'profile-ok'), 'ok', { flag: 'wx' });
    await invoke(tool, ['-f', profile, process.execPath, control, 'restricted', ...args]);
    assert.deepEqual(fs.readFileSync(fixture), digestBefore);
    assert.deepEqual(fs.readdirSync(outside), []);
    assert.deepEqual(fs.readdirSync(allowed).sort(),         ['baseline', 'descendant', 'descendant-net-denied', 'descendant-outside-denied',
            'restricted', 'restricted-net-denied', 'restricted-outside-denied']);
} finally { server.close(); }
