/** Stock AppImage real journal permission-loss, positive control and normal reopen. */
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import {
    observeAppImageProcess,
} from './fixtures/appimage-native-memory-observation.mjs';
import { constants, readSync, writeSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { _electron } from '@playwright/test';
import { NativeCaptureRepository } from '../src/features/automation/capture/native-repository';
import type { CaptureRpcReply } from '../shared/capture-rpc';
import { CaptureStorageError, CAPTURE_STORAGE, type CaptureRead, type StoredCapture } from '../shared/capture-store';
import type { FileHandle } from 'node:fs/promises';
import { CaptureWriter } from '../shared/capture-writer';
import { verifyPackagedSsh } from '../scripts/verify-shipping-ssh2.cjs';

import { createStockAppImageCensus } from './fixtures/appimage-stock-linux-census.mjs';
const stamp = '2026-12-22T12:00:00.000Z';
let phase = 'inputs';
async function bounded<T>(work: Promise<T>, ms: number, label: string): Promise<T> {
    const stop = new AbortController();
    try {
        return await Promise.race([work, sleep(ms, undefined, { signal: stop.signal }).then(() => {
            throw Error(label);
        })]);
    } finally { stop.abort(); }
}

async function identity(file: string, limit: bigint) {
    const handle = await fs.open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
    const snapshot = (v: Awaited<ReturnType<typeof fs.lstat>> | import('node:fs').BigIntStats) => ({
        dev: v.dev,
        ino: v.ino,
        uid: v.uid,
        size: v.size,
        mode: v.mode,
        nlink: v.nlink,
    });
    try {
        const before = await handle.stat({ bigint: true });
        assert.ok(
            before.isFile() && before.nlink === 1n && before.size > 0n && before.size <= limit,
        );
        const digest = createHash('sha256');
        let len = 0;
        for await (const chunk of handle.createReadStream({ autoClose: false })) {
            len += chunk.length;
            assert.ok(BigInt(len) <= limit);
            digest.update(chunk);
        }
        const pathAfter = await fs.lstat(file, { bigint: true });
        const fdAfter = await handle.stat({ bigint: true });
        for (const after of [pathAfter, fdAfter]) {
            assert.deepEqual(snapshot(after), snapshot(before));
            assert.equal(after.ctimeNs, before.ctimeNs);
            assert.equal(after.mtimeNs, before.mtimeNs);
        }
        assert.equal(BigInt(len), before.size);
        return {
            ...snapshot(before),
            sha256: digest.digest('hex'),
            ctimeNs: before.ctimeNs,
            mtimeNs: before.mtimeNs,
        };
    } finally {
        await handle.close();
    }
}

/** Bounded kernel descriptor access to precisely the process selected by the app. */
async function readProc(pid: number, leaf: 'stat' | 'status', cap: number) {
    assert.ok(Number.isSafeInteger(pid) && pid > 0);
    const handle = await fs.open(
        '/proc/' + pid + '/' + leaf,
        constants.O_RDONLY | constants.O_NOFOLLOW,
    );
    try {
        const buffer = Buffer.alloc(cap + 1);
        let used = 0;
        for (;;) {
            const { bytesRead } = await handle.read(buffer, used, buffer.length - used, null);
            used += bytesRead;
            assert.ok(used <= cap);
            if (!bytesRead) break;
        }
        return new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, used));
    } finally {
        await handle.close();
    }
}
async function ownedRss(pid: number, renderer: boolean) {
    const before = await readProc(pid, 'stat', 8192);
    const status = await readProc(pid, 'status', 32768);
    const after = await readProc(pid, 'stat', 8192);
    if (renderer) {
        assert.match(status, /^NoNewPrivs:[ \t]+1[ \t]*$/m);
        assert.match(status, /^Seccomp:[ \t]+2[ \t]*$/m);
    }
    return observeAppImageProcess(pid, before, status, after);
}

