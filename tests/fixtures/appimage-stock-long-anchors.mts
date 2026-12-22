/** Real stock AppImage long anchors. Invoked only after the same owned native profile joins its mixed prelude. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { expect, type ElectronApplication, type Locator } from '@playwright/test';
import type { BaseWindow, SaveDialogOptions, SaveDialogReturnValue } from 'electron';
import { CAPTURE_STORAGE, frameCrc, type CaptureRepository } from '../../shared/capture-store';
import { CaptureWriter } from '../../shared/capture-writer';
import { streamCaptureReport } from '../../shared/capture-report';

export const STOCK_ANCHOR_WARM = 17;
export const STOCK_ANCHOR_MEASURED = 100;
export const STOCK_ANCHOR_ROUNDS = STOCK_ANCHOR_WARM + STOCK_ANCHOR_MEASURED;
export const STOCK_ANCHOR_DENY = STOCK_ANCHOR_WARM + 49;
const APPIMAGE_STOCK_REPEAT_BYTES = 33 * 1024 ** 2;
const STOCK_ANCHOR_WARM_SPACING = 18800;
const STOCK_ANCHOR_MEASURED_SPACING = 18250;
const stamp = '2026-12-22T12:00:00.000Z';
const old = Buffer.from('owned original anchor destination\n');
export type AnchorStage = 'anchor-ready' | 'anchor-capture-joined' | 'anchor-cancel-joined' |
    'anchor-denied-joined' | 'anchor-save-joined' | 'anchor-retired';

export const stockAnchorLabel = (i: number) => 'Packaged native repeat ' + String(i).padStart(3, '0');
export function stockAnchorChunk(i: number) {
    assert.ok(Number.isSafeInteger(i) && i >= 0 && i < STOCK_ANCHOR_ROUNDS);
    const chunk = Buffer.alloc(128 * 1024, 65 + (i % 26));
    chunk.write('STOCK-' + String(i).padStart(3, '0') + '\n', 0, 'ascii');
    return chunk;
}
export function stockAnchorSchedule(i: number) {
    assert.ok(Number.isSafeInteger(i) && i >= 0 && i < STOCK_ANCHOR_ROUNDS);
    const measured = i >= STOCK_ANCHOR_WARM;
    return { measured, offset: measured ? (i-STOCK_ANCHOR_WARM)*STOCK_ANCHOR_MEASURED_SPACING : i*STOCK_ANCHOR_WARM_SPACING };
}
interface InputIdentity {
    sha256: string; size: number | bigint; mode: number | bigint;
    dev: number | bigint; ino: number | bigint; uid: number | bigint; nlink: number | bigint;
    ctimeNs: bigint; mtimeNs: bigint;
}
type AnchorSample = { elapsedMs: number };
export async function runStockLongAnchors<T extends AnchorSample>(context: {
    desktop: ElectronApplication;
    view: Locator;
    root: string;
    store: CaptureRepository;
    initialHighWater: number;
    modeStarted: number;
    checkpoint(stage: AnchorStage, ordinal: number): Promise<T>;
    identity(file: string, limit: bigint): Promise<InputIdentity>;
    checkCatalog(): Promise<void>;
    busy(active: boolean): void;
    mark(phase: string): void;
}) {
    const { desktop, view, root, store, initialHighWater, modeStarted, checkpoint: observe,
        identity, checkCatalog, busy, mark } = context;
    assert.equal(initialHighWater, 2, 'Only the joined mixed hit and decoy may precede anchors.');
    assert.deepEqual((await store.page()).records, []);
    const output = path.join(root, 'long-anchor-reports'),
        deniedDirectory = path.join(root, 'long-anchor-denied');
    for (const directory of [output, deniedDirectory]) await fs.mkdir(directory, { mode: 0o700 });
    const outputOwner = await fs.lstat(output, { bigint: true });
    const deniedPath = path.join(deniedDirectory, 'original.json');
    await fs.writeFile(deniedPath, old, { flag: 'wx', mode: 0o600 });
    const deniedIdentity = await identity(deniedPath, 1024n);
    await fs.chmod(deniedDirectory, 0o500);
    const deniedOwner = await fs.lstat(deniedDirectory, { bigint: true });
    assert.ok(deniedOwner.isDirectory() && deniedOwner.uid > 0n && deniedOwner.uid === outputOwner.uid &&
        deniedOwner.mode % 0o1000n === 0o500n);
    const assertDeniedUnchanged = async () => {
        const actual = await fs.lstat(deniedDirectory, { bigint: true });
        assert.deepEqual([actual.dev, actual.ino, actual.mode, actual.uid],
            [deniedOwner.dev, deniedOwner.ino, deniedOwner.mode, deniedOwner.uid]);
        assert.deepEqual(await fs.readdir(deniedDirectory), ['original.json']);
        assert.deepEqual(await identity(deniedPath, 1024n), deniedIdentity);
        assert.deepEqual(await fs.readFile(deniedPath), old);
    };
    // A real stock-main exclusive create must be denied before attributing the measured Save error.
    const errno = await desktop.evaluate(async (_electron, directory) => {
        const fs = process.getBuiltinModule('node:fs');
        if (!fs || !process.getuid?.()) throw Error('Worker is not the non-root stock main.');
        try {
            const handle = await fs.promises.open(directory + '/.denied-create-canary',
                fs.constants.O_RDWR | fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_NOFOLLOW, 0o600);
            await handle.close();
            return 'unexpected-write-access';
        } catch (error) {
            return (error as NodeJS.ErrnoException).code === 'EACCES' ? 'EACCES' : 'unexpected-errno';
        }
    }, deniedDirectory);
    assert.equal(errno, 'EACCES');
    await assertDeniedUnchanged();
    const seenCaptureIds = new Set<string>(), seenRaw = new Set<string>(), seenSaved = new Set<string>();
    const captureRecords: { input: { captureId: string; rawBytes: number; rawSHA256: string }; saved: { bytes: number; sha256: string } }[] = [];
    const inputs = [];
    const disk = async () => {
        const available = await fs.statfs(root, { bigint: true });
        assert.ok(available.bsize * available.bavail >= 512n * 1024n ** 2n);
    };
    await disk();
    for (let i = 0; i < STOCK_ANCHOR_ROUNDS; i++) {
        const cancelledPath = path.join(output, 'cancelled-' + i + '.json');
        const savedPath = path.join(output, 'saved-' + i + '.json');
        await fs.writeFile(cancelledPath, old, { flag: 'wx', mode: 0o600 });
        inputs.push({ cancelledPath, savedPath, original: await identity(cancelledPath, 1024n) });
    }
    const sentinelNames = inputs.map(v => path.basename(v.cancelledPath)).sort();
    const destinationFiles = inputs.flatMap(({ cancelledPath, savedPath }, i) =>
        i === STOCK_ANCHOR_DENY ? [cancelledPath, deniedPath, savedPath] : [cancelledPath, savedPath]);
    await view.getByLabel('Search automation results', { exact: true }).fill('');
    await view.getByLabel('Export scope', { exact: true }).selectOption('selected');
    await view.getByLabel('Export format', { exact: true }).selectOption('json');
    const save = view.getByRole('button', { name: 'Download QA results', exact: true });
    const cancel = view.getByRole('button', { name: 'Cancel export', exact: true });
    mark('long-anchor-stock-dialog-install');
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
    const count = () => desktop.evaluate(
        (_e, key) => (globalThis as typeof globalThis & Record<string, Observer>)[key].count(), bridge);
    const settle = (n: number) => desktop.evaluate(
        (_e, input) => (globalThis as typeof globalThis & Record<string, Observer>)[input.bridge].settle(input.n), { bridge, n });
    let checkpointPrevious = -1;
    const checkpoint = async (stage: AnchorStage, i: number) => {
        const sample = await observe(stage, i);
        assert.ok(Number.isSafeInteger(sample.elapsedMs) && sample.elapsedMs > checkpointPrevious);
        checkpointPrevious = sample.elapsedMs;
        assert.ok(performance.now() - modeStarted <= 2340000, '39 minute operations cutoff exceeded.');
        return sample;
    };
    const rounds = [];
    let warmStart = 0, measuredStart = 0, firstWarmMs = -1, firstMeasuredMs = -1, dialogOrdinal = 0;
    for (const [i, input] of inputs.entries()) {
        await disk();
        const schedule = stockAnchorSchedule(i);
        if (i === 0) warmStart = performance.now();
        if (i === STOCK_ANCHOR_WARM) {
            assert.ok(checkpointPrevious - firstWarmMs >= 300000, 'Productive warm-up incomplete.');
            measuredStart = performance.now();
        }
        const target = (schedule.measured ? measuredStart : warmStart) + schedule.offset;
        const wait = Math.ceil(target - performance.now());
        if (wait > 0) await sleep(wait);
        assert.ok(performance.now() - modeStarted <= 2295000, 'No reserve to begin another anchor.');
        const samples = [await checkpoint('anchor-ready', i)];
        if (i === 0) firstWarmMs = samples[0].elapsedMs;
        if (i === STOCK_ANCHOR_WARM) firstMeasuredMs = samples[0].elapsedMs;
            mark('live-capture-storage');
            busy(true);
            const writer = await CaptureWriter.begin(store, {
                transport:'serial', receiveTimeSource:'local-client', runId: 'packaged-stock-measured',
                stepId: 'round-' + i, name: stockAnchorLabel(i),
                command: 'synthetic receive bytes through shipped storage IPC, no device command',
                startedAt: stamp,
            });
            const chunk = stockAnchorChunk(i);
            const raw = createHash('sha256');
            const observations = APPIMAGE_STOCK_REPEAT_BYTES / chunk.length;
            assert.ok(Number.isSafeInteger(observations));
            for (let n = 0; n < observations; n++) {
                raw.update(chunk);
                await writer.append(chunk, stamp, 'serial');
            }
            const capture = await writer.finish('prompt-observed');
            busy(false);
            assert.equal(capture.committedBytes, APPIMAGE_STOCK_REPEAT_BYTES);
            assert.equal(capture.observedBytes, APPIMAGE_STOCK_REPEAT_BYTES);
            assert.equal(capture.observations, observations);
            assert.equal(capture.sequence, initialHighWater + i + 1);
            assert.equal(capture.state, 'complete');
            assert.equal(capture.pendingObservation, null);
            assert.deepEqual((await store.page()).records, [capture]);
            await checkCatalog();
            samples.push(await checkpoint('anchor-capture-joined', i));
            mark('live-reference-encoder');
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
            mark('cancel');
            await expect(view.getByText('Export cancelled.', { exact: true })).toHaveCount(0);
            busy(true);
            await save.click();
            await expect.poll(count, { timeout: 10000 }).toBe(dialogOrdinal + 1);
            await expect(save).toBeDisabled();
            await cancel.click();
            await expect(cancel).toBeDisabled();
            await settle(dialogOrdinal + 1);
            await expect(view.getByText('Export cancelled.', { exact: true })).toBeVisible();
            await expect(save).toBeEnabled();
            await expect(cancel).toHaveCount(0);
            busy(false);
            assert.deepEqual(await identity(input.cancelledPath, 1024n), input.original);
            assert.deepEqual(await fs.readFile(input.cancelledPath), old);
            const names = sentinelNames;
            assert.deepEqual((await fs.readdir(output)).sort(), names);
            mark('memory-cancel-joined');
            await checkCatalog();
            samples.push(await checkpoint('anchor-cancel-joined', i));

            if (i === STOCK_ANCHOR_DENY) {
                mark('measured-anchor-native-denial');
                await assertDeniedUnchanged();
                await expect(view.getByText('Native Results export did not complete.', { exact: true })).toHaveCount(0);
                busy(true);
                await save.click();
                await expect.poll(count, { timeout: 10000 }).toBe(dialogOrdinal + 2);
                await expect(save).toBeDisabled();
                await settle(dialogOrdinal + 2);
                await expect(view.getByText('Native Results export did not complete.', { exact: true })).toBeVisible();
                await expect(view.getByText('Export did not complete; stored captures are retained.', { exact: true })).toBeVisible();
                await expect(save).toBeEnabled();
                await expect(cancel).toHaveCount(0);
                busy(false);
                await assertDeniedUnchanged();
                assert.deepEqual((await fs.readdir(output)).sort(), names);
                assert.deepEqual((await store.page()).records, [capture]);
                samples.push(await checkpoint('anchor-denied-joined', i));
                dialogOrdinal++;
            }

            mark('positive-destination-fresh');
            await assert.rejects(fs.lstat(input.savedPath), { code: 'ENOENT' });
            mark('positive-trigger');
            busy(true);
            await save.click();
            await expect.poll(count, { timeout: 10000 }).toBe(dialogOrdinal + 2);
            mark('positive-dialog-join');
            await settle(dialogOrdinal + 2);
            mark('positive-saved-notice');
            await expect(view.getByText('Export saved.', { exact: true })).toBeVisible({
                timeout: 45000,
            });
            await expect(save).toBeEnabled();
            await expect(cancel).toHaveCount(0);
            busy(false);
            mark('positive-output-digest');
            const observed = await identity(input.savedPath, 128n * 1024n * 1024n);
            const saved = { bytes: Number(observed.size), sha256: observed.sha256 };
            assert.deepEqual(saved, record.saved);
            mark('positive-output-custody');
            assert.deepEqual(
                (await fs.readdir(output)).sort(),
                [...names, path.basename(input.savedPath)].sort(),
            );
            assert.deepEqual(await identity(input.cancelledPath, 1024n), input.original);
            mark('memory-save-joined');
            await checkCatalog();
            samples.push(await checkpoint('anchor-save-joined', i));
            await row.getByRole('checkbox').uncheck();
            await expect(save).toBeDisabled();
            mark('retire-isolated-cycle');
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
            busy(true);
            await store.delete(capture.id);
            assert.deepEqual((await store.page()).records, []);
            busy(false);
            await checkCatalog();
            samples.push(await checkpoint('anchor-retired', i));
            dialogOrdinal += 2;
            if (i === STOCK_ANCHOR_DENY) await assertDeniedUnchanged();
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

        assert.ok(!seenCaptureIds.has(capture.id) && !seenRaw.has(record.input.rawSHA256) && !seenSaved.has(saved.sha256));
        seenCaptureIds.add(capture.id); seenRaw.add(record.input.rawSHA256); seenSaved.add(saved.sha256);
        if (i % 10 === 0) console.log('HUB_STOCK_LONG_ANCHOR_JOINED=' + i);
    }
    assert.equal(dialogOrdinal, destinationFiles.length);
    const measuredMs = checkpointPrevious - firstMeasuredMs;
    const warmMs = rounds[STOCK_ANCHOR_WARM - 1].samples.at(-1)!.elapsedMs - firstWarmMs;
    assert.ok(warmMs >= 300000);
    assert.ok(measuredMs >= 1800000 && measuredMs <= 1980000);
    assert.ok(performance.now() - modeStarted <= 2340000);
    await desktop.evaluate((_e, key) => (globalThis as typeof globalThis & Record<string, Observer>)[key].restore(), bridge);
    await assertDeniedUnchanged();
    assert.ok(performance.now() - modeStarted <= 2340000);
    return { rounds, warmMs, measuredMs, captureRecords, measuredDenialOrdinal: STOCK_ANCHOR_DENY };
}
