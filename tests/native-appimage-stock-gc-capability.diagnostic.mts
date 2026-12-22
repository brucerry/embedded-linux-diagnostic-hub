/** Exact unchanged stock AppImage two-target GC inspector capability only.
 * Not allocator calibration, policy authority, full helper coverage or release acceptance. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { _electron } from '@playwright/test';
import { observeAppImageProcess } from './fixtures/appimage-native-memory-observation.mjs';
import { verifyPackagedSsh } from '../scripts/verify-shipping-ssh2.cjs';

let phase = 'inputs';
async function bounded<T>(op:Promise<T>, limit=10000): Promise<T> {
    const controller = new AbortController();
    try {
        return await Promise.race([op,sleep(limit,undefined,{signal:controller.signal}).then(()=>{
            throw Error('Capability observation deadline; outstanding operation not retired.');
        })]);
    } finally { controller.abort(); }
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
    assert.equal(process.env.GITHUB_REF, 'refs/heads/ci/v060-appimage-stock-gc-capability-20261222');
    assert.equal(process.env.HUB_TEST_STOCK_REPEAT_PROFILE, 'appimage-stock-gc-inspector-capability-v1');
    for (const key of ['GITHUB_SHA', 'HUB_TEST_SOURCE_TREE'])
        assert.match(process.env[key] ?? '', /^[a-f0-9]{40}$/);
    assert.match(process.env.GITHUB_RUN_ID ?? '', /^[1-9][0-9]{0,31}$/);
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
    assert.equal((await fs.readdir(root)).length, 0);
    const artifact = await fs.realpath('release/Diagnostic-Hub-linux-x64.AppImage');
    assert.ok(artifact === path.resolve('release/Diagnostic-Hub-linux-x64.AppImage'));
    const imageRequest = process.env.HUB_TEST_NATIVE_CANCEL_APPIMAGE_SHA256 ?? '';
    assert.match(imageRequest, /^[a-f0-9]{64}$/);
    const archive = await identity(artifact, 512n * 1024n * 1024n);
    assert.equal(archive.sha256, imageRequest);


    const profile=path.join(root,'profile');
    await fs.mkdir(profile,{mode:0o700});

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
        const jsFlags=await bounded(desktop.evaluate(({app})=>app.commandLine.getSwitchValue('js-flags')));
        assert.ok(!/expose.gc/i.test(jsFlags));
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

        phase='stock-bytes';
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

        const page=await desktop.firstWindow({timeout:10000});
        await page.waitForURL('app://bundle/index.html',{timeout:10000});
        assert.equal(await bounded(page.evaluate(()=>
            typeof(globalThis as unknown as {gc?:unknown}).gc)), 'undefined');
        const windowPid=()=>desktop.evaluate(({BrowserWindow})=>{
            const w=BrowserWindow.getAllWindows();
            if(w.length!==1||w[0].webContents.getURL()!=='app://bundle/index.html')
                throw Error('Unexpected stock renderer target.');
            return w[0].webContents.getOSProcessId();
        });
        const rendererPid=await bounded(windowPid());
        const mainBefore=await ownedRss(live.pid,false);
        const rendererBefore=await ownedRss(rendererPid,true);
        assert.equal(mainBefore.ppid,live.ppid);
        assert.notEqual(rendererPid,live.pid);
        phase='stock-main-inspector-ack';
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
        phase='stock-renderer-inspector-ack';
        // No new debug server. Chromium CDP endpoint is the exact existing private automation session.
        possiblyBusy=true;
        const renderer=await bounded((async()=>{
            const session=await desktop.context().newCDPSession(page);
            try {
                const first=await session.send('Runtime.getHeapUsage');
                await session.send('HeapProfiler.collectGarbage');
                const last=await session.send('Runtime.getHeapUsage');
                assert.ok(first.usedSize>0&&last.usedSize>0&&first.totalSize>=first.usedSize&&last.totalSize>=last.usedSize);
                return {pid:rendererPid,before:{usedSize:first.usedSize,totalSize:first.totalSize},
                    after:{usedSize:last.usedSize,totalSize:last.totalSize},acknowledged:true};
            } catch {
                return {unavailable:'owned-stock-renderer-protocol-nonpass'} as const;
            } finally { await session.detach(); }
        })().then(value=>{possiblyBusy=false;return value;}));
        assert.ok('pid' in renderer);
        assert.equal(await bounded(windowPid()),rendererPid);
        const osAfter=[await ownedRss(live.pid,false),await ownedRss(rendererPid,true)];
        for(const [i,first] of [mainBefore,rendererBefore].entries()) {
            assert.equal(osAfter[i].pid,first.pid);
            assert.equal(osAfter[i].startTicks,first.startTicks);
            assert.equal(osAfter[i].ppid,first.ppid);
        }
        assert.deepEqual(await identity(executable,512n*1024n**2n),executableBytes);
        assert.deepEqual(await identity(asar,512n*1024n**2n),asarBytes);
        phase='ordinary-close';
        await normalClose();
        assert.deepEqual(await identity(artifact,512n*1024n**2n),archive);
        const raw=Buffer.from(JSON.stringify({
            schema:'stock-appimage-two-target-gc-capability/v1',status:'diagnostic-only',
            releaseAcceptance:false,forcedQualification:false,
            unsupported:['other Chromium helpers','other V8 isolates','Gateway','full process and loader memory policy'],
            source:{commit:process.env.GITHUB_SHA,tree:process.env.HUB_TEST_SOURCE_TREE},
            archiveSHA256:archive.sha256,mainExecutableSHA256:executableBytes.sha256,asarSHA256:asarBytes.sha256,
            sandbox:true,main,renderer,ordinaryDirectClose:{code:0,signal:null},
        })+'\n');
        assert.ok(raw.length<=8192);
        await fs.writeFile(path.join(root,'stock-two-target-gc-capability.json'),raw,{flag:'wx',mode:0o600});
        console.log('HUB_STOCK_TWO_TARGET_GC_CAPABILITY_SHA256='+createHash('sha256').update(raw).digest('hex'));
        console.log('HUB_STOCK_TWO_TARGET_GC_CAPABILITY_PASSED');
    } catch(problem) {
        let closure='retained-unverified';
        if(ownershipVerified&&!possiblyBusy&&!quitSent) {
            try { await normalClose(); closure='verified-normal-close'; } catch { /* no force or repeat */ }
        }
        console.error('HUB_STOCK_TWO_TARGET_GC_FAILURE_CUSTODY='+closure);
        throw problem;
    }
}
void main().catch(()=>{
    console.error('HUB_STOCK_TWO_TARGET_GC_NONPASS='+phase);
    process.exitCode=1;
});