async function main() {
    assert.equal(process.platform, 'linux');
    assert.equal(process.arch, 'x64');
    assert.equal(process.env.GITHUB_ACTIONS, 'true');
    assert.equal(process.env.GITHUB_REPOSITORY, 'brucerry/embedded-linux-diagnostic-hub');
    assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
    assert.equal(process.env.GITHUB_RUN_ATTEMPT, '1');
    assert.equal(process.env.GITHUB_REF, 'refs/heads/ci/v060-appimage-stock-capture-loss-20261222');
    assert.equal(process.env.HUB_TEST_STOCK_REPEAT_PROFILE, 'appimage-stock-write-permission-loss-v1');
    for (const key of ['GITHUB_SHA', 'HUB_TEST_SOURCE_TREE'])
        assert.match(process.env[key] ?? '', /^[a-f0-9]{40}$/);
    assert.match(process.env.GITHUB_RUN_ID ?? '', /^[1-9][0-9]{0,31}$/);
    phase = 'inputs-runner-root';
    const runner = await fs.realpath(process.env.RUNNER_TEMP!);
    const root = await fs.realpath(process.env.HUB_TEST_NATIVE_CANCEL_ROOT!);
    assert.ok(path.dirname(root) === runner);
    assert.match(path.basename(root), /^\.hub-native-cancel-[A-Za-z0-9]+$/);
    const rootStat = await fs.lstat(root);
    assert.ok(
        rootStat.isDirectory() &&
            rootStat.uid === process.getuid!() &&
            (rootStat.mode & 0o777) === 0o700,
    );
    phase = 'inputs-scratch-pristine';
    assert.equal((await fs.readdir(root)).length, 0);
    phase = 'inputs-stock-archive';
    const artifact = await fs.realpath('release/Diagnostic-Hub-linux-x64.AppImage');
    assert.ok(artifact === path.resolve('release/Diagnostic-Hub-linux-x64.AppImage'));
    const imageRequest = process.env.HUB_TEST_NATIVE_CANCEL_APPIMAGE_SHA256 ?? '';
    assert.match(imageRequest, /^[a-f0-9]{64}$/);
    const archive = await identity(artifact, 512n * 1024n * 1024n);
    assert.equal(archive.sha256, imageRequest);

    const profile = path.join(root, 'profile');
    await fs.mkdir(profile, { mode: 0o700 });
    const profileIdentity = await fs.lstat(profile, { bigint: true });
    assert.ok(profileIdentity.isDirectory() && !profileIdentity.isSymbolicLink() &&
        profileIdentity.uid === BigInt(process.getuid!()) && profileIdentity.uid > 0n);
    const catalogDirectory = path.join(profile, 'captures-v1');
    const catalogNames = async () => (await fs.readdir(catalogDirectory))
        .filter((name) => /^\.catalog-[a-f0-9-]{36}\.sqlite$/.test(name));
    const prefix = Buffer.alloc(32768, 0x50),
        rejected = Buffer.alloc(16384, 0x58),
        sound = Buffer.alloc(4096, 0x52);
    const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
    let failedCapture: StoredCapture | undefined, soundCapture: StoredCapture | undefined;
    let journalSHA256: string | undefined, kernelCanary: string | undefined;
    const censusReports: Array<Record<string, unknown>> = [];
    const launches: Array<Record<string, unknown>> = [];
    let binding: Record<string, unknown> | undefined;
    type Stage = 'startup' | 'prefix-joined' | 'loss-joined' | 'positive-joined' |
        'reopened' | 'reopen-cleaned';
    for (const ordinal of [1, 2]) {
    const beforeLaunchProfile = await fs.lstat(profile, { bigint: true });
    assert.ok(beforeLaunchProfile.isDirectory() && !beforeLaunchProfile.isSymbolicLink() &&
        beforeLaunchProfile.dev === profileIdentity.dev && beforeLaunchProfile.ino === profileIdentity.ino &&
        beforeLaunchProfile.uid === profileIdentity.uid && (beforeLaunchProfile.mode & 0o777n) === 0o700n);
    phase = 'launch-spawn';
    const isolatedHome = path.join(root, 'home-' + ordinal),
        isolatedConfig = path.join(root, 'config-' + ordinal);
    for (const directory of [isolatedHome, isolatedConfig])
        await fs.mkdir(directory, { mode: 0o700 });
    const allow = new Set([
        'PATH',
        'TMPDIR',
        'DISPLAY',
        'XAUTHORITY',
        'USER',
        'LOGNAME',
        'LANG',
        'LC_ALL',
    ]);
    const env = Object.fromEntries(
        Object.entries(process.env).filter(
            (item): item is [string, string] => allow.has(item[0]) && typeof item[1] === 'string',
        ),
    );
    const desktop = await _electron.launch({
        executablePath: artifact,
        args: ['--user-data-dir=' + profile, '--disable-background-networking'],
        chromiumSandbox: true,
        env: {
            ...env,
            HOME: isolatedHome,
            XDG_CONFIG_HOME: isolatedConfig,
            APPIMAGE_EXTRACT_AND_RUN: '1',
        },
        timeout: 30000,
    });
    const child = desktop.process();
    const closed = new Promise<{ code: number | null; signal: string | null }>((resolve) =>
        child.once('close', (code, signal) => resolve({ code, signal })),
    );
    let quitSent = false;
    let ownershipVerified = false;
    let possiblyBusy = false;
    const normalClose = async () => {
        assert.ok(ownershipVerified && !possiblyBusy && !quitSent && !journal);
        quitSent = true;
        const timer = new AbortController();
        try {
            assert.deepEqual(
                await Promise.race([
                    (async () => {
                        await desktop.evaluate(({ app }) => {
                            setImmediate(() => app.quit());
                        });
                        return await closed;
                    })(),
                    sleep(15000, undefined, { signal: timer.signal }).then(() => {
                        throw Error('Normal close not observed.');
                    }),
                ]),
                { code: 0, signal: null },
            );
        } finally {
            timer.abort();
        }
    };
    let journal: FileHandle | undefined;
    let originally: import('node:fs').BigIntStats | undefined;
    let restored = false;
    try {
        phase = 'launch-evaluate';
        const live = await desktop.evaluate(({ app }) => ({
            packaged: app.isPackaged,
            version: app.getVersion(),
            pid: process.pid,
            ppid: process.ppid,
            profile: app.getPath('userData'),
            isolatedHome: process.env.HOME,
            profileSwitch: app.commandLine.getSwitchValue('user-data-dir'),
            image: process.env.APPIMAGE,
            unsafeSandboxSwitch: app.commandLine.hasSwitch('no-sandbox'),
            unsafeSandboxEnvironment: Boolean(process.env.ELECTRON_DISABLE_SANDBOX),
        }));
        // The diagnostic may close only its own direct/child-wrapper application and only
        // while its physical profile is on the newly owned runner scratch. Resolve neither
        // arbitrary profiles nor settle an uncertain export merely to make quit succeed.
        const relative = path.relative(root, live.profile);
        const observedProfile =
            relative &&
            relative !== '..' &&
            !relative.startsWith('..' + path.sep) &&
            !path.isAbsolute(relative) &&
            live.profile === path.resolve(live.profile)
                ? await fs.realpath(live.profile).catch(() => undefined)
                : undefined;
        ownershipVerified =
            Number.isSafeInteger(child.pid) &&
            child.pid! > 0 &&
            (live.pid === child.pid || live.ppid === child.pid) &&
            live.isolatedHome === isolatedHome &&
            observedProfile === live.profile;
        phase = 'launch-package';
        assert.equal(live.packaged, true);
        phase = 'launch-version';
        assert.equal(live.version, '0.6.0');
        phase = 'launch-sandbox-switch';
        assert.equal(live.unsafeSandboxSwitch, false);
        phase = 'launch-sandbox-environment';
        assert.equal(live.unsafeSandboxEnvironment, false);
        phase = 'launch-profile-switch';
        assert.ok(live.profileSwitch === profile);
        phase = 'launch-profile';
        assert.ok(observedProfile === profile);
        phase = 'launch-appimage-env';
        assert.ok(live.image && path.isAbsolute(live.image));
        phase = 'launch-appimage-path';
        assert.ok((await fs.realpath(live.image)) === artifact);
        phase = 'launch-owned-child';
        assert.ok(ownershipVerified);
        phase = 'stock-application-frame';
        const page = await desktop.firstWindow({ timeout: 20000 });
        await page.waitForURL('app://bundle/index.html');
        phase = 'memory-ready';
        const profileToken = randomBytes(16).toString('hex');
        const physicalProfile = await fs.lstat(profile, { bigint: true });
        assert.ok(physicalProfile.isDirectory() && !physicalProfile.isSymbolicLink());
        const observedBuild = await desktop.evaluate(({ app }) => ({
            executable: process.execPath,
            asar: app.getAppPath(),
            electron: process.versions.electron,
            chrome: process.versions.chrome,
            node: process.versions.node,
            platform: process.platform,
            arch: process.arch,
            packageApp: app.isPackaged,
        }));
        const executable = await fs.realpath(observedBuild.executable),
            asar = await fs.realpath(observedBuild.asar);
        assert.ok(executable === observedBuild.executable && asar === observedBuild.asar);
        assert.equal(path.basename(asar), 'app.asar');
        assert.ok(
            path.basename(path.dirname(asar)) === 'resources' &&
                path.dirname(path.dirname(asar)) === path.dirname(executable),
        );
        assert.ok((await fs.realpath('/proc/' + live.pid + '/exe')) === executable);
        const executableBytes = await identity(executable, 512n * 1024n * 1024n);
        const asarBytes = await identity(asar, 512n * 1024n * 1024n);
        verifyPackagedSsh(asar);
        const readRuntimeLoader = () =>
            desktop.evaluate(({ app }) => {
                const module = process.getBuiltinModule('node:module');
                if (!module) throw Error('Native Node module API unavailable.');
                const packageRoot = app.getAppPath();
                const expected = packageRoot + '/node_modules/ssh2/lib/index.js';
                const req = module.createRequire(packageRoot + '/package.json');
                const found = req.resolve('ssh2');
                const entry = req.cache[found];
                return {
                    ssh2Entry:
                        found === expected && entry?.filename === expected && entry.loaded
                            ? 'node_modules/ssh2/lib/index.js'
                            : null,
                    optionalSshCacheAbsent: !Object.keys(req.cache).some(
                        (k) =>
                            k.includes('/node_modules/cpu-features/') ||
                            (k.includes('/node_modules/ssh2/') && k.endsWith('.node')),
                    ),
                };
            });
        const liveLoader = await readRuntimeLoader();
        assert.deepEqual(liveLoader, {
            ssh2Entry: 'node_modules/ssh2/lib/index.js',
            optionalSshCacheAbsent: true,
        });
        const loader = { ...liveLoader, asarSHA256: asarBytes.sha256, packedSshPinsVerified: true };

        const census = await createStockAppImageCensus({
            rootPid: live.pid, launcherPid: child.pid!, executable,
            executableInode: String(executableBytes.ino), executableDevice: String(executableBytes.dev),
        });
        const censusCheckpoints: {
            stage: string; elapsedMs:number; rows:Awaited<ReturnType<typeof census.capture>>;
            mainMemoryUsage:NodeJS.MemoryUsage; rendererV8:{usedSize:number;totalSize:number}|null;
            rendererUnsupported:string[];
        }[] = [];
        const cdp = await desktop.context().newCDPSession(page).catch(() => null);
        const fd = (name:string) => {
            const n = Number(process.env[name]);
            assert.ok(Number.isSafeInteger(n) && n >= 3 && n <= 64);
            return n;
        };
        const requestFd=fd('HUB_TEST_PID1_REQUEST_FD'), responseFd=fd('HUB_TEST_PID1_RESPONSE_FD');
        assert.notEqual(requestFd,responseFd);
        assert.equal(process.ppid,1);
        type NamespaceRow={pid:number;parent:number;pgid:number;sid:number;startTicks:string;zombie:boolean;};
        const namespaceCheck = (stage:string, rows: {pid:number;startTicks:string}[]) => {
            const line=Buffer.from(stage+'\n');
            assert.equal(writeSync(requestFd,line),line.length);
            const bytes=Buffer.alloc(16384);
            let used=0;
            for(;used<bytes.length;used++){
                assert.equal(readSync(responseFd,bytes,used,1,null),1);
                if(bytes[used]===10)break;
            }
            assert.ok(used>0&&used<bytes.length);
            const check=JSON.parse(bytes.subarray(0,used).toString('ascii')) as { stage:string; rows:NamespaceRow[] };
            assert.equal(check.stage,stage);
            assert.ok(Array.isArray(check.rows)&&check.rows.length>=3&&check.rows.length<=96);
            assert.equal(check.rows[0].pid,1);
            assert.equal(new Set(check.rows.map(r=>r.pid)).size,check.rows.length);
            assert.ok(check.rows.some(r=>r.pid===process.pid&&r.parent===1&&!r.zombie));
            for(const row of rows)
                assert.ok(check.rows.some(r=>r.pid===row.pid&&r.startTicks===row.startTicks&&!r.zombie));
        };
        const started = performance.now();
        let exactRoles: unknown;
        const checkpoint = async (stage: Stage) => {
            const pids = await desktop.evaluate(({ app, BrowserWindow }) => {
                const windows = BrowserWindow.getAllWindows();
                if (
                    windows.length !== 1 ||
                    windows[0].webContents.getURL() !== 'app://bundle/index.html'
                )
                    throw Error('Expected one exact native application window.');
                const renderer = windows[0].webContents.getOSProcessId();
                if (!app.getAppMetrics().some((item) => item.pid === renderer))
                    throw Error('Renderer missing from owned app metrics.');
                return { main: process.pid, renderer };
            });
            assert.ok(pids.main === live.pid && pids.renderer !== live.pid);
            const main = await ownedRss(pids.main, false);
            assert.equal(main.ppid, live.ppid);
            const renderer = await ownedRss(pids.renderer, true);
            const roles = [main, renderer].map((proc) => [proc.pid, proc.ppid, proc.startTicks]);
            if (exactRoles !== undefined) assert.deepEqual(roles, exactRoles);
            exactRoles = roles;
            phase = 'linux-procfs-census';
            const rows = await census.capture(pids.renderer);
            namespaceCheck(stage, rows);
            const liveMain = await desktop.evaluate(() => ({
                pid:process.pid, memory:process.memoryUsage(),
            }));
            assert.equal(liveMain.pid,pids.main);
            for(const key of ['rss','heapUsed','heapTotal','external','arrayBuffers'] as const)
                assert.ok(Number.isSafeInteger(liveMain.memory[key]) && liveMain.memory[key]>=0);
            let rendererV8: {usedSize:number; totalSize:number}|null = null;
            if (cdp) {
                const heap = await cdp.send('Runtime.getHeapUsage').catch(() => null);
                if (heap) {
                    assert.ok(Number.isSafeInteger(heap.usedSize)&&heap.usedSize>0&&
                        Number.isSafeInteger(heap.totalSize)&&heap.totalSize>=heap.usedSize);
                    // CDP backingStorageSize is not Node's arrayBuffers or external metric.
                    rendererV8 = {usedSize:heap.usedSize,totalSize:heap.totalSize};
                }
            }
            const elapsedMs = Math.round(performance.now() - started);
            assert.ok(elapsedMs <= 180000);
            censusCheckpoints.push({stage,elapsedMs,rows,mainMemoryUsage:liveMain.memory,
                rendererV8,rendererUnsupported:rendererV8 ? ['arrayBuffers','external'] :
                    ['heapUsed','heapTotal','arrayBuffers','external']});
            return { stage, elapsedMs, main, renderer };
        };
        const store = await NativeCaptureRepository.open(async (request) => {
            assert.ok(['info', 'begin', 'append', 'seal', 'fail', 'page', 'delete', 'read', 'pull', 'return'].includes(request.op));
            const message = request.op === 'append' ? {
                ...request,
                frames: (request.frames as { bytes: Uint8Array }[]).map(frame => ({
                    ...frame, bytes: Buffer.from(frame.bytes).toString('base64'),
                })),
            } : request;
            const reply = await page.evaluate(async (packet) => {
                if (location.href !== 'app://bundle/index.html') throw Error('Wrong stock renderer.');
                const relay = (window as unknown as {
                    diagnosticHub?: { captureStorage?: (v: unknown) => Promise<CaptureRpcReply> };
                }).diagnosticHub?.captureStorage;
                if (!relay) throw Error('Stock preload capture channel unavailable.');
                if (packet.op === 'append') {
                    if (!Array.isArray(packet.frames) || packet.frames.length < 1 ||
                        packet.frames.length > 256) throw Error('Unexpected fixture frame batch.');
                    return await relay({ ...packet, frames: packet.frames.map((frame: unknown) => {
                        if (!frame || typeof frame !== 'object' || !('bytes' in frame) ||
                            typeof frame.bytes !== 'string' || frame.bytes.length > 24000)
                            throw Error('Unexpected fixture frame.');
                        return { ...frame, bytes: Uint8Array.from(
                            atob(frame.bytes), byte => byte.charCodeAt(0),
                        ) };
                    }) });
                }
                const reply = await relay(packet);
                if (packet.op === 'pull' && reply.ok) {
                    const value = reply.value as { events: CaptureRead[]; done: boolean };
                    return { ok: true as const, value: { ...value, events: value.events.map((event) =>
                        event.type === 'frame' ? { ...event, frame: { ...event.frame,
                            bytes: Array.from(event.frame.bytes) } } : event) } };
                }
                return reply;
            }, message);
            if (request.op === 'pull' && reply.ok) {
                const value = reply.value as { events: Array<CaptureRead | { type: 'frame';
                    frame: Omit<Extract<CaptureRead, { type: 'frame' }>['frame'], 'bytes'> & {
                        bytes: number[] } }>; done: boolean };
                return { ok: true, value: { ...value, events: value.events.map((event) => {
                    if (event.type !== 'frame') return event;
                    const bytes = event.frame.bytes;
                    assert.ok(Array.isArray(bytes) && bytes.length <= CAPTURE_STORAGE.frameBytes &&
                        bytes.every((v) => Number.isInteger(v) && v >= 0 && v <= 255));
                    return { ...event, frame: { ...event.frame, bytes: Uint8Array.from(bytes) } };
                }) } };
            }
            return reply;
        });
        assert.equal(store.recoveryFailure, undefined);
        const [catalogName] = await catalogNames();
        assert.ok(catalogName && (await catalogNames()).length === 1);
        const catalogPath = path.join(catalogDirectory, catalogName);
        const physicalCatalog = await fs.lstat(catalogPath, { bigint: true });
        const checkCatalog = async () => {
            assert.deepEqual(await catalogNames(), [catalogName]);
            const handle = await fs.open(catalogPath, constants.O_RDONLY | constants.O_NOFOLLOW);
            try {
                const identity = await handle.stat({ bigint: true });
                assert.ok(
                    identity.isFile() &&
                        identity.nlink === 1n &&
                        identity.uid === BigInt(process.getuid!()) &&
                        identity.dev === physicalCatalog.dev &&
                        identity.ino === physicalCatalog.ino,
                );
                const bytes = Buffer.alloc(16);
                const result = await handle.read(bytes, 0, 16, 0);
                assert.equal(result.bytesRead, 16);
                assert.ok(bytes.equals(Buffer.from('SQLite format 3\0')));
            } finally {
                await handle.close();
            }
        };

        const readExact = async (record: StoredCapture, expected: Buffer) => {
            const chunks: Buffer[] = [];
            let metadata = false, length = 0;
            for await (const entry of store.read(record.id)) {
                if (entry.type === 'metadata') {
                    assert.equal(metadata, false);
                    assert.deepEqual(entry.capture, record);
                    metadata = true;
                } else {
                    assert.equal(metadata, true);
                    length += entry.frame.bytes.length;
                    assert.ok(length <= expected.length && chunks.length < 4);
                    chunks.push(Buffer.from(entry.frame.bytes));
                }
            }
            assert.equal(metadata, true);
            assert.deepEqual(Buffer.concat(chunks), expected);
        };
        const begin = (name: string) => CaptureWriter.begin(store, {
            transport: 'serial', receiveTimeSource: 'local-client', runId: 'packaged-loss-diagnostic',
            stepId: name, name, command: 'controlled fixture receive bytes; no device command',
            startedAt: stamp,
        });
        if (ordinal === 1) {
            assert.deepEqual((await store.page()).records, []);
            await checkpoint('startup');
            phase = 'capture-prefix-commit';
            possiblyBusy = true;
            const writer = await begin('intentional-storage-loss');
            await writer.append(prefix, stamp, 'serial');
            await writer.flush();
            possiblyBusy = false;
            const [before] = (await store.page()).records;
            assert.ok(before && before.id === writer.id && before.state === 'active');
            assert.equal(before.committedBytes, prefix.length);
            await checkCatalog();
            await checkpoint('prefix-joined');

            phase = 'owned-native-journal-identity';
            assert.match(writer.id, /^[a-f0-9-]{36}$/);
            const directory = path.join(catalogDirectory, writer.id);
            for (const owned of [catalogDirectory, directory]) {
                const st = await fs.lstat(owned, { bigint: true });
                assert.ok(st.isDirectory() && !st.isSymbolicLink() &&
                    st.uid === profileIdentity.uid && (st.mode & 0o777n) === 0o700n);
                assert.equal(await fs.realpath(owned), owned);
            }
            const journalPath = path.join(directory, 'raw.jsonl');
            journal = await fs.open(journalPath, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
            originally = await journal.stat({ bigint: true });
            assert.ok(originally.isFile() && originally.nlink === 1n &&
                originally.uid === profileIdentity.uid && originally.size > 0n &&
                originally.size <= 128n * 1024n && (originally.mode & 0o777n) === 0o600n);
            const sameJournal = async (mode: bigint) => {
                const pair = [await journal!.stat({ bigint: true }), await fs.lstat(journalPath, { bigint: true })];
                assert.ok(pair.every((st) => st.isFile() && !st.isSymbolicLink() &&
                    st.nlink === 1n && st.uid === originally!.uid && st.dev === originally!.dev &&
                    st.ino === originally!.ino && st.size === originally!.size &&
                    (st.mode & 0o777n) === mode));
            };
            await sameJournal(0o600n);
            const committedJournal = await journal.readFile();
            journalSHA256 = sha(committedJournal);
            await journal.chmod(0o400);
            await sameJournal(0o400n);
            phase = 'packaged-native-journal-open-canary';
            kernelCanary = await desktop.evaluate(async (_electron, input) => {
                if (process.getuid?.() !== input.uid || input.uid <= 0) throw Error('Unexpected app uid.');
                const file = process.getBuiltinModule('node:fs');
                if (!file) throw Error('Native file API unavailable.');
                const flags = file.constants.O_RDWR | file.constants.O_NOFOLLOW | file.constants.O_NONBLOCK;
                try {
                    const unexpected = await file.promises.open(input.path, flags);
                    await unexpected.close();
                    return 'unexpected-write-access';
                } catch (error) { return (error as NodeJS.ErrnoException).code; }
            }, { path: journalPath, uid: process.getuid!() });
            assert.equal(kernelCanary, 'EACCES');

            phase = 'native-writer-lost-later-observation';
            possiblyBusy = true;
            await writer.append(rejected, stamp, 'serial');
            await assert.rejects(bounded(writer.finish('must-not-seal'), 12000, 'write-loss-join-timeout'),
                (error: unknown) => error instanceof CaptureStorageError && error.code === 'permission');
            possiblyBusy = false;
            await sameJournal(0o400n);
            const after = await identity(journalPath, 128n * 1024n);
            assert.equal(after.sha256, journalSHA256);
            const lossPage = (await store.page()).records;
            assert.equal(lossPage.length, 1);
            failedCapture = lossPage[0];
            assert.deepEqual(
                [failedCapture.id, failedCapture.state, failedCapture.failure?.code,
                    failedCapture.committedBytes, failedCapture.observedBytes],
                [writer.id, 'incomplete', 'permission', prefix.length, prefix.length + rejected.length],
            );
            await readExact(failedCapture, prefix);
            assert.equal(failedCapture.observations, 1);
            assert.equal(failedCapture.pendingObservation, null);
            await checkCatalog();
            await checkpoint('loss-joined');
            await journal.chmod(0o600);
            await sameJournal(0o600n);
            assert.equal((await identity(journalPath, 128n * 1024n)).sha256, journalSHA256);
            await journal.close();
            journal = undefined;
            restored = true;
            phase = 'fresh-positive-capture';
            possiblyBusy = true;
            const positive = await begin('post-loss-positive');
            await positive.append(sound, stamp, 'serial');
            soundCapture = await positive.finish('prompt-observed');
            possiblyBusy = false;
            assert.notEqual(soundCapture.id, failedCapture.id);
            assert.equal(soundCapture.state, 'complete');
            await readExact(soundCapture, sound);
            assert.deepEqual((await store.page()).records, [failedCapture, soundCapture]);
            await checkCatalog();
            await checkpoint('positive-joined');
        } else {
            phase = 'stock-reopen-persisted-prefix';
            assert.ok(failedCapture && soundCapture && kernelCanary === 'EACCES' && journalSHA256);
            assert.deepEqual((await store.page()).records, [failedCapture, soundCapture]);
            await readExact(failedCapture, prefix);
            await readExact(soundCapture, sound);
            await checkCatalog();
            assert.equal((await identity(path.join(catalogDirectory, failedCapture.id, 'raw.jsonl'),
                128n * 1024n)).sha256, journalSHA256);
            await checkpoint('reopened');
            phase = 'verified-owned-capture-retirement';
            possiblyBusy = true;
            await store.delete(failedCapture.id);
            await store.delete(soundCapture.id);
            assert.deepEqual((await store.page()).records, []);
            possiblyBusy = false;
            await checkCatalog();
            await checkpoint('reopen-cleaned');
        }
        phase = 'memory-custody';
        assert.ok((await fs.realpath('/proc/' + live.pid + '/exe')) === executable);
        assert.deepEqual(await identity(executable, 512n * 1024n * 1024n), executableBytes);
        assert.deepEqual(await identity(asar, 512n * 1024n * 1024n), asarBytes);
        assert.deepEqual(await readRuntimeLoader(), liveLoader);
        const sameProfile = await fs.lstat(profile, { bigint: true });
        assert.ok(
            sameProfile.isDirectory() &&
                !sameProfile.isSymbolicLink() &&
                sameProfile.dev === physicalProfile.dev &&
                sameProfile.ino === physicalProfile.ino &&
                sameProfile.uid === physicalProfile.uid,
        );

        phase = 'shutdown';
        if(cdp) await cdp.detach();
        await normalClose();
        phase = 'linux-procfs-retire';
        let retirement = await census.retired();
        const until = performance.now()+5000;
        while(!retirement.knownRetired && performance.now()<until){
            await sleep(100);
            retirement=await census.retired();
        }
        assert.equal(retirement.knownRetired,true);
        assert.deepEqual(await identity(artifact, 512n * 1024n * 1024n), archive);
        assert.deepEqual(await catalogNames(), [], 'App SQLite owner must retire on normal close.');
        const runtime = {
            platform: observedBuild.platform,
            arch: observedBuild.arch,
            electron: observedBuild.electron,
            node: observedBuild.node,
            chrome: observedBuild.chrome,
            executableSHA256: executableBytes.sha256,
            asarSHA256: asarBytes.sha256,
            sandbox: true,
            packageApp: observedBuild.packageApp,
        };
        const currentBinding: Record<string, unknown> = {
            source: {
                version: live.version,
                commit: process.env.GITHUB_SHA,
                tree: process.env.HUB_TEST_SOURCE_TREE,
                runId: process.env.GITHUB_RUN_ID,
                runAttempt: process.env.GITHUB_RUN_ATTEMPT,
            },
            package: {
                name: 'Diagnostic-Hub-linux-x64.AppImage',
                bytes: Number(archive.size),
                sha256: archive.sha256,
            },
            runtime,
            profileToken,
        };
        if (binding) {
            assert.deepEqual(currentBinding.runtime, binding.runtime);
            assert.deepEqual(currentBinding.source, binding.source);
            assert.deepEqual(currentBinding.package, binding.package);
        } else binding = currentBinding;
        launches.push({ ordinal, pid: live.pid, normalExit: true, rolesRetired: retirement.knownRetired });
        censusReports.push(...censusCheckpoints);
    } catch (problem) {
        let closure = 'retained-unverified';
        if (journal && originally && !restored && !possiblyBusy) {
            try {
                const bound = await journal.stat({ bigint: true });
                if (bound.isFile() && bound.nlink === 1n && bound.dev === originally.dev &&
                    bound.ino === originally.ino && bound.uid === originally.uid) {
                    await journal.chmod(0o600);
                    await journal.close();
                    journal = undefined;
                }
            } catch { /* uncertain fixture retained */ }
        }
        if (ownershipVerified && !possiblyBusy && !quitSent) {
            try {
                await normalClose();
                closure = 'verified-normal-close';
            } catch {
                // Never perform a force kill, wrapper replacement, or second quit.
            }
        }
        console.error('HUB_APPIMAGE_STOCK_CAPTURE_LOSS_FAILURE_CUSTODY=' + closure);
        throw problem;
    }
    }
    assert.ok(binding && failedCapture && soundCapture && journalSHA256 && kernelCanary === 'EACCES');
    assert.equal(launches.length, 2);
    assert.notEqual(launches[0].pid, launches[1].pid);
    const report = Buffer.from(JSON.stringify({
        schemaVersion: 1, kind: 'stock-linux-observed-census', status: 'diagnostic-only',
        releaseAcceptance: false, wholeGroupVerified:false, loaderQualified:false, forcedGC:false,
        exactScope: 'stock-AppImage-native-journal-write-permission-loss',
        ...binding, launches, checkpointCoverage: censusReports,
        capture: {
            cause: failedCapture.failure?.code, kernelCanary, unchangedJournal: true,
            observedBytes: failedCapture.observedBytes, committedBytes: failedCapture.committedBytes,
            soundCaptureBytes: soundCapture.committedBytes, prefixSHA256: sha(prefix),
            soundSHA256: sha(sound), nativeJournalSHA256: journalSHA256, reopenedVerified: true,
        },
    }) + '\n');
    assert.ok(report.length <= 512 * 1024);
    assert.deepEqual(censusReports.map((entry) => entry.stage),
        ['startup', 'prefix-joined', 'loss-joined', 'positive-joined', 'reopened', 'reopen-cleaned']);
    await fs.writeFile(path.join(root, 'native-stock-linux-observed-capture-loss.json'), report,
        { flag: 'wx', mode: 0o600 });
}
void main().catch(() => {
    console.error('HUB_APPIMAGE_STOCK_CAPTURE_LOSS_NONPASS=' + phase);
    process.exitCode = 1;
});
