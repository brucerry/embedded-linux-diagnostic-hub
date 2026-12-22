import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';

const limit = 512;
const exeLimit = 512 * 1024 ** 2;
const id = /^[1-9][0-9]{0,9}$/;
const sha = /^[a-f0-9]{64}$/;
const held = new Set();
const engines = ['chromium', 'firefox', 'webkit'];

function keys(value, expected) {
    assert.ok(value && typeof value === 'object' && !Array.isArray(value));
    assert.deepEqual(Object.keys(value).sort(), [...expected].sort());
}

export function parseLinuxProcIdentity(raw, pid) {
    assert.ok(Number.isSafeInteger(pid) && pid > 0 && Buffer.isBuffer(raw) && raw.length <= 8192);
    const text = raw.toString('ascii');
    const end = text.lastIndexOf(') ');
    assert.ok(text.startsWith(pid + ' (') && end >= 3);
    const fields = text
        .slice(end + 2)
        .trim()
        .split(/ +/);
    const [state, parent] = fields;
    assert.match(state, /^[A-Za-z]$/);
    assert.match(parent, /^(0|[1-9][0-9]{0,9})$/);
    assert.match(fields[19], /^[1-9][0-9]{0,19}$/);
    return { pid, parent: Number(parent), startTicks: fields[19], state };
}

async function processIdentity(pid) {
    return parseLinuxProcIdentity(await fs.readFile('/proc/' + pid + '/stat'), pid);
}

async function namespaceCensus() {
    const pids = (await fs.readdir('/proc')).filter((name) => id.test(name)).map(Number);
    assert.ok(pids.length > 0 && pids.length <= limit);
    return pids.sort((a, b) => a - b);
}

function sameBinary(a, b) {
    assert.ok(a.isFile() && b.isFile());
    for (const key of ['dev', 'ino', 'size', 'mode', 'uid', 'gid', 'nlink', 'mtimeNs', 'ctimeNs'])
        assert.equal(a[key], b[key], 'Selected executable object changed.');
}

async function readDirectExecutable(pid, anchor) {
    const link = '/proc/' + pid + '/exe';
    const executable = await fs.readlink(link);
    assert.ok(path.posix.isAbsolute(executable) && !executable.endsWith(' (deleted)'));
    assert.equal(await fs.realpath(executable), executable);
    const before = await fs.stat(link, { bigint: true });
    sameBinary(before, await fs.lstat(executable, { bigint: true }));
    assert.ok(before.size > 0n && before.size <= BigInt(exeLimit) && before.mode & 0o111n);
    const handle = await fs.open(executable, constants.O_RDONLY | constants.O_NOFOLLOW);
    const hash = createHash('sha256');
    let total = 0;
    try {
        sameBinary(before, await handle.stat({ bigint: true }));
        const chunk = Buffer.alloc(65536);
        for (;;) {
            const { bytesRead } = await handle.read(chunk, 0, chunk.length, total);
            if (bytesRead === 0) break;
            total += bytesRead;
            assert.ok(total <= Number(before.size));
            hash.update(chunk.subarray(0, bytesRead));
        }
        assert.equal(total, Number(before.size));
        sameBinary(before, await handle.stat({ bigint: true }));
        sameBinary(before, await fs.stat(link, { bigint: true }));
        sameBinary(before, await fs.lstat(executable, { bigint: true }));
        assert.equal(await fs.readlink(link), executable);
        const after = await processIdentity(pid);
        assert.equal(after.startTicks, anchor.startTicks);
        assert.equal(after.parent, 1);
        assert.notEqual(after.state, 'Z');
    } finally {
        await handle.close();
    }
    return {
        basename: path.posix.basename(executable),
        bytes: total,
        sha256: hash.digest('hex'),
        // Linux native uint64 inode/device can be exposed as signed BigInt by libuv.
        // Preserve all bits in the receipt, while the raw BigInts above enforce equality.
        device: BigInt.asUintN(64, before.dev).toString(),
        inode: BigInt.asUintN(64, before.ino).toString(),
    };
}

