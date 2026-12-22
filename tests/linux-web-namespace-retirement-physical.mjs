/** Real kernel custody test; the SDK double and dummy child are NOT a browser/service observation. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import { observeLinuxWebRetirement } from '../scripts/lib/linux-web-namespace-retirement.mjs';

assert.equal(process.pid, 1);
const scenario = process.argv[2];
assert.ok(['normal', 'still-active', 'first-failure'].includes(scenario));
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
let phase;
const observed = observeLinuxWebRetirement({
    engine: 'firefox',
    onPhase(value) {
        phase = value;
    },
    type,
    async observe() {
        if (scenario === 'still-active') {
            additionalChild = spawn('/usr/bin/sleep', ['1.5'], { stdio: 'ignore' });
            additionalClose = once(additionalChild, 'close');
            await once(additionalChild, 'spawn');
        }
        if (scenario === 'first-failure') throw Error('test-first-observation-failure');
        page.closed = true;
        return Buffer.from('not a startup receipt');
    },
});
if (scenario === 'normal') {
    const result = await observed;
    assert.equal(result.retirement.directBrowser.executable.basename, 'sleep');
    assert.equal(result.retirement.releaseAcceptance, false);
} else if (scenario === 'still-active') {
    await assert.rejects(observed, /namespace is not quiescent/);
    assert.equal(phase, 'post-close-census');
    assert.deepEqual(await additionalClose, [0, null]);
} else {
    await assert.rejects(observed, /test-first-observation-failure/);
    assert.equal(phase, 'archive-startup-observation');
}
console.log('Physical kernel namespace probe passed; browser and startup are test doubles.');
