/** Stock AppImage paired short mixed workload, one fixed process-lifecycle mode per invocation. */
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import {
    observeAppImageProcess,
} from './fixtures/appimage-native-memory-observation.mjs';
import { constants, readSync, writeSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { _electron, expect } from '@playwright/test';
import { NativeCaptureRepository } from '../src/features/automation/capture/native-repository';
import type { CaptureRpcReply } from '../shared/capture-rpc';
import { CAPTURE_STORAGE, type CaptureRead, type StoredCapture } from '../shared/capture-store';
import { CaptureWriter } from '../shared/capture-writer';
import { collectStockQuiescentGc, exerciseStockMixedExports, exerciseStockSsh } from './fixtures/appimage-stock-mixed-workload.mts';
import { startDesktopStockSshPeer } from './fixtures/appimage-stock-direct-ssh-peer.mts';
import { verifyPackagedSsh } from '../scripts/verify-shipping-ssh2.cjs';

import { runStockLongAnchors, type AnchorStage } from './fixtures/appimage-stock-long-anchors.mts';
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
    const modeStarted = performance.now();
    assert.equal(process.platform, 'linux');
    assert.equal(process.arch, 'x64');
    assert.equal(process.env.GITHUB_ACTIONS, 'true');
    assert.equal(process.env.GITHUB_REPOSITORY, 'brucerry/embedded-linux-diagnostic-hub');
    assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
    assert.equal(process.env.GITHUB_RUN_ATTEMPT, '1');
    assert.equal(process.env.GITHUB_REF, 'refs/heads/ci/v060-appimage-stock-paired-long-oracle-cadence-20261222');
    assert.equal(process.env.HUB_TEST_STOCK_REPEAT_PROFILE, 'stock-appimage-paired-long-mixed-v1');
    const mode = process.env.HUB_TEST_STOCK_MIXED_MODE;
    assert.ok(mode === 'normal' || mode === 'selective-forced');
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
    const needle = 'JOURNAL_MARKER_AFTER_PREVIEW';
    const absent = 'NATIVE_SEARCH_RESULT_NONMATCH_5970';
    const hitBytes = Buffer.alloc(32768, 0x50);
    const decoyBytes = Buffer.alloc(16384, 0x44);
    const markerOffset = CAPTURE_STORAGE.frameBytes - 10;
    assert.ok(markerOffset > CAPTURE_STORAGE.previewBytes && markerOffset + needle.length > CAPTURE_STORAGE.frameBytes);
    hitBytes.write(needle, markerOffset, 'ascii');
    type Stage = AnchorStage | 'startup' | 'ssh-ready' | 'collection-joined' | 'ssh-closed' | 'catalog-joined' |
        'reader-held' | 'reload-retired' | 'catalog-restored' | 'export-denied' | 'exports-joined' | 'retired';
    phase = 'launch-spawn';
    const isolatedHome = path.join(root, 'home'),
        isolatedConfig = path.join(root, 'config');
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
        assert.ok(ownershipVerified && !possiblyBusy && !quitSent);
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
    let ownedPeer: Awaited<ReturnType<typeof startDesktopStockSshPeer>> | undefined;
    let peerCloseSubmitted = false;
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
            gc: Awaited<ReturnType<typeof collectStockQuiescentGc>> | null;
        }[] = [];
        let cdp = await desktop.context().newCDPSession(page).catch(() => null);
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
            phase = 'linux-pid1-request';
            const line=Buffer.from(stage+'\n');
            assert.equal(writeSync(requestFd,line),line.length);
            const bytes=Buffer.alloc(16384);
            let used=0;
            for(;used<bytes.length;used++){
                assert.equal(readSync(responseFd,bytes,used,1,null),1);
                if(bytes[used]===10)break;
            }
            assert.ok(used>0&&used<bytes.length);
            phase = 'linux-pid1-reply-shape';
            const check=JSON.parse(bytes.subarray(0,used).toString('ascii')) as { stage:string; rows:NamespaceRow[] };
            assert.equal(check.stage,stage);
            assert.ok(Array.isArray(check.rows)&&check.rows.length>=3&&check.rows.length<=96);
            assert.equal(check.rows[0].pid,1);
            assert.equal(new Set(check.rows.map(r=>r.pid)).size,check.rows.length);
            assert.ok(check.rows.some(r=>r.pid===process.pid&&r.parent===1&&!r.zombie));
            phase = 'linux-pid1-live-identity';
            for(const row of rows)
                assert.ok(check.rows.some(r=>r.pid===row.pid&&r.startTicks===row.startTicks&&!r.zombie));
        };
        const started = performance.now();
        const anchorCensusPath = path.join(root, 'native-stock-anchor-census.jsonl');
        const anchorHash = createHash('sha256');
        let anchorBytes = 0, anchorRows = 0;
        let exactMain: unknown;
        let originalRenderer: unknown;
        let reloadedRenderer: unknown;
        const checkpoint = async (stage: Stage) => {
            phase = 'linux-exact-window-process-role';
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
            const role = (proc: typeof main) => [proc.pid, proc.ppid, proc.startTicks];
            if (exactMain !== undefined) assert.deepEqual(role(main), exactMain);
            exactMain = role(main);
            if (['startup', 'ssh-ready', 'collection-joined', 'ssh-closed', 'catalog-joined', 'reader-held'].includes(stage)) {
                if (originalRenderer !== undefined) assert.deepEqual(role(renderer), originalRenderer);
                originalRenderer = role(renderer);
            } else {
                if (reloadedRenderer !== undefined) assert.deepEqual(role(renderer), reloadedRenderer);
                reloadedRenderer = role(renderer);
            }
            const gc = mode === 'selective-forced' && ['startup', 'reload-retired', 'retired', 'anchor-retired'].includes(stage)
                ? await collectStockQuiescentGc(desktop, page, pids,
                    (state) => { possiblyBusy = state; }, (value) => { phase = value; })
                : null;
            phase = 'linux-procfs-role-census';
            const rows = await census.capture(pids.renderer);
            namespaceCheck(stage, rows);
            phase = 'linux-main-memory-shape';
            const liveMain = await desktop.evaluate(() => ({
                pid:process.pid, memory:process.memoryUsage(),
            }));
            assert.equal(liveMain.pid,pids.main);
            for(const key of ['rss','heapUsed','heapTotal','external','arrayBuffers'] as const)
                assert.ok(Number.isSafeInteger(liveMain.memory[key]) && liveMain.memory[key]>=0);
            let rendererV8: {usedSize:number; totalSize:number}|null = null;
            if (cdp) {
                phase = 'linux-renderer-memory-shape';
                const heap = await cdp.send('Runtime.getHeapUsage').catch(() => null);
                if (heap) {
                    assert.ok(Number.isSafeInteger(heap.usedSize)&&heap.usedSize>0&&
                        Number.isSafeInteger(heap.totalSize)&&heap.totalSize>=heap.usedSize);
                    // CDP backingStorageSize is not Node's arrayBuffers or external metric.
                    rendererV8 = {usedSize:heap.usedSize,totalSize:heap.totalSize};
                }
            }
            phase = 'linux-census-operations-cutoff';
            const elapsedMs = Math.round(performance.now() - started);
            assert.ok(performance.now() - modeStarted <= 2340000);
            const sample = {stage,elapsedMs,rows,mainMemoryUsage:liveMain.memory,
                gc,rendererV8,rendererUnsupported:rendererV8 ? ['arrayBuffers','external'] :
                    ['heapUsed','heapTotal','arrayBuffers','external']};
            if (stage.startsWith('anchor-')) {
                phase = 'linux-anchor-census-journal-bounds';
                const raw = Buffer.from(JSON.stringify({ordinal:anchorRows,...sample})+'\n');
                assert.ok(raw.length > 0 && raw.length <= 65536 && anchorBytes + raw.length <= 32*1024**2);
                await fs.appendFile(anchorCensusPath, raw, {flag:anchorRows === 0 ? 'wx' : 'a', mode:0o600});
                anchorHash.update(raw); anchorBytes += raw.length; anchorRows++;
            } else censusCheckpoints.push(sample);
            return { stage, elapsedMs, main, renderer };
        };
        const openNative = () => NativeCaptureRepository.open(async (request) => {
            assert.ok(['info', 'begin', 'append', 'seal', 'fail', 'page', 'delete', 'read', 'pull', 'return', 'pin', 'unpin'].includes(request.op));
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
        let store = await openNative();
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
        const fixture = async (name: string, bytes: Buffer) => {
            const writer = await CaptureWriter.begin(store, {
                transport: 'serial', receiveTimeSource: 'local-client', runId: 'packaged-search-reload',
                stepId: name, name, command: 'quiet fixture read', startedAt: stamp,
            });
            await writer.append(bytes, stamp, 'serial');
            const record = await writer.finish('prompt-observed');
            assert.equal(record.state, 'complete');
            assert.equal(record.committedBytes, bytes.length);
            return record;
        };
        const captureCall = async (request: { op: 'read' | 'delete' | 'pull'; id?: string; handle?: string }) =>
            page.evaluate(async (req) => {
                if (location.href !== 'app://bundle/index.html') throw Error('Wrong stock renderer.');
                const bridge = (window as unknown as {
                    diagnosticHub?: { captureStorage?: (v: unknown) => Promise<CaptureRpcReply> };
                }).diagnosticHub?.captureStorage;
                if (!bridge) throw Error('Stock native capture relay unavailable.');
                return await bridge(req);
            }, request);
        const showResults = async () => {
            await page.getByRole('button', { name: 'Automation', exact: true }).click();
            const flow = page.getByRole('region', { name: 'Automation', exact: true });
            await flow.getByRole('navigation', { name: 'Automation setup steps' })
                .getByRole('button', { name: /Connection/ }).click();
            const transport = flow.getByLabel('Automation transport', { exact: true });
            await transport.selectOption('serial');
            const view = flow.locator('[aria-label="Stored Serial captures"]');
            await expect(view).toBeVisible();
            await view.getByRole('button', { name: 'Refresh stored results', exact: true }).click();
            return view;
        };
        await checkCatalog();
        assert.deepEqual((await store.page()).records, []);
        await checkpoint('startup');
        const ssh = await exerciseStockSsh(page, profile, (state) => { possiblyBusy = state; },
            (value) => { phase = value; }, checkpoint, identity,
            (peer) => { ownedPeer = peer; }, () => { peerCloseSubmitted = true; });
        phase = 'complete-stock-search-fixtures';
        possiblyBusy = true;
        const hit = await fixture('matching fixture', hitBytes);
        const decoy = await fixture('decoy fixture', decoyBytes);
        possiblyBusy = false;
        assert.notEqual(hit.id, decoy.id);
        await readExact(hit, hitBytes);
        await readExact(decoy, decoyBytes);
        const row = (id: string) => 'tr[data-capture-id="' + id + '"]';
        phase = 'real-native-ui-search';
        const view = await showResults();
        const search = view.getByLabel('Search automation results', { exact: true });
        const checkIds = async (panel: typeof view, wanted: string[]) => {
            const rows = panel.locator('tr[data-capture-id]');
            await expect(rows).toHaveCount(wanted.length);
            for (const id of wanted) await expect(panel.locator(row(id))).toHaveCount(1);
        };
        await checkIds(view, [hit.id, decoy.id]);
        await expect(view.locator(row(hit.id)).locator('pre').last()).not.toContainText(needle);
        await search.fill(needle);
        await checkIds(view, [hit.id]);
        await search.fill(absent);
        await expect(view.getByText('No retained matching results.', { exact: true })).toBeVisible();
        await checkIds(view, []);
        await search.fill('');
        await checkIds(view, [hit.id, decoy.id]);
        await checkCatalog();
        await checkpoint('catalog-joined');

        phase = 'catalog-reader-owned-fd';
        assert.match(hit.id, /^[a-f0-9-]{36}$/);
        const journalPath = path.join(catalogDirectory, hit.id, 'raw.jsonl');
        assert.equal(await fs.realpath(journalPath), journalPath);
        const originalJournal = await identity(journalPath, 128n * 1024n);
        const fdDir = '/proc/' + live.pid + '/fd';
        const exactFd = async () => {
            assert.equal(await fs.realpath('/proc/' + live.pid + '/exe'), executable);
            const entries = await fs.readdir(fdDir);
            assert.ok(entries.length < 1024);
            const match: string[] = [];
            for (const descriptor of entries) {
                if (!/^[0-9]{1,6}$/.test(descriptor)) continue;
                let observed;
                try { observed = await fs.stat(path.join(fdDir, descriptor), { bigint: true }); }
                catch (error) {
                    if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
                    throw error;
                }
                if (observed.dev === originalJournal.dev && observed.ino === originalJournal.ino)
                    match.push(descriptor);
            }
            return match;
        };
        await expect.poll(async () => (await exactFd()).length, { timeout: 5000 }).toBe(0);
        possiblyBusy = true;
        const lease = await bounded(captureCall({ op: 'read', id: hit.id }), 7000, 'owned-reader-open-timeout');
        assert.ok(lease.ok);
        const handle = (lease.value as { handle: string }).handle;
        assert.match(handle, /^[a-f0-9-]{36}$/);
        const inUse = await exactFd();
        assert.equal(inUse.length, 1);
        const premature = await bounded(captureCall({ op: 'delete', id: hit.id }), 7000, 'busy-delete-timeout');
        assert.ok(!premature.ok && premature.error.code === 'busy');
        assert.deepEqual(await exactFd(), inUse);
        await checkpoint('reader-held');

        phase = 'actual-stock-main-frame-reload';
        const beforeDocument = await page.evaluate(() => performance.timeOrigin);
        await page.reload({ timeout: 20000, waitUntil: 'domcontentloaded' });
        await page.waitForURL('app://bundle/index.html');
        const afterDocument = await page.evaluate(() => performance.timeOrigin);
        assert.ok(Number.isFinite(beforeDocument) && Number.isFinite(afterDocument) && afterDocument > beforeDocument);
        assert.equal(await desktop.evaluate(() => process.pid), live.pid);
        await expect.poll(async () => (await exactFd()).length, { timeout: 6000 }).toBe(0);
        const stale = await bounded(captureCall({ op: 'pull', handle }), 7000, 'stale-reader-refusal-timeout');
        assert.deepEqual(stale, { ok: false,
            error: { code: 'busy', message: 'Capture reader expired or is already reading.' } });
        assert.deepEqual(await identity(journalPath, 128n * 1024n), originalJournal);
        possiblyBusy = false;
        await checkpoint('reload-retired');

        phase = 'fresh-native-read-and-search';
        store = await openNative();
        assert.equal(store.recoveryFailure, undefined);
        assert.deepEqual((await store.page()).records, [hit, decoy]);
        await readExact(hit, hitBytes);
        await readExact(decoy, decoyBytes);
        const reopened = await showResults();
        await checkIds(reopened, [hit.id, decoy.id]);
        await reopened.getByLabel('Search automation results', { exact: true }).fill(needle);
        await checkIds(reopened, [hit.id]);
        await checkCatalog();
        await checkpoint('catalog-restored');

        const exported = await exerciseStockMixedExports(desktop, reopened, root, hit, hitBytes, Math.max(hit.sequence, decoy.sequence),
            (state) => { possiblyBusy = state; }, (value) => { phase = value; }, checkpoint, identity);
        assert.deepEqual((await store.page()).records, [hit, decoy]);
        await readExact(hit, hitBytes);
        await readExact(decoy, decoyBytes);
        phase = 'verified-fixture-retirement';
        await expect.poll(async () => (await exactFd()).length, { timeout: 5000 }).toBe(0);
        possiblyBusy = true;
        await store.delete(hit.id);
        await store.delete(decoy.id);
        assert.deepEqual((await store.page()).records, []);
        possiblyBusy = false;
        await checkCatalog();
        await checkpoint('retired');
        phase = 'prepare-post-reload-long-routes';
        if (cdp) await cdp.detach().catch(() => {});
        cdp = await desktop.context().newCDPSession(page).catch(() => null);
        possiblyBusy = true;
        const pin = await store.pin();
        const initialHighWater = pin.through;
        await pin.release();
        possiblyBusy = false;
        const anchors = await runStockLongAnchors({
            desktop, view:reopened, root, store, initialHighWater, modeStarted, checkCatalog, identity,
            checkpoint: (stage) => checkpoint(stage),
            busy: (state) => { possiblyBusy = state; }, mark: (value) => { phase = value; },
        });
        assert.equal(anchorRows, 117*5+1);
        const digest = anchorHash.digest('hex');
        const physical = await identity(anchorCensusPath,32n*1024n**2n);
        assert.equal(physical.sha256, digest);
        assert.equal(physical.size, BigInt(anchorBytes));
        assert.ok(performance.now() - modeStarted <= 2340000);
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
        const report = Buffer.from(JSON.stringify({
            schemaVersion: 1, kind: 'stock-linux-observed-census', status: 'diagnostic-only',
            releaseAcceptance: false, wholeGroupVerified:false, loaderQualified:false, forcedGC:false,
            exactScope: 'stock-AppImage-paired-long-mixed-diagnostic', mode, forcedQualification: false,
            workloadIdentity: createHash('sha256').update('mixed-long-v1:prewarm-direct-ssh+catalog+reload+4formats+117x33MiB+prewrite-cancel+measured-denial').digest('hex'),
            ssh, export: exported, captureInput: {
                hitBytes: hit.committedBytes, decoyBytes: decoy.committedBytes,
                hitSHA256: createHash('sha256').update(hitBytes).digest('hex'),
                decoySHA256: createHash('sha256').update(decoyBytes).digest('hex'),
            },
            source: { version: live.version, commit: process.env.GITHUB_SHA, tree: process.env.HUB_TEST_SOURCE_TREE,
                runId: process.env.GITHUB_RUN_ID, runAttempt: process.env.GITHUB_RUN_ATTEMPT },
            package: { name: 'Diagnostic-Hub-linux-x64.AppImage', bytes: Number(archive.size), sha256: archive.sha256 },
            runtime, loader, profileToken, checkpointCoverage: censusCheckpoints, retirement,
            anchors: {
                warmMs:anchors.warmMs, measuredMs:anchors.measuredMs, warmRounds:17, measuredRounds:100,
                measuredDenialOrdinal:anchors.measuredDenialOrdinal,
                rawRows:anchorRows, rawBytes:anchorBytes, rawSHA256:digest,
                rounds:anchors.rounds.map(v=>({ordinal:v.ordinal,input:v.input,cancel:v.cancel,saved:v.saved,
                    outputRetired:v.outputRetired,liveCaptureRetired:v.liveCaptureRetired,
                    times:v.samples.map(s=>s.elapsedMs)})),
                roles:mode === 'normal' ? 'normal-no-injected-gc' : 'main-and-current-window-renderer-only',
                unsupportedForcedRoles:['other Chromium helpers','other V8 isolates','Gateway'],
            },
            diagnostic: {
                initialRows: 2, lateSearchRows: 1, noMatchRows: 0, restoredRows: 2,
                beforeFdCount: inUse.length, afterFdCount: 0, beforeDelete: premature.error.code,
                stalePull: stale.ok ? null : stale.error.code, sameMain: true, newDocument: true,
                unchangedJournal: true, newSearchJoined: true,
            },
        }) + '\n');
        assert.ok(performance.now() - modeStarted <= 2400000);
        assert.ok(report.length <= 512 * 1024);
        await fs.writeFile(path.join(root, 'native-stock-linux-observed-mixed.json'), report,
            { flag: 'wx', mode: 0o600 });
    } catch (problem) {
        let closure = 'retained-unverified';
        if (ownershipVerified && !possiblyBusy && !quitSent) {
            try {
                await normalClose();
                if (ownedPeer && !peerCloseSubmitted) {
                    peerCloseSubmitted = true;
                    await ownedPeer.close(false);
                }
                closure = 'verified-normal-close';
            } catch {
                // Never perform a force kill, wrapper replacement, or second quit.
            }
        }
        console.error('HUB_APPIMAGE_STOCK_MIXED_FAILURE_CUSTODY=' + closure);
        throw problem;
    }
}
void main().catch((error: unknown) => {
    const label = error instanceof Error && ['AssertionError', 'TypeError', 'TimeoutError', 'ReferenceError', 'Error']
        .includes(error.name) ? error.name : 'other';
    console.error('HUB_APPIMAGE_STOCK_MIXED_FAILURE_KIND=' + label);
    console.error('HUB_APPIMAGE_STOCK_MIXED_NONPASS=' + phase);
    process.exitCode = 1;
});
