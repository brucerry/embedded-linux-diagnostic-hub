/** Hosted-only AppImage diagnostic of real native cancellation before the first write.
 * The only in-process substitution is the OS Save-dialog result/timing. It is not
 * mid-read cancellation, uninstrumented UI automation, memory or release evidence. */
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import {
    observeAppImageProcess,
    consumeAppImageMemoryObservation,
} from './fixtures/appimage-native-memory-observation.mjs';
import { constants } from 'node:fs';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { _electron, expect } from '@playwright/test';
import type { BaseWindow, SaveDialogOptions, SaveDialogReturnValue } from 'electron';
import { NativeCaptureStore } from '../electron/capture-store';
import { CaptureWriter } from '../shared/capture-writer';

const stamp = '2026-12-22T12:00:00.000Z';
const raw = Buffer.from('hub-native-prewrite-cancel-fixture\n');
const old = Buffer.from('original destination must remain byte-for-byte\n');
const diagnosticKind = 'appimage-native-cancel-before-write';
const statuses = [
    'inputs',
    'seed',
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
    'positive-control',
    'memory-ready',
    'memory-cancel-joined',
    'memory-save-joined',
    'memory-custody',
    'shutdown',
] as const;
let phase: (typeof statuses)[number] = 'inputs';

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

    phase = 'seed';
    const profile = path.join(root, 'profile'),
        output = path.join(root, 'reports');
    for (const directory of [profile, output]) await fs.mkdir(directory, { mode: 0o700 });
    const cancelledPath = path.join(output, 'cancelled.json'),
        savedPath = path.join(output, 'saved.json');
    await fs.writeFile(cancelledPath, old, { flag: 'wx', mode: 0o600 });
    const original = await identity(cancelledPath, 1024n);
    const seeded = await NativeCaptureStore.open(profile, { profileOwned: true });
    let captureId: string;
    try {
        const writer = await CaptureWriter.begin(seeded, {
            transport: 'serial',
            receiveTimeSource: 'local-client',
            runId: 'packaged-cancel-fixture',
            stepId: 'report',
            name: 'Packaged cancel fixture',
            command: 'fixture only (not executed)',
            startedAt: stamp,
        });
        await writer.append(raw, stamp, 'serial');
        captureId = (await writer.finish('prompt-observed')).id;
    } finally {
        await seeded.close();
    }
    assert.match(captureId, /^[a-f0-9-]{36}$/);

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
            ({ dialog }, { bridge, cancelledPath, savedPath }) => {
                const realm = globalThis as typeof globalThis &
                    Record<string, Observer | undefined>;
                if (realm[bridge]) throw Error('Observer already installed.');
                const original = dialog.showSaveDialog;
                const files = [cancelledPath, savedPath];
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
                        if (pending || ordinal !== 2 || dialog.showSaveDialog !== hook)
                            throw Error('Observer closure unverified.');
                        dialog.showSaveDialog = original;
                        delete realm[bridge];
                    },
                };
            },
            { bridge, cancelledPath, savedPath },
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
        const row = view.locator('tr[data-capture-id="' + captureId + '"]');
        await expect(row).toHaveCount(1);
        await row.getByRole('checkbox').check();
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
        const started = performance.now();
        const snapshots = [];
        const checkpoint = async (stage: 'ready' | 'cancel-joined' | 'save-joined') => {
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
            const elapsedMs = Math.round(performance.now() - started);
            return { stage, elapsedMs, main, renderer };
        };
        snapshots.push(await checkpoint('ready'));

        phase = 'cancel';
        await expect(view.getByText('Export cancelled.', { exact: true })).toHaveCount(0);
        possiblyBusy = true;
        await save.click();
        await expect.poll(count, { timeout: 10000 }).toBe(1);
        await expect(save).toBeDisabled();
        await cancel.click();
        await expect(cancel).toBeDisabled();
        // Return a positively confirmed destination. A 'dismissed' dialog is not the test.
        await settle(1);
        await expect(view.getByText('Export cancelled.', { exact: true })).toBeVisible();
        await expect(save).toBeEnabled();
        await expect(cancel).toHaveCount(0);
        possiblyBusy = false;
        assert.deepEqual(await fs.readdir(output), ['cancelled.json']);
        assert.deepEqual(await identity(cancelledPath, 1024n), original);
        assert.deepEqual(await fs.readFile(cancelledPath), old);

        phase = 'memory-cancel-joined';
        snapshots.push(await checkpoint('cancel-joined'));

        phase = 'positive-control';
        await assert.rejects(fs.lstat(savedPath), { code: 'ENOENT' });
        possiblyBusy = true;
        await save.click();
        await expect.poll(count, { timeout: 10000 }).toBe(2);
        await settle(2);
        await expect(view.getByText('Export saved.', { exact: true })).toBeVisible();
        await expect(save).toBeEnabled();
        possiblyBusy = false;
        const pos = await identity(savedPath, 1024n * 1024n);
        assert.ok(pos.size > 0n);
        const report = JSON.parse(await fs.readFile(savedPath, 'utf8'));
        assert.equal(report.schemaVersion, 3);
        assert.deepEqual(report.scope, { title: 'Selected Serial captures', ids: [captureId] });
        assert.equal(report.summary.captures, 1);
        assert.equal(report.captures[0].capture.id, captureId);
        assert.deepEqual(
            Buffer.concat(
                report.captures[0].rawObservations.map((item: { base64: string }) =>
                    Buffer.from(item.base64, 'base64'),
                ),
            ),
            raw,
        );
        assert.deepEqual((await fs.readdir(output)).sort(), ['cancelled.json', 'saved.json']);
        assert.deepEqual(await identity(cancelledPath, 1024n), original);

        phase = 'memory-save-joined';
        snapshots.push(await checkpoint('save-joined'));
        phase = 'memory-custody';
        assert.ok((await fs.realpath('/proc/' + live.pid + '/exe')) === executable);
        assert.deepEqual(await identity(executable, 512n * 1024n * 1024n), executableBytes);
        assert.deepEqual(await identity(asar, 512n * 1024n * 1024n), asarBytes);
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
        await normalClose();
        assert.deepEqual(await identity(artifact, 512n * 1024n * 1024n), archive);
        const record = {
            kind: diagnosticKind,
            status: 'diagnostic-only',
            sourceCommit: process.env.GITHUB_SHA,
            sourceTree: process.env.HUB_TEST_SOURCE_TREE,
            runId: process.env.GITHUB_RUN_ID,
            runAttempt: process.env.GITHUB_RUN_ATTEMPT,
            package: {
                name: 'Diagnostic-Hub-linux-x64.AppImage',
                sha256: archive.sha256,
                bytes: Number(archive.size),
            },
            beforeWrite: true,
            positiveControl: true,
            normalClose: true,
            measuredCoverage: false,
            releaseAcceptance: false,
        };
        await fs.writeFile(path.join(root, 'diagnostic.json'), JSON.stringify(record) + '\n', {
            flag: 'wx',
            mode: 0o600,
        });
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
            package: record.package,
            runtime,
            profileToken,
        };
        const memory = Buffer.from(
            JSON.stringify({
                schemaVersion: 1,
                kind: 'appimage-native-process-memory-observation',
                status: 'diagnostic-only',
                releaseAcceptance: false,
                measuredCoverage: false,
                ...binding,
                samples: snapshots,
                termination: { scope: 'direct-child-only', code: 0, signal: null },
            }) + '\n',
        );
        consumeAppImageMemoryObservation(memory, binding);
        await fs.writeFile(path.join(root, 'native-memory-observation.json'), memory, {
            flag: 'wx',
            mode: 0o600,
        });
        console.log('HUB_APPIMAGE_NATIVE_MEMORY_OBSERVATION_DIAGNOSTIC_PASSED');
        console.log('HUB_APPIMAGE_NATIVE_CANCEL_BEFORE_WRITE_DIAGNOSTIC_PASSED');
    } catch (problem) {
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
    process.exitCode = 1;
});
