/** Hosted-only AppImage diagnostic of real native cancellation before the first write.
 * The only in-process substitution is the OS Save-dialog result/timing. It is not
 * mid-read cancellation, uninstrumented UI automation, memory or release evidence. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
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
    'launch',
    'navigation',
    'cancel',
    'positive-control',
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

    phase = 'launch';
    const allow = new Set([
        'HOME',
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
        env: { ...env, APPIMAGE_EXTRACT_AND_RUN: '1' },
        timeout: 30000,
    });
    const child = desktop.process();
    const closed = new Promise<{ code: number | null; signal: string | null }>((resolve) =>
        child.once('close', (code, signal) => resolve({ code, signal })),
    );
    const live = await desktop.evaluate(({ app }) => ({
        packaged: app.isPackaged,
        version: app.getVersion(),
        profile: app.getPath('userData'),
        image: process.env.APPIMAGE,
        sandbox: !app.commandLine.hasSwitch('no-sandbox') && !process.env.ELECTRON_DISABLE_SANDBOX,
    }));
    assert.equal(live.packaged, true);
    assert.equal(live.version, '0.6.0');
    assert.equal(live.sandbox, true);
    assert.ok(live.profile === profile && live.image !== undefined);
    assert.ok((await fs.realpath(live.image)) === artifact);
    const bridge = '__hubPackagedCancelBeforeWrite';
    type Observer = { count(): number; settle(n: number): void; restore(): void };
    await desktop.evaluate(
        ({ dialog }, { bridge, cancelledPath, savedPath }) => {
            const realm = globalThis as typeof globalThis & Record<string, Observer | undefined>;
            if (realm[bridge]) throw Error('Observer already installed.');
            const original = dialog.showSaveDialog;
            const files = [cancelledPath, savedPath];
            let ordinal = 0;
            let pending: ((value: { canceled: boolean; filePath: string }) => void) | undefined;
            const hook: typeof original = async (
                _: BaseWindow | SaveDialogOptions,
                options?: SaveDialogOptions,
            ): Promise<SaveDialogReturnValue> => {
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
            };
            dialog.showSaveDialog = hook;
            realm[bridge] = {
                count: () => ordinal,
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
            (_e, key) => (globalThis as typeof globalThis & Record<string, Observer>)[key].count(),
            bridge,
        );
    const settle = (n: number) =>
        desktop.evaluate(
            (_e, input) =>
                (globalThis as typeof globalThis & Record<string, Observer>)[input.bridge].settle(
                    input.n,
                ),
            { bridge, n },
        );
    phase = 'cancel';
    await expect(view.getByText('Export cancelled.', { exact: true })).toHaveCount(0);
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
    assert.deepEqual(await fs.readdir(output), ['cancelled.json']);
    assert.deepEqual(await identity(cancelledPath, 1024n), original);
    assert.deepEqual(await fs.readFile(cancelledPath), old);

    phase = 'positive-control';
    await assert.rejects(fs.lstat(savedPath), { code: 'ENOENT' });
    await save.click();
    await expect.poll(count, { timeout: 10000 }).toBe(2);
    await settle(2);
    await expect(view.getByText('Export saved.', { exact: true })).toBeVisible();
    await expect(save).toBeEnabled();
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

    phase = 'shutdown';
    await desktop.evaluate(
        (_e, key) => (globalThis as typeof globalThis & Record<string, Observer>)[key].restore(),
        bridge,
    );
    await desktop.evaluate(({ app }) => {
        setImmediate(() => app.quit());
    });
    const timer = new AbortController();
    try {
        assert.deepEqual(
            await Promise.race([
                closed,
                sleep(15000, undefined, { signal: timer.signal }).then(() => {
                    throw Error('Normal close not observed.');
                }),
            ]),
            { code: 0, signal: null },
        );
    } finally {
        timer.abort();
    }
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
    console.log('HUB_APPIMAGE_NATIVE_CANCEL_BEFORE_WRITE_DIAGNOSTIC_PASSED');
}
void main().catch(() => {
    console.error('HUB_APPIMAGE_NATIVE_CANCEL_BEFORE_WRITE_NONPASS=' + phase);
    process.exitCode = 1;
});
