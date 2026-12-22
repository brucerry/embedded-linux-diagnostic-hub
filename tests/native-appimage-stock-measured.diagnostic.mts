/** Stock AppImage one hosted direct authenticated loopback SSH collection; diagnostic only. */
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
import type { DesktopBridge } from '../shared/types';
import { startDesktopStockSshPeer } from './fixtures/appimage-stock-direct-ssh-peer.mts';
import { verifyPackagedSsh } from '../scripts/verify-shipping-ssh2.cjs';

import { createStockAppImageCensus } from './fixtures/appimage-stock-linux-census.mjs';
let phase = 'inputs';
async function bounded<T>(work: Promise<T>, ms: number, label: string): Promise<T> {
    const abort = new AbortController();
    try {
        return await Promise.race([work, sleep(ms, undefined, { signal: abort.signal }).then(() => {
            throw Error(label);
        })]);
    } finally { abort.abort(); }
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
    assert.equal(process.env.GITHUB_REF, 'refs/heads/ci/v060-appimage-stock-direct-ssh-20261222');
    assert.equal(process.env.HUB_TEST_STOCK_REPEAT_PROFILE, 'appimage-stock-direct-ssh-one-v1');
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
    await assert.rejects(fs.lstat(path.join(profile, 'known-hosts.json')), { code: 'ENOENT' });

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
    let peer: Awaited<ReturnType<typeof startDesktopStockSshPeer>> | undefined;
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
        const checkpoint = async (stage: 'startup' | 'ssh-ready' | 'collection-joined' | 'ssh-closed') => {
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
        await checkpoint('startup');
        phase = 'owned-loopback-listener';
        peer = await startDesktopStockSshPeer();
        const requested = peer.options;
        assert.deepEqual([requested.host, requested.auth], ['127.0.0.1', 'password']);
        const attemptId = randomBytes(16).toString('hex');
        const endpoint = requested.host + ':' + requested.port;
        phase = 'packaged-host-key-and-auth';
        possiblyBusy = true;
        await bounded(page.evaluate(async ({ options, attemptId, endpoint, fingerprint }) => {
            if (location.href !== 'app://bundle/index.html' || options.host !== '127.0.0.1')
                throw Error('Stock renderer or loopback binding changed.');
            const bridge = (window as unknown as { diagnosticHub?: DesktopBridge }).diagnosticHub;
            if (!bridge?.connect || !bridge?.confirmHostKey || !bridge?.onHostKeyVerification)
                throw Error('Packaged native SSH bridge unavailable.');
            const confirm = bridge.confirmHostKey.bind(bridge);
            let seen = 0;
            let accepted: Promise<unknown> | undefined;
            let badKey = false;
            const unsubscribe = bridge.onHostKeyVerification((request) => {
                if (!request) return;
                seen++;
                if (request.endpoint !== endpoint || request.received !== fingerprint ||
                    request.saved !== undefined || seen !== 1) {
                    badKey = true;
                    void Promise.resolve(confirm(request.id, false)).catch(() => {});
                    return;
                }
                accepted = Promise.resolve(confirm(request.id, true));
                void accepted.catch(() => {});
            });
            try {
                await bridge.connect(options, attemptId);
                await accepted;
                if (badKey || seen !== 1 || !accepted) throw Error('Host key confirmation not proven.');
            } finally { unsubscribe(); }
        }, { options: requested, attemptId, endpoint, fingerprint: peer.fingerprint }), 25000, 'packaged-connect-timeout');
        possiblyBusy = false;
        const knownPath = path.join(profile, 'known-hosts.json');
        const known = await identity(knownPath, 4096n);
        assert.equal(BigInt(known.mode) & 0o777n, 0o600n);
        assert.deepEqual(JSON.parse(await fs.readFile(knownPath, 'utf8')), { [endpoint]: peer.fingerprint });
        await checkpoint('ssh-ready');
        phase = 'packaged-ssh-collect';
        possiblyBusy = true;
        const snapshot = await bounded(page.evaluate(async () => {
            if (location.href !== 'app://bundle/index.html') throw Error('Stock renderer changed.');
            const bridge = (window as unknown as { diagnosticHub?: DesktopBridge }).diagnosticHub;
            if (!bridge?.collect) throw Error('Packaged native collection unavailable.');
            return await bridge.collect({ forceNetworkCapabilities: false });
        }), 40000, 'packaged-collect-timeout');
        possiblyBusy = false;
        const collection = peer.verify(snapshot);
        await checkpoint('collection-joined');
        phase = 'packaged-ssh-disconnect';
        possiblyBusy = true;
        await bounded(page.evaluate(async () => {
            if (location.href !== 'app://bundle/index.html') throw Error('Stock renderer changed.');
            const bridge = (window as unknown as { diagnosticHub?: DesktopBridge }).diagnosticHub;
            if (!bridge?.disconnect) throw Error('Packaged native disconnect unavailable.');
            await bridge.disconnect();
        }), 8000, 'packaged-disconnect-timeout');
        possiblyBusy = false;
        peerCloseSubmitted = true;
        const target = await peer.close(true);
        await checkpoint('ssh-closed');
        assert.deepEqual(await identity(knownPath, 4096n), known);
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
        assert.deepEqual(await identity(knownPath, 4096n), known);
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
        const binding = {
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
        const censusReport = Buffer.from(JSON.stringify({
            schemaVersion: 1, kind:'stock-linux-observed-census', status:'diagnostic-only',
            releaseAcceptance:false, wholeGroupVerified:false, loaderQualified:false, forcedGC:false,
            membership:'observed-descendants-and-isolated-pgid-if-present',
            isolatedPgid:census.privatePgid, exactScope:'stock-AppImage-direct-loopback-ssh-collection',
            collection, target, loader, source:binding.source, package:binding.package,
            runtime, checkpointCoverage:censusCheckpoints, retirement,
        })+'\n');
        assert.ok(censusReport.length<=512*1024);
        assert.deepEqual(censusCheckpoints.map(c=>c.stage),
            ['startup','ssh-ready','collection-joined','ssh-closed']);
        await fs.writeFile(path.join(root,'native-stock-linux-observed-direct-ssh.json'),censusReport,
            {flag:'wx',mode:0o600});
        console.log('HUB_APPIMAGE_STOCK_CENSUS_SHA256=' +
            createHash('sha256').update(censusReport).digest('hex'));

    } catch (problem) {
        let closure = 'retained-unverified';
        if (ownershipVerified && !possiblyBusy && !quitSent) {
            try {
                await normalClose();
                if (peer && !peerCloseSubmitted) { peerCloseSubmitted = true; await peer.close(false); }
                closure = 'verified-normal-close';
            } catch {
                // Never perform a force kill, wrapper replacement, or second quit.
            }
        }
        console.error('HUB_APPIMAGE_STOCK_DIRECT_SSH_FAILURE_CUSTODY=' + closure);
        throw problem;
    }
}
void main().catch(() => {
    console.error('HUB_APPIMAGE_STOCK_DIRECT_SSH_NONPASS=' + phase);
    process.exitCode = 1;
});
