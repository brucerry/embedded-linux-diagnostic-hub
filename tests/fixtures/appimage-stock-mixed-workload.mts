import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { expect, type ElectronApplication, type Page } from '@playwright/test';
import type { BaseWindow, SaveDialogOptions, SaveDialogReturnValue } from 'electron';
import type { DesktopBridge } from '../../shared/types';
import {
    CAPTURE_STORAGE,
    frameCrc,
    type CaptureRepository,
    type StoredCapture,
} from '../../shared/capture-store';
import { streamCaptureReport, type CaptureReportFormat } from '../../shared/capture-report';
import { startDesktopStockSshPeer } from './appimage-stock-direct-ssh-peer.mts';

type Busy = (busy: boolean) => void;
type Mark = (phase: string) => void;
export async function bounded<T>(
    work: Promise<T>,
    ms = 10000,
    label = 'mixed-stage-timeout',
): Promise<T> {
    const stop = new AbortController();
    try {
        return await Promise.race([
            work,
            sleep(ms, undefined, { signal: stop.signal }).then(() => {
                throw Error(label);
            }),
        ]);
    } finally {
        stop.abort();
    }
}

export async function exerciseStockSsh(
    page: Page,
    profile: string,
    busy: Busy,
    mark: Mark,
    checkpoint: (stage: 'ssh-ready' | 'collection-joined' | 'ssh-closed') => Promise<unknown>,
    identity: (file: string, limit: bigint) => Promise<{ sha256: string; mode: number | bigint }>,
    keepPeer: (peer: Awaited<ReturnType<typeof startDesktopStockSshPeer>>) => void,
    submitPeerClose: () => void,
) {
    mark('owned-loopback-listener');
    const peer = await startDesktopStockSshPeer();
    keepPeer(peer);
    const requested = peer.options;
    assert.deepEqual([requested.host, requested.auth], ['127.0.0.1', 'password']);
    const attemptId = randomBytes(16).toString('hex');
    const endpoint = requested.host + ':' + requested.port;
    mark('packaged-host-key-and-auth');
    busy(true);
    await bounded(
        page.evaluate(
            async ({ options, attemptId, endpoint, fingerprint }) => {
                if (location.href !== 'app://bundle/index.html' || options.host !== '127.0.0.1')
                    throw Error('Stock renderer or loopback binding changed.');
                const bridge = (window as unknown as { diagnosticHub?: DesktopBridge })
                    .diagnosticHub;
                if (!bridge?.connect || !bridge?.confirmHostKey || !bridge?.onHostKeyVerification)
                    throw Error('Packaged native SSH bridge unavailable.');
                const confirm = bridge.confirmHostKey.bind(bridge);
                let seen = 0;
                let accepted: Promise<unknown> | undefined;
                let badKey = false;
                const unsubscribe = bridge.onHostKeyVerification((request) => {
                    if (!request) return;
                    seen++;
                    if (
                        request.endpoint !== endpoint ||
                        request.received !== fingerprint ||
                        request.saved !== undefined ||
                        seen !== 1
                    ) {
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
                    if (badKey || seen !== 1 || !accepted)
                        throw Error('Host key confirmation not proven.');
                } finally {
                    unsubscribe();
                }
            },
            { options: requested, attemptId, endpoint, fingerprint: peer.fingerprint },
        ),
        25000,
        'packaged-connect-timeout',
    );
    busy(false);
    const knownPath = path.join(profile, 'known-hosts.json');
    const known = await identity(knownPath, 4096n);
    assert.equal(BigInt(known.mode) & 0o777n, 0o600n);
    assert.deepEqual(JSON.parse(await fs.readFile(knownPath, 'utf8')), {
        [endpoint]: peer.fingerprint,
    });
    await checkpoint('ssh-ready');
    mark('packaged-ssh-collect');
    busy(true);
    const snapshot = await bounded(
        page.evaluate(async () => {
            if (location.href !== 'app://bundle/index.html') throw Error('Stock renderer changed.');
            const bridge = (window as unknown as { diagnosticHub?: DesktopBridge }).diagnosticHub;
            if (!bridge?.collect) throw Error('Packaged native collection unavailable.');
            return await bridge.collect({ forceNetworkCapabilities: false });
        }),
        40000,
        'packaged-collect-timeout',
    );
    busy(false);
    const collection = peer.verify(snapshot);
    await checkpoint('collection-joined');
    mark('packaged-ssh-disconnect');
    busy(true);
    await bounded(
        page.evaluate(async () => {
            if (location.href !== 'app://bundle/index.html') throw Error('Stock renderer changed.');
            const bridge = (window as unknown as { diagnosticHub?: DesktopBridge }).diagnosticHub;
            if (!bridge?.disconnect) throw Error('Packaged native disconnect unavailable.');
            await bridge.disconnect();
        }),
        8000,
        'packaged-disconnect-timeout',
    );
    busy(false);
    submitPeerClose();
    const target = await peer.close(true);
    await checkpoint('ssh-closed');
    assert.deepEqual(await identity(knownPath, 4096n), known);
    return { collection, target };
}

export async function collectStockQuiescentGc(
    desktop: ElectronApplication,
    page: Page,
    pids: { main: number; renderer: number },
    busy: Busy,
    mark: Mark,
) {
    busy(true);
    const jsFlags = await bounded(
        desktop.evaluate(({ app }) => app.commandLine.getSwitchValue('js-flags')),
    );
    assert.ok(!/expose.gc/i.test(jsFlags));
    assert.equal(
        await bounded(page.evaluate(() => typeof (globalThis as unknown as { gc?: unknown }).gc)),
        'undefined',
    );
    const cdp = await bounded(desktop.context().newCDPSession(page));
    let joined = false;
    try {
        mark('stock-main-gc-ack');
        busy(true);
        const main = await bounded(
            desktop.evaluate(async () => {
                const api = process.getBuiltinModule('node:inspector');
                if (!api?.Session)
                    return { unavailable: 'stock-main-inspector-unavailable' } as const;
                const initial = api.url();
                if (initial !== undefined) {
                    const url = new URL(initial);
                    if (
                        url.protocol !== 'ws:' ||
                        !['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname)
                    )
                        throw Error('Unexpected pre-existing inspector listener.');
                }
                const forcedLaunchFlag = process.execArgv.some((flag) => /expose.gc/i.test(flag));
                if (
                    forcedLaunchFlag ||
                    typeof (globalThis as unknown as { gc?: unknown }).gc !== 'undefined'
                )
                    throw Error('Unexpected stock GC exposure.');
                const session = new api.Session();
                const before = process.memoryUsage();
                session.connect();
                let acknowledged = false;
                try {
                    acknowledged = await new Promise<boolean>((resolve) => {
                        session.post('HeapProfiler.collectGarbage', (error) => resolve(!error));
                    });
                } finally {
                    session.disconnect();
                }
                if (api.url() !== initial) throw Error('Inspector listener changed.');
                return {
                    pid: process.pid,
                    before,
                    after: process.memoryUsage(),
                    acknowledged,
                    noListenerAdded: true,
                    noExposeGc: true,
                };
            }),
        );
        assert.ok('pid' in main && main.before && main.after);
        assert.deepEqual(
            [main.acknowledged, main.noListenerAdded, main.noExposeGc],
            [true, true, true],
        );
        for (const side of [main.before, main.after])
            for (const value of [
                side.rss,
                side.heapUsed,
                side.heapTotal,
                side.arrayBuffers,
                side.external,
            ])
                assert.ok(Number.isSafeInteger(value) && value >= 0);

        assert.equal(main.pid, pids.main);
        mark('stock-renderer-gc-ack');
        busy(true);
        const renderer = await bounded(
            (async () => {
                const first = await cdp.send('Runtime.getHeapUsage');
                await cdp.send('HeapProfiler.collectGarbage');
                const last = await cdp.send('Runtime.getHeapUsage');
                assert.ok(
                    first.usedSize > 0 &&
                        last.usedSize > 0 &&
                        first.totalSize >= first.usedSize &&
                        last.totalSize >= last.usedSize,
                );
                return {
                    pid: pids.renderer,
                    before: { usedSize: first.usedSize, totalSize: first.totalSize },
                    after: { usedSize: last.usedSize, totalSize: last.totalSize },
                    acknowledged: true as const,
                };
            })(),
        );
        const stillRenderer = await bounded(
            desktop.evaluate(({ BrowserWindow }) => {
                const wins = BrowserWindow.getAllWindows();
                if (wins.length !== 1 || wins[0].webContents.getURL() !== 'app://bundle/index.html')
                    throw Error('Stock renderer target changed during GC.');
                return wins[0].webContents.getOSProcessId();
            }),
        );
        assert.equal(stillRenderer, pids.renderer);
        joined = true;
        return { mode: 'forced-observed-main-and-window-renderer', main, renderer };
    } finally {
        await bounded(cdp.detach());
        if (joined) busy(false);
    }
}

type InputIdentity = {
    sha256: string;
    mode: number | bigint;
    size: number | bigint;
    dev: number | bigint;
    ino: number | bigint;
    uid: number | bigint;
    nlink: number | bigint;
};
const formatPlan = [
    { name: 'json', extension: 'json', denied: true },
    { name: 'json', extension: 'json', denied: false },
    { name: 'csv', extension: 'csv', denied: false },
    { name: 'markdown', extension: 'md', denied: false },
    { name: 'text', extension: 'txt', denied: false },
] as const;
const boundedFile = 128n * 1024n * 1024n;

export async function exerciseStockMixedExports(
    desktop: ElectronApplication,
    panel: ReturnType<Page['locator']>,
    root: string,
    capture: StoredCapture,
    known: Buffer,
    catalogThrough: number,
    busy: Busy,
    mark: Mark,
    checkpoint: (stage: 'export-denied' | 'exports-joined') => Promise<unknown>,
    identity: (file: string, limit: bigint) => Promise<InputIdentity>,
) {
    assert.equal(known.length, capture.committedBytes);
    assert.ok(Number.isSafeInteger(catalogThrough) && catalogThrough >= capture.sequence);
    mark('mixed-export-owned-scratch');
    const output = path.join(root, 'mixed-exports');
    // Match the separately proven stock denial: denied parent is a sibling of ordinary output.
    const denied = path.join(root, 'denied-native-save');
    await fs.mkdir(output, { mode: 0o700 });
    await fs.mkdir(denied, { mode: 0o700 });
    const prior = path.join(denied, 'original.json');
    await fs.writeFile(prior, 'owned original destination\n', { mode: 0o600, flag: 'wx' });
    const sentinel = await identity(prior, 1024n);
    await fs.chmod(denied, 0o500);
    const owned = await fs.lstat(output, { bigint: true });
    const deniedOwned = await fs.lstat(denied, { bigint: true });
    assert.ok(owned.isDirectory() && deniedOwned.isDirectory() && owned.uid === deniedOwned.uid &&
        deniedOwned.uid > 0n && (deniedOwned.mode & 0o777n) === 0o500n &&
        await fs.realpath(denied) === denied);
    const checkDenied = async () => {
        const now = await fs.lstat(denied, { bigint: true });
        assert.ok(now.isDirectory() && now.uid === deniedOwned.uid && now.dev === deniedOwned.dev &&
            now.ino === deniedOwned.ino && now.mode === deniedOwned.mode);
        assert.deepEqual(await fs.readdir(denied), ['original.json']);
        assert.deepEqual(await identity(prior, 1024n), sentinel);
    };
    mark('mixed-export-kernel-canary-stock-rpc');
    const probe = await bounded(desktop.evaluate(async (_electron, { directory, leaf, uid, sentinel }) => {
        if (process.getuid?.() !== uid || uid <= 0) return 'native-uid-mismatch';
        const fs = process.getBuiltinModule('node:fs');
        if (!fs) return 'native-fs-unavailable';
        const c = fs.constants;
        try {
            const existing = await fs.promises.open(directory + '/original.json', c.O_RDONLY | c.O_NOFOLLOW);
            try {
                const info = await existing.stat({ bigint: true });
                if (!info.isFile() || info.nlink !== 1n || Number(info.uid) !== uid ||
                    String(info.dev) !== sentinel.dev || String(info.ino) !== sentinel.ino)
                    return 'sentinel-identity-mismatch';
            } finally { await existing.close(); }
        } catch { return 'native-sentinel-read-failed'; }
        try {
            const unexpected = await fs.promises.open(directory + '/' + leaf,
                c.O_RDWR | c.O_CREAT | c.O_EXCL | c.O_NOFOLLOW | c.O_NONBLOCK, 0o600);
            await unexpected.close();
            return 'unexpected-write-access';
        } catch (error) {
            const code = (error as NodeJS.ErrnoException).code;
            return code === 'EACCES' ? code : code === 'EROFS' ? code :
                code === 'EPERM' ? code : code === 'EEXIST' ? code :
                code === 'ENOENT' ? code : 'other-kernel-error';
        }
    }, { directory: denied, leaf: '.independent-denied-open', uid: process.getuid!(),
        sentinel: { dev: String(sentinel.dev), ino: String(sentinel.ino) } }));
    mark('mixed-export-kernel-result-' + probe);
    assert.equal(probe, 'EACCES');
    const errno = probe;
    mark('mixed-export-sentinel-preservation');
    await checkDenied();
    mark('mixed-export-dialog-hook-installation');

    const plan = formatPlan.map((row) => ({
        ...row,
        file: row.denied ? prior : path.join(output, 'selected.' + row.extension),
    }));
    const key = '__hubStockMixedSaveOwner';
    type DialogOwner = { count(): number; settle(n: number): void; restore(): void };
    await bounded(
        desktop.evaluate(
            ({ dialog }, { key, plan }) => {
                const realm = globalThis as typeof globalThis &
                    Record<string, DialogOwner | undefined>;
                if (realm[key]) throw Error('Dialog owner already present.');
                const original = dialog.showSaveDialog;
                let n = 0;
                let pending: ((v: SaveDialogReturnValue) => void) | undefined;
                const { hook } = {
                    async hook(_: BaseWindow | SaveDialogOptions, options?: SaveDialogOptions) {
                        const step = plan[n];
                        if (
                            !step ||
                            pending ||
                            options?.title !== 'Export stored command captures' ||
                            options.defaultPath !== 'automation-results.' + step.extension ||
                            options.filters?.length !== 1 ||
                            options.filters[0].name !== step.name.toUpperCase() ||
                            options.filters[0].extensions.join(',') !== step.extension
                        )
                            throw Error('Unexpected stock Save operation.');
                        n++;
                        return await new Promise<SaveDialogReturnValue>((resolve) => {
                            pending = resolve;
                        });
                    },
                };
                dialog.showSaveDialog = hook;
                realm[key] = {
                    count() {
                        return n;
                    },
                    settle(ordinal) {
                        if (
                            n !== ordinal ||
                            !pending ||
                            !plan[n - 1] ||
                            dialog.showSaveDialog !== hook
                        )
                            throw Error('Save owner changed.');
                        const resolve = pending;
                        pending = undefined;
                        resolve({ filePath: plan[n - 1].file, canceled: false });
                    },
                    restore() {
                        if (pending || n !== plan.length || dialog.showSaveDialog !== hook)
                            throw Error('Save owner not joined.');
                        dialog.showSaveDialog = original;
                        delete realm[key];
                    },
                };
            },
            { key, plan },
        ),
    );
    const count = () =>
        desktop.evaluate(
            (_e, k) => (globalThis as typeof globalThis & Record<string, DialogOwner>)[k].count(),
            key,
        );
    const settle = (n: number) =>
        desktop.evaluate(
            (_e, input) =>
                (globalThis as typeof globalThis & Record<string, DialogOwner>)[input.key].settle(
                    input.n,
                ),
            { key, n },
        );
    const select = panel.getByLabel('Export format', { exact: true });
    const save = panel.getByRole('button', { name: 'Download QA results', exact: true });
    const cancel = panel.getByRole('button', { name: 'Cancel export', exact: true });
    mark('mixed-export-scope-selected');
    await panel.getByLabel('Export scope', { exact: true }).selectOption('selected');
    const checkbox = panel
        .locator('tr[data-capture-id="' + capture.id + '"]')
        .getByRole('checkbox');
    mark('mixed-export-target-checkbox');
    await checkbox.check();
    const reference = {
        async pin() {
            return { through: catalogThrough, async release() {} };
        },
        async page() {
            return { records: [capture], next: null };
        },
        async *read(id: string) {
            assert.equal(id, capture.id);
            yield { type: 'metadata', capture };
            for (let offset = 0; offset < known.length; offset += CAPTURE_STORAGE.frameBytes) {
                const bytes = known.subarray(offset, offset + CAPTURE_STORAGE.frameBytes);
                yield {
                    type: 'frame',
                    // Raw JSON preserves the wire-frame member order from CaptureWriter.
                    frame: {
                        observation: 0,
                        receivedAt: capture.firstReceivedAt,
                        stream: 'serial',
                        offset,
                        totalBytes: known.length,
                        bytes,
                        crc32: frameCrc(bytes),
                    },
                };
            }
        },
    } as unknown as CaptureRepository;
    const exports = [];
    for (const [i, item] of plan.entries()) {
        mark('mixed-stock-save-' + item.name + (item.denied ? '-denied' : ''));
        await select.selectOption(item.name);
        await expect(select).toHaveValue(item.name);
        await expect(save).toBeEnabled();
        if (!item.denied) await assert.rejects(fs.lstat(item.file), { code: 'ENOENT' });
        busy(true);
        await save.click();
        await expect.poll(count, { timeout: 10000 }).toBe(i + 1);
        await expect(save).toBeDisabled();
        await bounded(settle(i + 1));
        if (item.denied) {
            await expect(
                panel.getByText('Native Results export did not complete.', { exact: true }),
            ).toBeVisible();
            await expect(
                panel.getByText('Export did not complete; stored captures are retained.', {
                    exact: true,
                }),
            ).toBeVisible();
        } else
            await expect(panel.getByText('Export saved.', { exact: true })).toBeVisible({
                timeout: 45000,
            });
        await expect(save).toBeEnabled();
        await expect(cancel).toHaveCount(0);
        busy(false);
        await checkDenied();
        if (item.denied) {
            assert.deepEqual(await fs.readdir(output), []);
            await checkpoint('export-denied');
            continue;
        }
        const actual = await identity(item.file, boundedFile);
        const digest = createHash('sha256');
        let length = 0;
        for await (const bytes of streamCaptureReport(reference, item.name as CaptureReportFormat, {
            ids: [capture.id],
            title: 'Selected Serial captures',
        })) {
            length += bytes.length;
            assert.ok(BigInt(length) <= boundedFile);
            digest.update(bytes);
        }
        assert.equal(BigInt(actual.size), BigInt(length));
        assert.equal(actual.sha256, digest.digest('hex'));
        assert.deepEqual(
            (await fs.readdir(output)).sort(),
            [path.basename(item.file)],
        );
        const outputIdentity = await fs.lstat(output, { bigint: true });
        assert.equal(outputIdentity.dev, owned.dev);
        assert.equal(outputIdentity.ino, owned.ino);
        assert.deepEqual(await identity(item.file, boundedFile), actual);
        await fs.unlink(item.file);
        assert.deepEqual(await fs.readdir(output), []);
        exports.push({ format: item.name, bytes: length, sha256: actual.sha256, retired: true });
    }
    await checkbox.uncheck();
    await bounded(
        desktop.evaluate(
            (_e, k) => (globalThis as typeof globalThis & Record<string, DialogOwner>)[k].restore(),
            key,
        ),
    );
    assert.equal(new Set(exports.map((entry) => entry.sha256)).size, 4);
    await checkpoint('exports-joined');
    await checkDenied();
    return { kernelCanary: errno, destinationPreserved: true, noPartialOutput: true, exports };
}
