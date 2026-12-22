/** Stock AppImage on a hosted runner: one 33 MiB stock IPC capture/CSV/Markdown/Text control with Linux census.
 * Real GUI, native storage, process RSS and normal shutdown. The dialog return/timing
 * fixture is unchanged. This is an unforced short native control, never a soak verdict. */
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
import { stockCaptureChunk, stockLabel, STOCK_ROUNDS, STOCK_WARMUP, STOCK_MEASURED,
    STOCK_SPACING_MS, STOCK_MAXIMUM_MS } from './fixtures/appimage-stock-measured-diagnostic.mjs';
import { CaptureWriter } from '../shared/capture-writer';
import { streamCaptureReport } from '../shared/capture-report';
import { verifyPackagedSsh } from '../scripts/verify-shipping-ssh2.cjs';

import { createStockAppImageCensus } from './fixtures/appimage-stock-linux-census.mjs';
const stamp = '2026-12-22T12:00:00.000Z';
const formats = [
    { name: 'csv', extension: 'csv' }, { name: 'markdown', extension: 'md' }, { name: 'text', extension: 'txt' },
] as const;
type Format = (typeof formats)[number]['name'];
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

async function verifyProjection(
    file: string,
    format: 'csv' | 'markdown' | 'text',
    capture: StoredCapture,
    observations: number,
    rawSHA256: string,
) {
    const handle = await fs.open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
    const digest = createHash('sha256');
    let bytes = 0;
    try {
        if (format === 'csv') {
            const head = 'capture_id,sequence,name,command,capture_state,reason,committed_bytes,observed_bytes,completed_observations,partial_observation,receive_clock,record_started_utc,finalized_or_recovered_utc,observation,received_utc,stream,observation_offset,observation_bytes,raw_base64_prefixed,transformedFields,outcome_json_base64_prefixed,export_scope';
            let carry = Buffer.alloc(0), line = 0;
            const rowsPerObservation = (128 * 1024) / CAPTURE_STORAGE.frameBytes;
            const block = Buffer.alloc(64 * 1024);
            for (;;) {
                const { bytesRead } = await handle.read(block, 0, block.length, null);
                if (bytesRead === 0) break;
                const data = Buffer.concat([carry, block.subarray(0, bytesRead)]);
                let from = 0;
                for (;;) {
                    const at = data.indexOf(10, from);
                    if (at < 0) break;
                    assert.ok(at > from && at - from <= 32 * 1024 && data[at - 1] === 13);
                    const source = data.subarray(from, at - 1).toString('utf8');
                    from = at + 1;
                    if (line++ === 0) {
                        assert.equal(source, head);
                        continue;
                    }
                    const fields = Array.from(source.matchAll(/"(?:[^"]|"")*"(?:,|$)/gy), (m) => m[0]);
                    assert.equal(fields.length, 22);
                    assert.equal(fields.join(''), source);
                    const values = fields.map((part) => part.replace(/,$/, '').slice(1, -1).replace(/""/g, '"'));
                    const frame = line - 2;
                    assert.ok(frame < observations * rowsPerObservation);
                    assert.deepEqual(
                        [values[0], values[1], values[4], values[13], values[14], values[15], values[16], values[17], values[21]],
                        [capture.id, String(capture.sequence), 'complete',
                            String(Math.floor(frame / rowsPerObservation)), stamp, 'serial',
                            String((frame % rowsPerObservation) * CAPTURE_STORAGE.frameBytes),
                            String(128 * 1024), 'Selected captures (1)'],
                    );
                    assert.match(values[18], /^base64:[A-Za-z0-9+/]+={0,2}$/);
                    const raw = Buffer.from(values[18].slice('base64:'.length), 'base64');
                    assert.equal('base64:' + raw.toString('base64'), values[18]);
                    assert.equal(raw.length, CAPTURE_STORAGE.frameBytes);
                    digest.update(raw);
                    bytes += raw.length;
                }
                carry = data.subarray(from);
                assert.ok(carry.length <= 32 * 1024);
            }
            assert.ok(carry.length === 0 && line === 1 + observations * rowsPerObservation);
        } else {
            const first = Buffer.alloc(8192);
            const prefixRead = await handle.read(first, 0, first.length, 0);
            const prefix = first.subarray(0, prefixRead.bytesRead);
            const marker = Buffer.from(format === 'markdown' ? '~~~text\n' : 'Received output (UTF-8 projection):\n');
            const markerIndex = prefix.indexOf(marker);
            assert.ok(markerIndex > 0);
            const header = prefix.subarray(0, markerIndex).toString('utf8');
            assert.match(header, /Selected Serial captures/);
            assert.ok(header.includes(capture.header.name) && header.includes(String(capture.committedBytes)));
            if (format === 'markdown') assert.ok(header.includes('**Capture ID:** ' + capture.id));
            const begin = markerIndex + marker.length;
            const block = Buffer.alloc(64 * 1024);
            while (bytes < capture.committedBytes) {
                const wanted = Math.min(block.length, capture.committedBytes - bytes);
                const { bytesRead } = await handle.read(block, 0, wanted, begin + bytes);
                assert.ok(bytesRead > 0);
                assert.ok(!block.subarray(0, bytesRead).some((v) => v > 127 || v === 126));
                digest.update(block.subarray(0, bytesRead));
                bytes += bytesRead;
            }
            const tail = Buffer.alloc(4096);
            const { bytesRead } = await handle.read(tail, 0, tail.length, begin + bytes);
            const ending = tail.subarray(0, bytesRead).toString('utf8');
            if (format === 'markdown')
                assert.equal(ending, '\n~~~\n\n---\n\n**Export integrity:** all 1 captures read through their pinned committed high-water marks. **Incomplete captures:** 0.\n');
            else assert.equal(ending, '\n');
            assert.equal((await handle.read(tail, 0, 1, begin + bytes + bytesRead)).bytesRead, 0);
        }
        assert.equal(bytes, capture.committedBytes);
        assert.equal(digest.digest('hex'), rawSHA256);
    } finally {
        await handle.close();
    }
}

