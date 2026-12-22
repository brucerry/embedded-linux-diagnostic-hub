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

const failurePhases = new Set([
    'cli-admission',
    'selected-archive',
    'coherent-job-selection',
    'output-directory',
    'namespace-admission',
    'baseline-census',
    'engine-launch',
    'direct-child-handle',
    'sandbox-argv',
    'direct-child-stat',
    'direct-executable-link',
    'direct-executable-stat',
    'direct-executable-descriptor',
    'direct-executable-recheck',
    'loopback-endpoint',
    'engine-connect',
    'private-context',
    'private-page',
    'archive-startup-observation',
    'active-namespace-census',
    'sdk-context-close',
    'sdk-browser-disconnect',
    'sdk-server-close',
    'direct-child-exit-close',
    'post-close-census',
    'receipt-consistency',
    'retain-startup',
    'retain-retirement',
    'output-custody',
]);

/** Fixed diagnostic labels only. Callers never include raw errors, paths or process output. */
export function webRetirementFailureTag(engine, phase) {
    return (
        'WEB_RETIREMENT_ENGINE=' +
        (engines.includes(engine) ? engine : 'unclassified') +
        ' WEB_RETIREMENT_PHASE=' +
        (failurePhases.has(phase) ? phase : 'unclassified')
    );
}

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

async function readDirectExecutable(pid, anchor, mark) {
    const link = '/proc/' + pid + '/exe';
    mark('direct-executable-link');
    const executable = await fs.readlink(link);
    assert.ok(path.posix.isAbsolute(executable) && !executable.endsWith(' (deleted)'));
    assert.equal(await fs.realpath(executable), executable);
    mark('direct-executable-stat');
    const before = await fs.stat(link, { bigint: true });
    sameBinary(before, await fs.lstat(executable, { bigint: true }));
    assert.ok(before.size > 0n && before.size <= BigInt(exeLimit) && before.mode & 0o111n);
    mark('direct-executable-descriptor');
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
        mark('direct-executable-recheck');
        sameBinary(before, await fs.stat(link, { bigint: true }));
        sameBinary(before, await fs.lstat(executable, { bigint: true }));
        assert.equal(await fs.readlink(link), executable);
        const after = await processIdentity(pid);
        assert.equal(after.startTicks, anchor.startTicks);
        assert.equal(after.parent, anchor.parent);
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
    const provisional = value?.schemaVersion === 2;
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
        ...(provisional ? ['scope'] : []),
    ]);
    const expectedVersion = expected.provisional === true ? 2 : 1;
    assert.equal(value.schemaVersion, expectedVersion);
    if (provisional) assert.equal(value.scope, 'direct-browser-only-awaiting-pid1-proof');
    assert.ok(engines.includes(expected.engine));
    assert.equal(value.engine, expected.engine);
    assert.match(expected.startupSHA256, sha);
    assert.equal(value.startupSHA256, expected.startupSHA256);
    const observer = value.namespaceObserver;
    keys(observer, [
        'pid',
        'startTicks',
        'namespaceInode',
        ...(provisional ? ['reaperStartTicks'] : []),
    ]);
    if (provisional) {
        assert.ok(Number.isSafeInteger(observer.pid) && observer.pid > 1);
        assert.match(observer.reaperStartTicks, idOfTicks);
    } else assert.equal(observer.pid, 1);
    assert.match(observer.startTicks, idOfTicks);
    assert.match(observer.namespaceInode, idOfTicks);
    const browser = value.directBrowser;
    keys(browser, ['pid', 'startTicks', 'parent', 'executable', 'exit', 'close']);
    assert.ok(Number.isSafeInteger(browser.pid) && browser.pid > 1);
    assert.match(browser.startTicks, idOfTicks);
    assert.equal(browser.parent, observer.pid);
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
    const idle = provisional ? [1, observer.pid] : [1];
    assert.deepEqual(value.baselinePids, [idle, idle]);
    assert.ok(Array.isArray(value.activePids) && value.activePids.length <= limit);
    assert.ok(value.activePids.includes(1) && value.activePids.includes(browser.pid));
    assert.ok(
        value.activePids.every(
            (pid, i, rows) => Number.isSafeInteger(pid) && pid > 0 && (!i || rows[i - 1] < pid),
        ),
    );
    if (provisional) {
        assert.equal(value.postClosePids, null);
        assert.ok(value.activePids.includes(observer.pid));
    } else assert.deepEqual(value.postClosePids, [[1], [1]]);
    assert.deepEqual(value.sdk, {
        pageClosed: true,
        contextClosed: true,
        browserDisconnected: true,
        serverClosed: true,
    });
    assert.equal(value.releaseAcceptance, false);
    return Object.freeze({
        status: provisional
            ? 'direct-browser-only-awaiting-pid1-proof'
            : 'namespace-retirement-observed-unqualified',
        releaseAcceptance: false,
    });
}
const idOfTicks = /^[1-9][0-9]{0,19}$/;

