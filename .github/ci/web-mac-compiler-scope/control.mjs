import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';

const [mode, fixture, writeDir, outside, port] = process.argv.slice(2);
assert.ok(['baseline', 'restricted', 'descendant'].includes(mode));
assert.equal(fs.readFileSync(fixture, 'utf8'), 'read-only input\n');
fs.writeFileSync(writeDir + '/' + mode, mode, { flag: 'wx' });
const writeOutside = () => fs.writeFileSync(outside + '/marker', mode, { flag: 'wx' });
if (mode === 'baseline') writeOutside();
else {
    assert.throws(writeOutside, err => ['EPERM', 'EACCES'].includes(err?.code));
    fs.writeFileSync(writeDir + '/' + mode + '-outside-denied', 'permission denied', { flag: 'wx' });
}
const code = await new Promise((resolve, reject) => {
    const socket = net.createConnection({ host: '127.0.0.1', port: Number(port) });
    socket.setTimeout(2500, () => { socket.destroy(); reject(new Error('socket timed out')); });
    socket.on('connect', () => { socket.end(); resolve('connected'); });
    socket.on('error', err => resolve(err.code));
});
if (mode === 'baseline') assert.equal(code, 'connected');
else {
    assert.ok(['EPERM', 'EACCES'].includes(code), 'expected an explicit socket permission denial');
    fs.writeFileSync(writeDir + '/' + mode + '-net-denied', 'permission denied', { flag: 'wx' });
}
if (mode === 'restricted') {
    const child = spawnSync(process.execPath, [process.argv[1], 'descendant', fixture, writeDir, outside, port],
        { timeout: 5000, stdio: 'inherit' });
    assert.ifError(child.error);
    assert.equal(child.status, 0);
}