async function main() {
    assert.equal(process.platform, 'linux');
    assert.equal(process.arch, 'x64');
    assert.equal(process.env.GITHUB_ACTIONS, 'true');
    assert.equal(process.env.GITHUB_REPOSITORY, 'brucerry/embedded-linux-diagnostic-hub');
    assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
    assert.equal(process.env.GITHUB_RUN_ATTEMPT, '1');
    assert.equal(process.env.GITHUB_REF, 'refs/heads/ci/v060-appimage-stock-csv-md-text-20261222');
    assert.equal(process.env.HUB_TEST_STOCK_REPEAT_PROFILE, 'appimage-33mib-stock-csv-md-text-v1');
    assert.equal(STOCK_ROUNDS, 1);
    assert.equal(STOCK_WARMUP, 0);
    assert.equal(STOCK_MEASURED, 1);
    assert.equal(STOCK_SPACING_MS, 0);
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
    const destinationFiles = formats.map(({ extension }) => path.join(output, 'selected.' + extension));
    const catalogDirectory = path.join(profile, 'captures-v1');
    const catalogNames = async () =>
        (await fs.readdir(catalogDirectory)).filter((n) =>
            /^\.catalog-[a-f0-9-]{36}\.sqlite$/.test(n),
        );
    assert.deepEqual(await fs.readdir(profile), [], 'Live profile has no seeded captures.');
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
            ({ dialog }, { bridge, destinationFiles: files, formats: expected }) => {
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
                            options.defaultPath !== 'automation-results.' + expected[ordinal]?.extension ||
                            options.filters?.length !== 1 ||
                            options.filters[0].name !== expected[ordinal]?.name.toUpperCase() ||
                            options.filters[0].extensions.length !== 1 ||
                            options.filters[0].extensions[0] !== expected[ordinal]?.extension ||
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
            { bridge, destinationFiles, formats },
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
        const formatControl = view.getByLabel('Export format', { exact: true });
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
        let previousElapsed = -1;
        const checkpoint = async (stage: 'startup' | 'ready' | 'capture-joined' | 'csv-joined' | 'markdown-joined' | 'text-joined' | 'retired') => {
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
            assert.ok(elapsedMs >= previousElapsed && elapsedMs <= STOCK_MAXIMUM_MS);
            previousElapsed = elapsedMs;
            censusCheckpoints.push({stage,elapsedMs,rows,mainMemoryUsage:liveMain.memory,
                rendererV8,rendererUnsupported:rendererV8 ? ['arrayBuffers','external'] :
                    ['heapUsed','heapTotal','arrayBuffers','external']});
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
        await checkpoint('startup');
        const exports = [];
        const i = 0;
        round = i;
        await disk();
        await checkpoint('ready');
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
            await checkpoint('capture-joined');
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
            const rawSHA256 = raw.digest('hex');
            const selectedCapture = { captureId: capture.id, rawBytes: capture.committedBytes, rawSHA256 };
            const row = view.locator('tr[data-capture-id="' + capture.id + '"]');
            await view.getByRole('button', { name: 'Refresh stored results', exact: true }).click();
            await expect(row).toHaveCount(1);
            await row.getByRole('checkbox').check();
            for (const [ordinal, { name }] of formats.entries()) {
                phase = 'live-reference-encoder';
                const digest = createHash('sha256');
                let referenceBytes = 0;
                for await (const b of streamCaptureReport(reference, name, {
                    ids: [capture.id], title: 'Selected Serial captures',
                })) {
                    referenceBytes += b.length;
                    assert.ok(referenceBytes <= 128 * 1024 ** 2);
                    digest.update(b);
                }
                assert.ok(referenceBytes > capture.committedBytes);
                const referenceSHA256 = digest.digest('hex');
                phase = 'positive-destination-fresh';
                const destination = destinationFiles[ordinal];
                assert.deepEqual(await fs.readdir(output), []);
                await assert.rejects(fs.lstat(destination), { code: 'ENOENT' });
                await formatControl.selectOption(name);
                await expect(formatControl).toHaveValue(name);
                await expect(formatControl.locator('option:checked')).toHaveText({
                    csv: 'CSV', markdown: 'Markdown', text: 'Text',
                }[name]);
                await expect(save).toBeEnabled();
                phase = 'positive-trigger';
                possiblyBusy = true;
                await save.click();
                await expect.poll(count, { timeout: 10000 }).toBe(ordinal + 1);
                await expect(save).toBeDisabled();
                phase = 'positive-dialog-join';
                await settle(ordinal + 1);
                phase = 'positive-saved-notice';
                await expect(view.getByText('Export saved.', { exact: true })).toBeVisible({ timeout: 45000 });
                await expect(save).toBeEnabled();
                await expect(cancel).toHaveCount(0);
                possiblyBusy = false;
                phase = 'positive-output-digest';
                const observed = await identity(destination, 128n * 1024n * 1024n);
                assert.equal(Number(observed.size), referenceBytes);
                assert.equal(observed.sha256, referenceSHA256);
                await verifyProjection(destination, name, capture, observations, rawSHA256);
                assert.deepEqual(await identity(destination, 128n * 1024n * 1024n), observed);
                phase = 'positive-output-custody';
                assert.deepEqual(await fs.readdir(output), [path.basename(destination)]);
                assert.deepEqual((await store.page()).records, [capture]);
                await checkCatalog();
                await checkpoint((name + '-joined') as 'csv-joined' | 'markdown-joined' | 'text-joined');
                phase = 'retire-isolated-cycle';
                const sameOutput = await fs.lstat(output, { bigint: true });
                assert.equal(sameOutput.dev, outputOwner.dev);
                assert.equal(sameOutput.ino, outputOwner.ino);
                const link = await fs.lstat(destination, { bigint: true });
                assert.ok(link.isFile() && link.nlink === 1n && link.dev === observed.dev &&
                    link.ino === observed.ino && link.uid === observed.uid && link.size === observed.size &&
                    link.ctimeNs === observed.ctimeNs && link.mtimeNs === observed.mtimeNs &&
                    link.mode === observed.mode);
                await fs.unlink(destination);
                assert.deepEqual(await fs.readdir(output), []);
                exports.push({ format: name satisfies Format, bytes: referenceBytes, sha256: observed.sha256,
                    reconstructedContentSHA256: rawSHA256, retired: true });
            }
            assert.equal(new Set(exports.map((entry) => entry.sha256)).size, 3);
            await row.getByRole('checkbox').uncheck();
            await expect(save).toBeDisabled();
            possiblyBusy = true;
            await store.delete(capture.id);
            assert.deepEqual((await store.page()).records, []);
            possiblyBusy = false;
            await checkCatalog();
            await checkpoint('retired');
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
        const censusReport = Buffer.from(JSON.stringify({
            schemaVersion: 1, kind:'stock-linux-observed-census', status:'diagnostic-only',
            releaseAcceptance:false, wholeGroupVerified:false, loaderQualified:false, forcedGC:false,
            membership:'observed-descendants-and-isolated-pgid-if-present',
            isolatedPgid:census.privatePgid, exactScope:'stock-AppImage-native-selected-csv-markdown-text',
            selectedCapture, exports, loader, source:binding.source, package:binding.package,
            runtime, checkpointCoverage:censusCheckpoints, retirement,
        })+'\n');
        assert.ok(censusReport.length<=512*1024);
        assert.deepEqual(censusCheckpoints.map(c=>c.stage),
            ['startup','ready','capture-joined','csv-joined','markdown-joined','text-joined','retired']);
        await fs.writeFile(path.join(root,'native-stock-linux-observed-census.json'),censusReport,
            {flag:'wx',mode:0o600});
        console.log('HUB_APPIMAGE_STOCK_CENSUS_SHA256=' +
            createHash('sha256').update(censusReport).digest('hex'));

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
    if (round !== null) console.error('HUB_APPIMAGE_STOCK_33MIB_NONPASS_ROUND=' + round);
    process.exitCode = 1;
});