async function assertObserver(anchor) {
    assert.equal(await fs.readlink('/proc/self/ns/pid'), 'pid:[' + anchor.namespaceInode + ']');
    assert.equal(await fs.readlink('/proc/1/ns/pid'), 'pid:[' + anchor.namespaceInode + ']');
    const actual = await processIdentity(1);
    assert.equal(actual.parent, 0);
    assert.equal(actual.startTicks, anchor.reaperStartTicks ?? anchor.startTicks);
    if (anchor.pid !== 1) {
        const child = await processIdentity(anchor.pid);
        assert.equal(child.startTicks, anchor.startTicks);
        assert.equal(child.parent, 1);
    }
}

const censusKeys = ['adoptedZombie', 'otherZombie', 'adoptedLive', 'otherLive', 'unknown'];
export function webCensusFailureTag(value) {
    if (!value) return 'WEB_CENSUS=not-classified';
    try {
        keys(value, [...censusKeys, 'changed']);
        for (const key of censusKeys)
            assert.ok(Number.isSafeInteger(value[key]) && value[key] >= 0 && value[key] < limit);
        assert.ok(censusKeys.reduce((sum, key) => sum + value[key], 0) < limit);
        assert.equal(typeof value.changed, 'boolean');
    } catch {
        return 'WEB_CENSUS=not-classified';
    }
    return (
        'WEB_CENSUS=' +
        censusKeys.map((key) => key + ':' + value[key]).join(',') +
        ',changed:' +
        (value.changed ? 'yes' : 'no')
    );
}

/** Read-only failure classification. No raw PID, executable, command line, path or state text
 * is retained in the log. This classification cannot admit a nonempty namespace. */
async function classifyNonemptyNamespace(pids) {
    const counts = Object.fromEntries(censusKeys.map((key) => [key, 0]));
    let changed = false;
    for (const pid of pids.filter((pid) => pid !== 1)) {
        try {
            const first = await processIdentity(pid),
                last = await processIdentity(pid);
            if (
                first.startTicks !== last.startTicks ||
                first.parent !== last.parent ||
                (first.state === 'Z') !== (last.state === 'Z')
            ) {
                counts.unknown++;
                changed = true;
            } else if (last.state === 'Z') {
                counts[last.parent === 1 ? 'adoptedZombie' : 'otherZombie']++;
            } else if (['X', 'x'].includes(last.state)) {
                counts.unknown++;
            } else {
                counts[last.parent === 1 ? 'adoptedLive' : 'otherLive']++;
            }
        } catch {
            // A racing/inaccessible process does not prove exit or normal retirement.
            counts.unknown++;
        }
    }
    try {
        const last = await namespaceCensus();
        changed ||= last.length !== pids.length || last.some((pid, i) => pid !== pids[i]);
    } catch {
        changed = true;
    }
    return { ...counts, changed };
}

