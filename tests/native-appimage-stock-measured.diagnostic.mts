/** Stock AppImage on a hosted runner: one warmup and 100 stock 33 MiB IPC capture/export rounds with private PID1 census.
 * Real GUI, native storage, process RSS and normal shutdown. The dialog return/timing
 * fixture is unchanged. This is selective forced two-target diagnostic coverage, not a final soak verdict. */
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import {
    observeAppImageProcess,
    APPIMAGE_STOCK_REPEAT_BYTES,
} from './fixtures/appimage-native-memory-observation.mjs';
import { constants, readSync, writeSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { _electron, expect } from '@playwright/test';
import type { BaseWindow, SaveDialogOptions, SaveDialogReturnValue } from 'electron';
import { NativeCaptureRepository } from '../src/features/automation/capture/native-repository';
import type { CaptureRpcReply } from '../shared/capture-rpc';
import { CAPTURE_STORAGE, frameCrc, type CaptureRepository, type StoredCapture } from '../shared/capture-store';
import { consumeStockMeasuredDiagnostic, stockCaptureChunk, stockLabel, stockScheduleDelay,
    STOCK_ROUNDS, STOCK_WARMUP, STOCK_MEASURED, STOCK_SPACING_MS, STOCK_MINIMUM_MS, STOCK_MAXIMUM_MS } from './fixtures/appimage-stock-measured-diagnostic.mjs';
import { CaptureWriter } from '../shared/capture-writer';
import { streamCaptureReport } from '../shared/capture-report';
import { verifyPackagedSsh } from '../scripts/verify-shipping-ssh2.cjs';

import { createStockAppImageCensus } from './fixtures/appimage-stock-linux-census.mjs';
const stamp = '2026-12-22T12:00:00.000Z';
const old = Buffer.from('original destination must remain byte-for-byte\n');
const statuses = [
    'inputs',
    'inputs-runner-root',
    'inputs-scratch-pristine',
    'inputs-stock-archive',
    'prepare-owned-destinations',
    'live-capture-storage',
    'live-reference-encoder',
    'retire-isolated-cycle',
    'linux-procfs-census',
    'stock-main-gc-ack',
    'stock-renderer-gc-ack',
    'linux-procfs-retire',
    'launch-spawn',
    'launch-evaluate',
    'launch-package',
    'launch-version',
    'launch-sandbox-switch',
    'launch-sandbox-environment',
    'launch-profile-switch',
    'launch-profile',
    'launch-appimage-env',
    'launch-appimage-path',
    'launch-owned-child',
    'launch-dialog-hook',
    'navigation',
    'cancel',
    'positive-destination-fresh',
    'positive-trigger',
    'positive-dialog-join',
    'positive-saved-notice',
    'positive-output-digest',
    'positive-output-custody',
    'memory-ready',
    'memory-cancel-joined',
    'memory-save-joined',
    'memory-custody',
    'shutdown',
] as const;
let phase: (typeof statuses)[number] = 'inputs';
let round: number | null = null;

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

async function bounded<T>(op:Promise<T>, limit=12000): Promise<T> {
    const controller=new AbortController();
    try {
        return await Promise.race([op,sleep(limit,undefined,{signal:controller.signal}).then(()=>{
            throw Error('GC observation deadline; outstanding operation not retired.');
        })]);
    } finally { controller.abort(); }
}

async function main() {
    assert.equal(process.platform, 'linux');
    assert.equal(process.arch, 'x64');
    assert.equal(process.env.GITHUB_ACTIONS, 'true');
    assert.equal(process.env.GITHUB_REPOSITORY, 'brucerry/embedded-linux-diagnostic-hub');
    assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
    assert.equal(process.env.GITHUB_RUN_ATTEMPT, '1');
    assert.equal(process.env.GITHUB_REF, 'refs/heads/ci/v060-appimage-stock-pid1-forced-20261222');
    assert.equal(process.env.HUB_TEST_STOCK_REPEAT_PROFILE, 'appimage-33mib-stock-pid1-forced-two-targets-v1');
    assert.equal(STOCK_ROUNDS, 101);
    assert.equal(STOCK_WARMUP, 1);
    assert.equal(STOCK_MEASURED, 100);
    assert.equal(STOCK_SPACING_MS, 18250);
    assert.equal(STOCK_MINIMUM_MS, 1800000);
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

    phase = 'prepare-owned-destinations';
    const profile = path.join(root, 'profile'), output = path.join(root, 'reports');
    for (const directory of [profile, output]) await fs.mkdir(directory, { mode: 0o700 });
    const outputOwner = await fs.lstat(output, { bigint: true });
    const disk = async () => {
        const available = await fs.statfs(root, { bigint: true });
        assert.ok(available.bsize * available.bavail >= 512n * 1024n ** 2n);
    };
    await disk();
    const inputs = [];
    const captureRecords: {
        input: { captureId: string; rawBytes: number; rawSHA256: string };
        saved: { bytes: number; sha256: string };
    }[] = [];
    for (let i = 0; i < STOCK_ROUNDS; i++) {
        const cancelledPath = path.join(output, 'cancelled-' + i + '.json');
        const savedPath = path.join(output, 'saved-' + i + '.json');
        await fs.writeFile(cancelledPath, old, { flag: 'wx', mode: 0o600 });
        inputs.push({ cancelledPath, savedPath, original: await identity(cancelledPath,1024n) });
    }
    const sentinelNames = inputs.map(v => path.basename(v.cancelledPath)).sort();
    const catalogDirectory = path.join(profile, 'captures-v1');
    const catalogNames = async () =>
        (await fs.readdir(catalogDirectory)).filter((n) =>
            /^\.catalog-[a-f0-9-]{36}\.sqlite$/.test(n),
        );
    assert.deepEqual(await fs.readdir(profile), [], 'Live profile has no seeded captures.');
    const destinationFiles = inputs.flatMap(({ cancelledPath, savedPath }) => [
        cancelledPath,
        savedPath,
    ]);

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
    let censusOutput: Awaited<ReturnType<typeof fs.open>> | undefined;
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
        phase = 'launch-dialog-hook';
        const bridge = '__hubPackagedCancelBeforeWrite';
        type Observer = { count(): number; settle(n: number): void; restore(): void };
        await desktop.evaluate(
            ({ dialog }, { bridge, destinationFiles: files }) => {
                const realm = globalThis as typeof globalThis &
                    Record<string, Observer | undefined>;
                if (realm[bridge]) throw Error('Observer already installed.');
                const original = dialog.showSaveDialog;
                let ordinal = 0;
                let pending: ((value: { canceled: boolean; filePath: string }) => void) | undefined;
                const { hook } = {
                    async hook(
                        _: BaseWindow | SaveDialogOptions,
                        options?: SaveDialogOptions,
                    ): Promise<SaveDialogReturnValue> {
                        if (
                            options?.title !== 'Export stored command captures' ||
                            options.defaultPath !== 'automation-results.json' ||
                            pending ||
                            ordinal >= files.length
                        )
                            throw Error('Unexpected dialog operation.');
                        ordinal++;
                        return new Promise((resolve) => {
                            pending = resolve;
                        });
                    },
                };
                dialog.showSaveDialog = hook;
                realm[bridge] = {
                    count() {
                        return ordinal;
                    },
                    settle(n) {
                        if (!pending || ordinal !== n || dialog.showSaveDialog !== hook)
                            throw Error('Lost dialog ownership.');
                        const resolve = pending;
                        pending = undefined;
                        resolve({ canceled: false, filePath: files[n - 1] });
                    },
                    restore() {
                        if (pending || ordinal !== files.length || dialog.showSaveDialog !== hook)
                            throw Error('Observer closure unverified.');
                        dialog.showSaveDialog = original;
                        delete realm[bridge];
                    },
                };
            },
            { bridge, destinationFiles },
        );

        phase = 'navigation';
        const page = await desktop.firstWindow({ timeout: 20000 });
        await page.waitForURL('app://bundle/index.html');
        await page.getByRole('button', { name: 'Automation', exact: true }).click();
        const flow = page.getByRole('region', { name: 'Automation', exact: true });
        await flow
            .getByRole('navigation', { name: 'Automation setup steps' })
            .getByRole('button', { name: /Connection/ })
            .click();
        const transport = flow.getByLabel('Automation transport', { exact: true });
        await expect(transport).toHaveValue('ssh');
        await transport.selectOption('serial');
        const view = flow.locator('[aria-label="Stored Serial captures"]');
        await expect(view).toBeVisible();
        await view.getByRole('button', { name: 'Refresh stored results', exact: true }).click();
        await view.getByLabel('Export scope', { exact: true }).selectOption('selected');
        await view.getByLabel('Export format', { exact: true }).selectOption('json');
        const save = view.getByRole('button', { name: 'Download QA results', exact: true });
        const cancel = view.getByRole('button', { name: 'Cancel export', exact: true });
        const count = () =>
            desktop.evaluate(
                (_e, key) =>
                    (globalThis as typeof globalThis & Record<string, Observer>)[key].count(),
                bridge,
            );
        const settle = (n: number) =>
            desktop.evaluate(
                (_e, input) =>
                    (globalThis as typeof globalThis & Record<string, Observer>)[
                        input.bridge
                    ].settle(input.n),
                { bridge, n },
            );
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
        const censusPath=path.join(root,'native-stock-linux-observed-census.jsonl');
        const censusFile=await fs.open(censusPath,constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW|constants.O_WRONLY,0o600);
        censusOutput=censusFile;
        let checkpointCount=0, checkpointBytes=0;
        const checkpointHash=createHash('sha256');
        possiblyBusy=true;
        const cdp = await bounded(desktop.context().newCDPSession(page));
        possiblyBusy=false;
        const jsFlags=await bounded(desktop.evaluate(({app})=>app.commandLine.getSwitchValue('js-flags')));
        assert.ok(!/expose.gc/i.test(jsFlags));
        assert.equal(await bounded(page.evaluate(()=>
            typeof(globalThis as unknown as {gc?:unknown}).gc)), 'undefined');
        let forcedCheckpointCount=0;
        const collectAtQuiescentCheckpoint=async (pids:{main:number;renderer:number})=>{
            phase='stock-main-gc-ack';
            possiblyBusy=true;
            const main=await bounded(desktop.evaluate(async()=>{
                const api=process.getBuiltinModule('node:inspector');
                if(!api?.Session) return {unavailable:'stock-main-inspector-unavailable'} as const;
                const initial=api.url();
                if(initial!==undefined){
                    const url=new URL(initial);
                    if(url.protocol!=='ws:'||!['127.0.0.1','[::1]','localhost'].includes(url.hostname))
                        throw Error('Unexpected pre-existing inspector listener.');
                }
                const forcedLaunchFlag=process.execArgv.some(flag=>/expose.gc/i.test(flag));
                if(forcedLaunchFlag||typeof(globalThis as unknown as {gc?:unknown}).gc!=='undefined')
                    throw Error('Unexpected stock GC exposure.');
                const session=new api.Session();
                const before=process.memoryUsage();
                session.connect();
                let acknowledged=false;
                try {
                    acknowledged=await new Promise<boolean>((resolve)=>{
                        session.post('HeapProfiler.collectGarbage',error=>resolve(!error));
                    });
                } finally { session.disconnect(); }
                if(api.url()!==initial) throw Error('Inspector listener changed.');
                return {pid:process.pid,before,after:process.memoryUsage(),acknowledged,
                        noListenerAdded:true,noExposeGc:true};
            }).then(value=>{possiblyBusy=false;return value;}));
            assert.ok('pid' in main);
            assert.equal(main.pid,live.pid);
            assert.deepEqual([main.acknowledged,main.noListenerAdded,main.noExposeGc],[true,true,true]);
            for(const side of [main.before,main.after])
                for(const value of [side.rss,side.heapUsed,side.heapTotal,side.arrayBuffers,side.external])
                    assert.ok(Number.isSafeInteger(value)&&value>=0);
    
            assert.equal(main.pid,pids.main);
            phase='stock-renderer-gc-ack';
            possiblyBusy=true;
            const renderer=await bounded((async()=>{
                const first=await cdp.send('Runtime.getHeapUsage');
                await cdp.send('HeapProfiler.collectGarbage');
                const last=await cdp.send('Runtime.getHeapUsage');
                assert.ok(first.usedSize>0&&last.usedSize>0&&
                    first.totalSize>=first.usedSize&&last.totalSize>=last.usedSize);
                return {pid:pids.renderer,before:{usedSize:first.usedSize,totalSize:first.totalSize},
                    after:{usedSize:last.usedSize,totalSize:last.totalSize},acknowledged:true as const};
            })().then(value=>{possiblyBusy=false;return value;}));
            const stillRenderer=await bounded(desktop.evaluate(({BrowserWindow})=>{
                const wins=BrowserWindow.getAllWindows();
                if(wins.length!==1||wins[0].webContents.getURL()!=='app://bundle/index.html')
                    throw Error('Stock renderer target changed during GC.');
                return wins[0].webContents.getOSProcessId();
            }));
            assert.equal(stillRenderer,pids.renderer);
            forcedCheckpointCount++;
            return {mode:'forced-observed-main-and-window-renderer',main,renderer};
        };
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
        const checkpoint = async (stage: 'startup' | 'ready' | 'capture-joined' | 'cancel-joined' | 'save-joined' | 'retired') => {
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
            const forceHere=stage==='startup'||stage==='retired';
            const beforeForce=forceHere?[
                await ownedRss(pids.main,false), await ownedRss(pids.renderer,true),
            ]:null;
            const gc=forceHere?await collectAtQuiescentCheckpoint(pids):null;
            const main = await ownedRss(pids.main, false);
            assert.equal(main.ppid, live.ppid);
            const renderer = await ownedRss(pids.renderer, true);
            if(beforeForce)
                for(const [i,row] of [main,renderer].entries())
                    for(const key of ['pid','ppid','startTicks'] as const)
                        assert.equal(row[key],beforeForce[i][key]);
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
            assert.ok(elapsedMs <= STOCK_MAXIMUM_MS);
            const data=Buffer.from(JSON.stringify({stage,ordinal:checkpointCount,elapsedMs,rows,gc,
                mainMemoryUsage:liveMain.memory,rendererV8,rendererUnsupported:rendererV8 ?
                    ['arrayBuffers','external'] : ['heapUsed','heapTotal','arrayBuffers','external']})+'\n');
            assert.ok(data.length<=64*1024 && checkpointBytes+data.length<=32*1024**2);
            assert.equal((await censusFile.write(data)).bytesWritten,data.length);
            checkpointHash.update(data);
            checkpointCount++;
            checkpointBytes+=data.length;
            return { stage, elapsedMs, main, renderer };
        };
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
        const store = await NativeCaptureRepository.open(async (request) => {
            assert.ok(['info', 'begin', 'append', 'seal', 'fail', 'page', 'delete'].includes(request.op));
            const message = request.op === 'append' ? {
                ...request,
                frames: (request.frames as { bytes: Uint8Array }[]).map(frame => ({
                    ...frame, bytes: Buffer.from(frame.bytes).toString('base64'),
                })),
            } : request;
            return await page.evaluate(async (packet) => {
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
                return await relay(packet);
            }, message);
        });
        assert.equal(store.recoveryFailure, undefined);
        assert.deepEqual((await store.page()).records, []);
        await checkCatalog();
        const startup = await checkpoint('startup');
        const rounds = [];
        let measuredBase = 0;
        for (const [i, input] of inputs.entries()) {
            round = i;
            await disk();
            if (i > STOCK_WARMUP) {
                // Absolute clock targets, not post-test padding. Real work across the
                // paced interval must still complete; no idle bonus after the last save.
                const wait = stockScheduleDelay(measuredBase, i, performance.now());
                if (wait) await sleep(wait);
            }
            const samples = [await checkpoint('ready')];
            if (i === STOCK_WARMUP) measuredBase = started + samples[0].elapsedMs;
            phase = 'live-capture-storage';
            possiblyBusy = true;
            const writer = await CaptureWriter.begin(store, {
                transport:'serial', receiveTimeSource:'local-client', runId: 'packaged-stock-measured',
                stepId: 'round-' + i, name: stockLabel(i),
                command: 'synthetic receive bytes through shipped storage IPC, no device command',
                startedAt: stamp,
            });
            const chunk = stockCaptureChunk(i);
            const raw = createHash('sha256');
            const observations = APPIMAGE_STOCK_REPEAT_BYTES / chunk.length;
            assert.ok(Number.isSafeInteger(observations));
            for (let n = 0; n < observations; n++) {
                raw.update(chunk);
                await writer.append(chunk, stamp, 'serial');
            }
            const capture = await writer.finish('prompt-observed');
            possiblyBusy = false;
            assert.equal(capture.committedBytes, APPIMAGE_STOCK_REPEAT_BYTES);
            assert.equal(capture.observedBytes, APPIMAGE_STOCK_REPEAT_BYTES);
            assert.equal(capture.observations, observations);
            assert.equal(capture.sequence, i + 1);
            assert.equal(capture.state, 'complete');
            assert.equal(capture.pendingObservation, null);
            assert.deepEqual((await store.page()).records, [capture]);
            await checkCatalog();
            samples.push(await checkpoint('capture-joined'));
            phase = 'live-reference-encoder';
            // Reference reads the known input chunks and the *actual* sealed capture metadata.
            // It never reads the saved report or opens a competing production store.
            const reference = {
                async pin() { return { through: capture.sequence, async release() {} }; },
                async page() { return { records: [capture], next: null }; },
                async *read(id: string) {
                    assert.equal(id, capture.id);
                    yield { type:'metadata', capture };
                    for (let observation = 0; observation < observations; observation++)
                        for (let offset = 0; offset < chunk.length; offset += CAPTURE_STORAGE.frameBytes) {
                            const bytes = chunk.slice(offset, offset + CAPTURE_STORAGE.frameBytes);
                            yield { type:'frame', frame:{
                                observation, receivedAt:stamp, stream:'serial', offset,
                                totalBytes:chunk.length, bytes, crc32:frameCrc(bytes),
                            } };
                        }
                },
            } as unknown as CaptureRepository;
            const digest = createHash('sha256');
            let refBytes = 0;
            for await (const bytes of streamCaptureReport(reference,'json',{
                ids:[capture.id], title:'Selected Serial captures',
            })) {
                refBytes += bytes.length;
                assert.ok(refBytes <= 128 * 1024 ** 2);
                digest.update(bytes);
            }
            const record = {
                input:{ captureId: capture.id, rawBytes:capture.committedBytes, rawSHA256:raw.digest('hex') },
                saved:{bytes:refBytes,sha256:digest.digest('hex')},
            };
            captureRecords.push(record);
            const row = view.locator('tr[data-capture-id="' + record.input.captureId + '"]');
            await view.getByRole('button', { name: 'Refresh stored results', exact: true }).click();
            await expect(row).toHaveCount(1);
            await row.getByRole('checkbox').check();
            await expect(save).toBeEnabled();
            phase = 'cancel';
            await expect(view.getByText('Export cancelled.', { exact: true })).toHaveCount(0);
            possiblyBusy = true;
            await save.click();
            await expect.poll(count, { timeout: 10000 }).toBe(2 * i + 1);
            await expect(save).toBeDisabled();
            await cancel.click();
            await expect(cancel).toBeDisabled();
            await settle(2 * i + 1);
            await expect(view.getByText('Export cancelled.', { exact: true })).toBeVisible();
            await expect(save).toBeEnabled();
            await expect(cancel).toHaveCount(0);
            possiblyBusy = false;
            assert.deepEqual(await identity(input.cancelledPath, 1024n), input.original);
            assert.deepEqual(await fs.readFile(input.cancelledPath), old);
            const names = sentinelNames;
            assert.deepEqual((await fs.readdir(output)).sort(), names);
            phase = 'memory-cancel-joined';
            await checkCatalog();
            samples.push(await checkpoint('cancel-joined'));

            phase = 'positive-destination-fresh';
            await assert.rejects(fs.lstat(input.savedPath), { code: 'ENOENT' });
            phase = 'positive-trigger';
            possiblyBusy = true;
            await save.click();
            await expect.poll(count, { timeout: 10000 }).toBe(2 * i + 2);
            phase = 'positive-dialog-join';
            await settle(2 * i + 2);
            phase = 'positive-saved-notice';
            await expect(view.getByText('Export saved.', { exact: true })).toBeVisible({
                timeout: 45000,
            });
            await expect(save).toBeEnabled();
            await expect(cancel).toHaveCount(0);
            possiblyBusy = false;
            phase = 'positive-output-digest';
            const observed = await identity(input.savedPath, 128n * 1024n * 1024n);
            const saved = { bytes: Number(observed.size), sha256: observed.sha256 };
            assert.deepEqual(saved, record.saved);
            phase = 'positive-output-custody';
            assert.deepEqual(
                (await fs.readdir(output)).sort(),
                [...names, path.basename(input.savedPath)].sort(),
            );
            assert.deepEqual(await identity(input.cancelledPath, 1024n), input.original);
            phase = 'memory-save-joined';
            await checkCatalog();
            samples.push(await checkpoint('save-joined'));
            await row.getByRole('checkbox').uncheck();
            await expect(save).toBeDisabled();
            phase = 'retire-isolated-cycle';
            const sameOutput = await fs.lstat(output,{bigint:true});
            assert.equal(sameOutput.dev, outputOwner.dev);
            assert.equal(sameOutput.ino, outputOwner.ino);
            const savedLink = await fs.lstat(input.savedPath,{bigint:true});
            assert.ok(savedLink.isFile() && savedLink.nlink === 1n && savedLink.dev === observed.dev &&
                savedLink.ino === observed.ino && savedLink.uid === observed.uid && savedLink.size === observed.size &&
                savedLink.ctimeNs === observed.ctimeNs && savedLink.mtimeNs === observed.mtimeNs &&
                savedLink.mode === observed.mode);
            await fs.unlink(input.savedPath);
            assert.deepEqual((await fs.readdir(output)).sort(), names);
            possiblyBusy = true;
            await store.delete(capture.id);
            assert.deepEqual((await store.page()).records, []);
            possiblyBusy = false;
            await checkCatalog();
            samples.push(await checkpoint('retired'));
            rounds.push({
                ordinal: i,
                outputRetired: true,
                liveCaptureRetired: true,
                input: record.input,
                cancel: {
                    modalConfirmed: true,
                    stockCancelJoined: true,
                    destinationUnchanged: true,
                    temporaryAbsent: true,
                },
                saved,
                samples,
            });
            if (i % 10 === 0) console.log('HUB_APPIMAGE_STOCK_PID1_FORCED_TWO_TARGETS_JOINED=' + i);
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
        await desktop.evaluate(
            (_e, key) =>
                (globalThis as typeof globalThis & Record<string, Observer>)[key].restore(),
            bridge,
        );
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
        const memory = Buffer.from(
            JSON.stringify({
                schemaVersion: 1,
                kind: 'appimage-stock-linux-pid1-forced-two-targets',
                status: 'diagnostic-only',
                releaseAcceptance: false,
                measuredCoverage: false,
                mode: 'forced-two-targets-diagnostic',
                ...binding,
                loader,
                catalog: {
                    samePhysicalSQLite: true,
                    retiredOnNormalClose: true,
                    identitySHA256: createHash('sha256')
                        .update(String(physicalCatalog.dev) + ':' + String(physicalCatalog.ino))
                        .digest('hex'),
                },
                startup,
                rounds,
                policy: {warmup:STOCK_WARMUP, measured:STOCK_MEASURED, minMeasuredMs:STOCK_MINIMUM_MS,
                    fixedSpacingMs:STOCK_SPACING_MS, perProcessRSSOnly:true, outputDigestBeforeRetirement:true},
                termination: { scope: 'direct-child-only', code: 0, signal: null },
            }) + '\n',
        );
        const receipt = consumeStockMeasuredDiagnostic(memory, { ...binding, captureRecords });
        await fs.writeFile(path.join(root, 'native-stock-live-short-control.json'), memory, {
            flag: 'wx',
            mode: 0o600,
        });
        assert.equal(checkpointCount,1+STOCK_ROUNDS*5);
        assert.equal(forcedCheckpointCount,1+STOCK_ROUNDS);
        await censusFile.sync();
        censusOutput=undefined;
        await censusFile.close();
        const censusSHA=checkpointHash.digest('hex');
        const physical=await identity(censusPath,32n*1024n**2n);
        assert.equal(physical.sha256,censusSHA);
        assert.equal(Number(physical.size),checkpointBytes);
        const censusReport = Buffer.from(JSON.stringify({
            schemaVersion: 1, kind:'stock-linux-observed-census', status:'diagnostic-only',
            releaseAcceptance:false, wholeGroupVerified:false, loaderQualified:false, forcedQualification:false,
            forcedMode:'two-target-inspector-diagnostic',forcedCheckpointCount,
            forcedStages:['startup','retired'],unsupportedForcedRoles:[
                'other Chromium helpers','other V8 isolates','Gateway','whole process and loader',
            ],
            membership:'observed-descendants-and-isolated-pgid-if-present',
            isolatedPgid:census.privatePgid, exactScope:'release-artifact-stock-AppImage-diagnostic',
            captureReceiptSHA256:receipt.sha256, observedMeasuredMs:receipt.observedMeasuredMs,
            measuredCycles:receipt.measuredRounds, warmingCycles:STOCK_WARMUP,
            source:binding.source, package:binding.package,
            runtime, checkpointCount, checkpointBytes, checkpointSHA256:censusSHA, retirement,
        })+'\n');
        assert.ok(censusReport.length<=512*1024);
        await fs.writeFile(path.join(root,'native-stock-linux-observed-census.json'),censusReport,
            {flag:'wx',mode:0o600});
        console.log('HUB_APPIMAGE_STOCK_CENSUS_SHA256=' +
            createHash('sha256').update(censusReport).digest('hex'));
        console.log('HUB_APPIMAGE_STOCK_PID1_FORCED_TWO_TARGETS_MS=' + receipt.observedMeasuredMs);
        console.log('HUB_APPIMAGE_STOCK_PID1_FORCED_TWO_TARGETS_SHA256=' + receipt.sha256);
        console.log('HUB_APPIMAGE_STOCK_PID1_FORCED_TWO_TARGETS_PASSED');
    } catch (problem) {
        if(censusOutput) {
            const known=censusOutput;
            censusOutput=undefined;
            try { await known.close(); } catch { /* never rewrite the primary failure */ }
        }
        let closure = 'retained-unverified';
        if (ownershipVerified && !possiblyBusy && !quitSent) {
            try {
                await normalClose();
                closure = 'verified-normal-close';
            } catch {
                // Never perform a force kill, wrapper replacement, or second quit.
            }
        }
        console.error('HUB_APPIMAGE_NATIVE_CANCEL_FAILURE_CUSTODY=' + closure);
        throw problem;
    }
}
void main().catch(() => {
    console.error('HUB_APPIMAGE_NATIVE_CANCEL_BEFORE_WRITE_NONPASS=' + phase);
    if (round !== null) console.error('HUB_APPIMAGE_STOCK_33MIB_NONPASS_ROUND=' + round);
    process.exitCode = 1;
});
