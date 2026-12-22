/** Real kernel custody test; the SDK double and dummy child are NOT a browser/service observation. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import { observeLinuxWebRetirement } from '../scripts/lib/linux-web-namespace-retirement.mjs';

const scenario = process.argv[2];
const reaper = scenario === 'reaper-adopted-zombie';
assert.equal(reaper ? process.ppid : process.pid, 1);
assert.ok(
    ['normal', 'still-active', 'first-failure', 'adopted-zombie', 'reaper-adopted-zombie'].includes(
        scenario,
    ),
);
let additionalChild;
let additionalClose;
const server = new EventEmitter();
const context = new EventEmitter();
const browser = new EventEmitter();
const page = {
    closed: false,
    isClosed() {
        return this.closed;
    },
};
context.newPage = async () => page;
context.close = async () => {
    context.emit('close');
};
browser.version = () => 'test-only';
browser.newContext = async () => context;
browser.connected = true;
browser.isConnected = () => browser.connected;
browser.close = async () => {
    browser.connected = false;
    browser.emit('disconnected');
};
const type = {
    name: () => 'firefox',
    async launchServer() {
        const child = spawn('/usr/bin/sleep', ['0.75'], { stdio: 'ignore' });
        const closed = once(child, 'close');
        await once(child, 'spawn');
        server.process = () => child;
        server.wsEndpoint = () => 'ws://127.0.0.1:12345/test-only';
        server.close = async () => {
            await closed;
            server.emit('close');
        };
        return server;
    },
    async connect() {
        return browser;
    },
};
let phase, failedCensus;
const observed = observeLinuxWebRetirement({
    engine: 'firefox',
    onPhase(value) {
        phase = value;
    },
    onCensusFailure(value) {
        failedCensus = value;
    },
    type,
    provisionalReaperChild: reaper,
    async observe() {
        if (scenario === 'still-active') {
            additionalChild = spawn('/usr/bin/sleep', ['1.5'], { stdio: 'ignore' });
            additionalClose = once(additionalChild, 'close');
            await once(additionalChild, 'spawn');
        }
        if (scenario === 'adopted-zombie' || reaper) {
            // First process exits, leaving a harmless briefly sleeping child to PID 1.
            const parent = spawn(
                '/usr/bin/python3',
                [
                    '-I',
                    '-B',
                    '-c',
                    'import os,time\npid=os.fork()\nif pid == 0: time.sleep(.15)\nos._exit(0)',
                ],
                { stdio: 'ignore' },
            );
            assert.deepEqual(await once(parent, 'close'), [0, null]);
        }
        if (scenario === 'first-failure') throw Error('test-first-observation-failure');
        page.closed = true;
        return Buffer.from('not a startup receipt');
    },
});
if (scenario === 'normal' || reaper) {
    const result = await observed;
    assert.equal(result.retirement.directBrowser.executable.basename, 'sleep');
    assert.equal(result.retirement.releaseAcceptance, false);
    if (reaper) {
        assert.equal(result.retirement.schemaVersion, 2);
        assert.equal(result.retirement.postClosePids, null);
    }
} else if (scenario === 'still-active') {
    await assert.rejects(observed, /namespace is not quiescent/);
    assert.equal(phase, 'post-close-census');
    assert.ok(failedCensus.adoptedLive > 0);
    assert.equal(failedCensus.adoptedZombie, 0);
    assert.deepEqual(await additionalClose, [0, null]);
} else if (scenario === 'adopted-zombie') {
    await assert.rejects(observed, /namespace is not quiescent/);
    assert.equal(phase, 'post-close-census');
    assert.equal(failedCensus.adoptedZombie, 1);
    assert.equal(failedCensus.adoptedLive, 0);
    assert.equal(failedCensus.changed, false);
} else {
    await assert.rejects(observed, /test-first-observation-failure/);
    assert.equal(phase, 'archive-startup-observation');
}
console.log('Physical kernel namespace probe passed; browser and startup are test doubles.');