async function consecutiveEmpty(anchor, onCensusFailure) {
    const observed = [];
    const expected = anchor.pid === 1 ? [1] : [1, anchor.pid];
    for (let i = 0; i < 2; i++) {
        if (i) await wait(75);
        await assertObserver(anchor);
        const pids = await namespaceCensus();
        if (pids.length !== expected.length || pids.some((pid, j) => pid !== expected[j]))
            onCensusFailure(await classifyNonemptyNamespace(pids));
        assert.deepEqual(
            pids,
            expected,
            'PID namespace is not quiescent; no retirement is claimed.',
        );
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
export async function observeLinuxWebRetirement({
    engine,
    type,
    observe,
    onPhase = () => {},
    onCensusFailure = () => {},
    provisionalReaperChild = false,
}) {
    let firstFailed = false;
    const mark = (phase) => {
        if (!firstFailed) onPhase(phase);
    };
    mark('namespace-admission');
    assert.equal(process.platform, 'linux');
    if (provisionalReaperChild)
        assert.ok(process.pid > 1 && process.ppid === 1, 'Require direct PID1-owned observer.');
    else
        assert.equal(
            process.pid,
            1,
            'Browser qualification requires a private PID namespace init.',
        );
    assert.ok(process.getuid() > 0, 'Root browser is unsupported.');
    assert.ok(engines.includes(engine));
    assert.equal(type.name(), engine);
    assert.equal(typeof observe, 'function');
    const match = /^pid:\[([1-9][0-9]{0,19})\]$/.exec(await fs.readlink('/proc/self/ns/pid'));
    assert.ok(match);
    const self = await processIdentity(process.pid);
    const anchor = {
        pid: process.pid,
        startTicks: self.startTicks,
        namespaceInode: match[1],
        ...(provisionalReaperChild
            ? { reaperStartTicks: (await processIdentity(1)).startTicks }
            : {}),
    };
    mark('baseline-census');
    const baselinePids = await consecutiveEmpty(anchor, onCensusFailure);
    // Retain each adopted owner before fallible checks or the next acquisition.
    // On a failure, no destructive or second close is attempted.
    const owner = {};
    held.add(owner);
    mark('engine-launch');
    const server = await type.launchServer({
        headless: true,
        host: '127.0.0.1',
        ...(engine === 'chromium' ? { chromiumSandbox: true, channel: 'chromium' } : {}),
    });
    owner.server = server;
    mark('direct-child-handle');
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
    mark('sandbox-argv');
    assert.ok(
        child.spawnargs.every(
            (arg) => !/^--(?:no-sandbox|disable-setuid-sandbox)(?:=|$)/.test(arg),
        ),
    );
    mark('direct-child-stat');
    const first = await processIdentity(child.pid);
    assert.equal(first.parent, anchor.pid);
    assert.notEqual(first.state, 'Z');
    const executable = await readDirectExecutable(child.pid, first, mark);
    mark('loopback-endpoint');
    const endpoint = new URL(server.wsEndpoint());
    assert.equal(endpoint.protocol, 'ws:');
    assert.equal(endpoint.hostname, '127.0.0.1');
    mark('engine-connect');
    const browser = await type.connect(endpoint.toString());
    owner.browser = browser;
    let browserDisconnected = false;
    browser.once('disconnected', () => {
        browserDisconnected = true;
    });
    mark('private-context');
    const context = await browser.newContext();
    owner.context = context;
    let contextClosed = false;
    context.once('close', () => {
        contextClosed = true;
    });
    mark('private-page');
    const page = await context.newPage();
    owner.page = page;
    let startup, activePids;
    try {
        mark('archive-startup-observation');
        const sample = async () => {
            const verify = async () => {
                const row = await processIdentity(child.pid);
                assert.equal(row.parent, first.parent);
                assert.equal(row.startTicks, first.startTicks);
                assert.ok(!['Z', 'X'].includes(row.state));
            };
            await verify();
            const statusHandle = await fs.open(
                '/proc/' + child.pid + '/status',
                constants.O_RDONLY | constants.O_NOFOLLOW,
            );
            let raw;
            try {
                const bytes = Buffer.alloc(65537);
                let offset = 0;
                while (offset < bytes.length) {
                    const result = await statusHandle.read(
                        bytes,
                        offset,
                        bytes.length - offset,
                        null,
                    );
                    if (!result.bytesRead) break;
                    offset += result.bytesRead;
                }
                assert.ok(offset > 0 && offset < bytes.length);
                raw = bytes.subarray(0, offset).toString('ascii');
            } finally {
                await statusHandle.close();
            }
            await verify();
            const rows = [...raw.matchAll(/^VmRSS:\s+(\d+) kB$/gm)];
            assert.equal(rows.length, 1);
            const bytes = Number(rows[0][1]) * 1024;
            assert.ok(Number.isSafeInteger(bytes) && bytes > 0);
            return {
                role: 'direct-browser-process-only',
                pid: child.pid,
                startTicks: first.startTicks,
                rssBytes: bytes,
            };
        };
        startup = await observe(page, browser.version(), sample);
        assert.ok(Buffer.isBuffer(startup) && startup.length > 0 && startup.length <= 1024 ** 2);
        assert.equal(page.isClosed(), true, 'Startup producer did not retire its admitted page.');
        mark('active-namespace-census');
        await assertObserver(anchor);
        activePids = await namespaceCensus();
        assert.ok(activePids.includes(child.pid));
        const current = await processIdentity(child.pid);
        assert.equal(current.parent, anchor.pid);
        assert.equal(current.startTicks, first.startTicks);
    } catch (error) {
        firstFailed = true; // Do not hide the originating failure behind later closure.
        throw error;
    } finally {
        mark('sdk-context-close');
        await context.close();
        mark('sdk-browser-disconnect');
        await browser.close();
        mark('sdk-server-close');
        await server.close();
    }
    mark('direct-child-exit-close');
    const directExit = await exit,
        directClose = await close;
    ordinarySuccess(directExit);
    ordinarySuccess(directClose);
    assert.equal(browser.isConnected(), false);
    mark('post-close-census');
    const value = {
        schemaVersion: provisionalReaperChild ? 2 : 1,
        ...(provisionalReaperChild ? { scope: 'direct-browser-only-awaiting-pid1-proof' } : {}),
        engine,
        startupSHA256: createHash('sha256').update(startup).digest('hex'),
        namespaceObserver: anchor,
        directBrowser: {
            pid: child.pid,
            startTicks: first.startTicks,
            parent: anchor.pid,
            executable,
            exit: directExit,
            close: directClose,
        },
        baselinePids,
        activePids,
        postClosePids: provisionalReaperChild
            ? null
            : await consecutiveEmpty(anchor, onCensusFailure),
        sdk: { pageClosed: page.isClosed(), contextClosed, browserDisconnected, serverClosed },
        releaseAcceptance: false,
    };
    mark('receipt-consistency');
    validateLinuxWebRetirement(value, {
        engine,
        startupSHA256: value.startupSHA256,
        provisional: provisionalReaperChild,
    });
    held.delete(owner);
    return { retirement: value, startup };
}