function ordinarySuccess(value) {
    keys(value, ['code', 'signal']);
    assert.equal(value.code, 0, 'Direct browser did not exit normally.');
    assert.equal(value.signal, null, 'Signalled browser is not normal retirement.');
}

/** Validates internal semantic consistency only; this does not authenticate source/job/OS identity. */
export function validateLinuxWebRetirement(value, expected) {
    keys(value, [
        'schemaVersion',
        'engine',
        'startupSHA256',
        'namespaceObserver',
        'directBrowser',
        'baselinePids',
        'activePids',
        'postClosePids',
        'sdk',
        'releaseAcceptance',
    ]);
    assert.equal(value.schemaVersion, 1);
    assert.ok(engines.includes(expected.engine));
    assert.equal(value.engine, expected.engine);
    assert.match(expected.startupSHA256, sha);
    assert.equal(value.startupSHA256, expected.startupSHA256);
    const observer = value.namespaceObserver;
    keys(observer, ['pid', 'startTicks', 'namespaceInode']);
    assert.equal(observer.pid, 1);
    assert.match(observer.startTicks, idOfTicks);
    assert.match(observer.namespaceInode, idOfTicks);
    const browser = value.directBrowser;
    keys(browser, ['pid', 'startTicks', 'parent', 'executable', 'exit', 'close']);
    assert.ok(Number.isSafeInteger(browser.pid) && browser.pid > 1);
    assert.match(browser.startTicks, idOfTicks);
    assert.equal(browser.parent, 1);
    keys(browser.executable, ['basename', 'bytes', 'sha256', 'device', 'inode']);
    assert.match(browser.executable.basename, /^[A-Za-z0-9._-]{1,128}$/);
    assert.notEqual(browser.executable.basename, '.');
    assert.notEqual(browser.executable.basename, '..');
    assert.ok(
        Number.isSafeInteger(browser.executable.bytes) &&
            browser.executable.bytes > 0 &&
            browser.executable.bytes <= exeLimit,
    );
    assert.match(browser.executable.sha256, sha);
    assert.match(browser.executable.device, /^(0|[1-9][0-9]{0,19})$/);
    assert.match(browser.executable.inode, idOfTicks);
    ordinarySuccess(browser.exit);
    ordinarySuccess(browser.close);
    assert.deepEqual(value.baselinePids, [[1], [1]]);
    assert.ok(Array.isArray(value.activePids) && value.activePids.length <= limit);
    assert.ok(value.activePids.includes(1) && value.activePids.includes(browser.pid));
    assert.ok(
        value.activePids.every(
            (pid, i, rows) => Number.isSafeInteger(pid) && pid > 0 && (!i || rows[i - 1] < pid),
        ),
    );
    assert.deepEqual(value.postClosePids, [[1], [1]]);
    assert.deepEqual(value.sdk, {
        pageClosed: true,
        contextClosed: true,
        browserDisconnected: true,
        serverClosed: true,
    });
    assert.equal(value.releaseAcceptance, false);
    return Object.freeze({
        status: 'namespace-retirement-observed-unqualified',
        releaseAcceptance: false,
    });
}
const idOfTicks = /^[1-9][0-9]{0,19}$/;

async function assertObserver(anchor) {
    assert.equal(await fs.readlink('/proc/self/ns/pid'), 'pid:[' + anchor.namespaceInode + ']');
    assert.equal(await fs.readlink('/proc/1/ns/pid'), 'pid:[' + anchor.namespaceInode + ']');
    const actual = await processIdentity(1);
    assert.equal(actual.parent, 0);
    assert.equal(actual.startTicks, anchor.startTicks);
}

async function consecutiveEmpty(anchor) {
    const observed = [];
    for (let i = 0; i < 2; i++) {
        if (i) await wait(75);
        await assertObserver(anchor);
        const pids = await namespaceCensus();
        assert.deepEqual(pids, [1], 'PID namespace is not quiescent; no retirement is claimed.');
        observed.push(pids);
    }
    return observed;
}
function oneClose(child, event) {
    return new Promise((resolve) => child.once(event, (code, signal) => resolve({ code, signal })));
}

