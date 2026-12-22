import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { lstatSync, realpathSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';

const marker = Buffer.from('HUB_OWNED_PTY_READY\r\n');
const retained = new Set();

/** Native capability for exactly one already-owned SSH2 channel, never arbitrary exec/input. */
export function createNativeGatewayPtyOwner(helper, observe = () => {}) {
    assert.equal(process.platform, 'linux');
    assert.equal(path.normalize(helper), helper);
    assert.equal(realpathSync(helper), helper);
    const info = lstatSync(helper);
    assert.ok(info.isFile() && !info.isSymbolicLink() && info.uid === process.getuid());
    assert.equal(path.basename(helper), 'gateway-linux-pty-owner.py');
    let started = false,
        authorized = false,
        delivered = false;
    return Object.freeze({
        authorizeDisconnect() {
            assert.ok(started && delivered && !authorized);
            authorized = true;
        },
        start(channel) {
            assert.ok(!started && channel && typeof channel.on === 'function');
            started = true;
            const held = { channel, child: null };
            retained.add(held);
            return new Promise((resolve, reject) => {
                let failed = false,
                    pid,
                    start,
                    exited,
                    childClosed,
                    inputFinished = false;
                let peerEof = false,
                    peerClose = false,
                    sentEof = false,
                    stdoutEnd = false,
                    stderrEnd = false;
                let output = Buffer.alloc(0);
                const fail = () => {
                    if (!failed) {
                        failed = true;
                        observe('terminal-native-nonpass');
                        reject(Error('Native terminal helper or peer custody is uncertain.'));
                    }
                };
                const join = () => {
                    if (!(
                        peerEof &&
                        peerClose &&
                        childClosed &&
                        stdoutEnd &&
                        stderrEnd &&
                        inputFinished
                    ))
                        return;
                    if (
                        !authorized ||
                        !delivered ||
                        !exited ||
                        exited[0] !== 0 ||
                        exited[1] !== null ||
                        childClosed[0] !== 0 ||
                        childClosed[1] !== null ||
                        !start ||
                        existsSync('/proc/' + pid)
                    )
                        fail();
                    if (!failed) {
                        retained.delete(held);
                        observe('terminal-native-joined');
                        resolve();
                    }
                };
                const requestOrdinaryEof = () => {
                    if (sentEof) return;
                    sentEof = true;
                    try {
                        held.child.stdin.end();
                    } catch {
                        fail();
                    }
                };
                const watch = (target, name, callback) =>
                    target.on(name, (...args) => {
                        try {
                            callback(...args);
                            join();
                        } catch {
                            fail();
                        }
                    });
                watch(channel, 'data', (bytes) => {
                    if (bytes.length) fail();
                });
                watch(channel, 'error', fail);
                watch(channel, 'end', () => {
                    if (peerEof || !authorized || !delivered) fail();
                    peerEof = true;
                    observe('terminal-native-ssh-eof');
                    requestOrdinaryEof();
                });
                watch(channel, 'close', () => {
                    if (peerClose || !authorized || !delivered) fail();
                    peerClose = true;
                    observe('terminal-native-ssh-close');
                    requestOrdinaryEof();
                });
                try {
                    const child = spawn('/usr/bin/python3', ['-I', '-B', helper], {
                        env: { PATH: '/usr/bin:/bin', LC_ALL: 'C' },
                        stdio: ['pipe', 'pipe', 'pipe'],
                    });
                    held.child = child;
                    pid = child.pid;
                    assert.ok(Number.isSafeInteger(pid) && pid > 1);
                    const stat = readFileSync('/proc/' + pid + '/stat', 'utf8');
                    const fields = stat
                        .slice(stat.lastIndexOf(')') + 2)
                        .trim()
                        .split(/\s+/);
                    assert.equal(fields[1], String(process.pid));
                    assert.match(fields[19], /^[1-9][0-9]*$/);
                    start = fields[19];
                    observe('terminal-native-child');
                    watch(child, 'error', fail);
                    watch(child, 'exit', (code, signal) => {
                        if (exited || !authorized || !sentEof) fail();
                        exited = [code, signal];
                    });
                    watch(child, 'close', (code, signal) => {
                        if (childClosed) fail();
                        childClosed = [code, signal];
                    });
                    watch(child.stdin, 'finish', () => {
                        inputFinished = true;
                    });
                    watch(child.stdin, 'error', fail);
                    watch(child.stdout, 'error', fail);
                    watch(child.stderr, 'error', fail);
                    watch(child.stdout, 'end', () => {
                        stdoutEnd = true;
                    });
                    watch(child.stderr, 'end', () => {
                        stderrEnd = true;
                    });
                    watch(child.stderr, 'data', () => {
                        fail();
                    });
                    watch(child.stdout, 'data', (bytes) => {
                        if (
                            failed ||
                            authorized ||
                            peerClose ||
                            delivered ||
                            output.length + bytes.length > marker.length
                        )
                            return fail();
                        output = Buffer.concat([output, bytes]);
                        if (!marker.subarray(0, output.length).equals(output)) return fail();
                        if (output.equals(marker))
                            channel.write(marker, (error) => {
                                if (error || delivered || peerClose) return fail();
                                delivered = true;
                                observe('terminal-native-marker');
                            });
                    });
                    channel.resume();
                } catch {
                    fail();
                }
            });
        },
    });
}