/** Run from the sole process (PID 1, non-root) in a NEW private Linux PID namespace
 * with a proc mount for that namespace, and one fresh browser; no force-close or retry.
 * The observed process is the direct launcher binary, not an inventory of loaded code.
 */
export async function observeLinuxWebRetirement({ engine, type, observe }) {
    assert.equal(process.platform, 'linux');
    assert.equal(process.pid, 1, 'Browser qualification requires a private PID namespace init.');
    assert.ok(process.getuid() > 0, 'Root browser is unsupported.');
    assert.ok(engines.includes(engine));
    assert.equal(type.name(), engine);
    assert.equal(typeof observe, 'function');
    const match = /^pid:\[([1-9][0-9]{0,19})\]$/.exec(await fs.readlink('/proc/self/ns/pid'));
    assert.ok(match);
    const self = await processIdentity(1);
    const anchor = { pid: 1, startTicks: self.startTicks, namespaceInode: match[1] };
    const baselinePids = await consecutiveEmpty(anchor);
    // Retain each adopted owner before fallible checks or the next acquisition.
    // On a failure, no destructive or second close is attempted.
    const owner = {};
    held.add(owner);
    const server = await type.launchServer({
        headless: true,
        host: '127.0.0.1',
        ...(engine === 'chromium' ? { chromiumSandbox: true, channel: 'chromium' } : {}),
    });
    owner.server = server;
    const child = server.process();
    owner.child = child;
    assert.ok(Number.isSafeInteger(child.pid) && child.pid > 1);
    assert.equal(child.exitCode, null);
    assert.equal(child.signalCode, null);
    const exit = oneClose(child, 'exit'),
        close = oneClose(child, 'close');
    let serverClosed = false;
    server.once('close', () => {
        serverClosed = true;
    });
    assert.ok(
        child.spawnargs.every(
            (arg) => !/^--(?:no-sandbox|disable-setuid-sandbox)(?:=|$)/.test(arg),
        ),
    );
    const first = await processIdentity(child.pid);
    assert.equal(first.parent, 1);
    assert.notEqual(first.state, 'Z');
    const executable = await readDirectExecutable(child.pid, first);
    const endpoint = new URL(server.wsEndpoint());
    assert.equal(endpoint.protocol, 'ws:');
    assert.equal(endpoint.hostname, '127.0.0.1');
    const browser = await type.connect(endpoint.toString());
    owner.browser = browser;
    let browserDisconnected = false;
    browser.once('disconnected', () => {
        browserDisconnected = true;
    });
    const context = await browser.newContext();
    owner.context = context;
    let contextClosed = false;
    context.once('close', () => {
        contextClosed = true;
    });
    const page = await context.newPage();
    owner.page = page;
    let startup, activePids;
    try {
        startup = await observe(page, browser.version());
        assert.ok(Buffer.isBuffer(startup) && startup.length > 0 && startup.length <= 1024 ** 2);
        assert.equal(page.isClosed(), true, 'Startup producer did not retire its admitted page.');
        await assertObserver(anchor);
        activePids = await namespaceCensus();
        assert.ok(activePids.includes(child.pid));
        const current = await processIdentity(child.pid);
        assert.equal(current.parent, 1);
        assert.equal(current.startTicks, first.startTicks);
    } finally {
        await context.close();
        await browser.close();
        await server.close();
    }
    const directExit = await exit,
        directClose = await close;
    assert.equal(browser.isConnected(), false);
    const value = {
        schemaVersion: 1,
        engine,
        startupSHA256: createHash('sha256').update(startup).digest('hex'),
        namespaceObserver: anchor,
        directBrowser: {
            pid: child.pid,
            startTicks: first.startTicks,
            parent: 1,
            executable,
            exit: directExit,
            close: directClose,
        },
        baselinePids,
        activePids,
        postClosePids: await consecutiveEmpty(anchor),
        sdk: { pageClosed: page.isClosed(), contextClosed, browserDisconnected, serverClosed },
        releaseAcceptance: false,
    };
    validateLinuxWebRetirement(value, { engine, startupSHA256: value.startupSHA256 });
    held.delete(owner);
    return { retirement: value, startup };
}
