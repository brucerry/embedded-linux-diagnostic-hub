import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { expect, type Page } from '@playwright/test';
import type {} from './memory-product-app';

const flowOf = (page: Page) => page.getByRole('region', { name: 'Automation', exact: true });
const setup = async (page: Page, name: string) =>
    flowOf(page)
        .getByRole('navigation', { name: 'Automation setup steps' })
        .getByRole('button', { name: new RegExp(name) })
        .click();
export async function connectProductSerial(page: Page) {
    await page.getByRole('button', { name: 'Serial', exact: true }).click();
    const serial = page.getByRole('region', { name: 'Local serial terminal' });
    await serial.getByLabel('Local serial port', { exact: true }).selectOption('0');
    await serial.getByRole('button', { name: 'Connect', exact: true }).click();
    await expect(serial.getByText('Ready', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Automation', exact: true }).click();
    await setup(page, 'Connection');
    await flowOf(page).getByLabel('Automation transport').selectOption('serial');
    await flowOf(page).getByLabel('Serial completion prompt').fill('qualification# ');
    await flowOf(page).getByLabel('Serial automation line ending').selectOption('LF');
}
export async function setProductCommand(page: Page, command: string, resetDraft = false) {
    await setup(page, 'Commands');
    if (resetDraft) {
        const remove = flowOf(page).getByRole('button', { name: 'Remove', exact: true });
        while ((await remove.count()) > 1) await remove.last().click();
        await flowOf(page).getByLabel('Enabled', { exact: true }).check();
    }
    await flowOf(page).getByLabel('Command 1 script').fill(command);
    if (resetDraft) {
        await setup(page, 'Timing');
        await flowOf(page).getByLabel('Command timeout', { exact: true }).fill('240');
        await flowOf(page).getByLabel('Run mode', { exact: true }).selectOption('immediate');
        await flowOf(page).getByLabel('Command 1 delay', { exact: true }).fill('0');
        await flowOf(page).getByLabel('Repeat completed flow', { exact: true }).uncheck();
    }
    await setup(page, 'Review');
}
export async function runProductOnce(page: Page) {
    // The previous run's "Flow finished" can still be visible while the next
    // click queues its first write. Wait for *this* write before accepting idle.
    const writes = await page.evaluate(() => window.memoryProduct.serial.snapshot().writes);
    await flowOf(page).getByRole('button', { name: 'Run once', exact: true }).click();
    await page.waitForFunction(
        (prior) => {
            const state = window.memoryProduct.runnerState();
            return (
                window.memoryProduct.serial.snapshot().writes > prior &&
                !state.busy &&
                !state.cleanupPending
            );
        },
        writes,
        { timeout: 255000, polling: 100 },
    );
    assert.equal(
        await page.evaluate(() => window.memoryProduct.serial.snapshot().writes),
        writes + 1,
    );
    await expect(flowOf(page).locator('.automation-state')).toContainText('Flow finished', {
        timeout: 10000,
    });
    assert.equal((await page.evaluate(() => window.memoryProduct.runnerState())).busy, false);
}
export async function disconnectProductSerial(page: Page) {
    await page.getByRole('button', { name: 'Serial', exact: true }).click();
    const serial = page.getByRole('region', { name: 'Local serial terminal' });
    await serial.getByRole('button', { name: 'Disconnect', exact: true }).click();
    await page.waitForFunction(() => {
        const s = window.memoryProduct.serial.snapshot();
        return s.closes === s.opens && !s.readerActive && !s.writerActive && !s.pumping;
    });
    await page.getByRole('button', { name: 'Automation', exact: true }).click();
}
export type ProductViewerDownload = (
    format: string,
    action: () => Promise<void>,
) => Promise<Buffer>;
export async function exerciseProductViewer(page: Page, nativeDownload?: ProductViewerDownload) {
    const coverage: string[] = [];
    await flowOf(page).getByRole('button', { name: 'Show flow', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Automation flow', exact: true });
    await expect(dialog).toBeVisible();
    const card = dialog.locator('[data-ordinal="1"]');
    await card.focus();
    const before = await card.evaluate((e) => (e as HTMLElement).style.left);
    await card.press('ArrowRight');
    assert.notEqual(await card.evaluate((e) => (e as HTMLElement).style.left), before);
    const box = await card.boundingBox();
    assert.ok(box);
    await page.mouse.move(box.x + 30, box.y + 30);
    await page.mouse.down();
    await page.mouse.move(box.x + 75, box.y + 60, { steps: 3 });
    await page.mouse.up();
    await dialog.getByRole('button', { name: 'Fit graph', exact: true }).click();
    coverage.push('viewer-pointer-keyboard');
    assert.equal(
        await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches),
        true,
    );
    coverage.push('viewer-reduced-motion');
    let exportedBytes = 0;
    const files: { format: string; bytes: number; sha256: string }[] = [];
    for (const format of ['SVG', 'PNG', 'PDF']) {
        const action = () =>
            dialog.getByRole('button', { name: 'Export ' + format, exact: true }).click();
        const bytes = nativeDownload
            ? await nativeDownload(format, action)
            : await (async () => {
                  const download = page.waitForEvent('download');
                  await action();
                  const file = await download;
                  const privateRoot = process.env.HUB_PRODUCT_EVIDENCE;
                  assert.ok(
                      privateRoot,
                      'Viewer qualification needs its private artifact destination.',
                  );
                  const destination = path.join(
                      privateRoot,
                      'viewer-' + format.toLowerCase() + '.' + format.toLowerCase(),
                  );
                  await file.saveAs(destination);
                  return fs.readFile(destination);
              })();
        assert.ok(bytes.length > 100, `${format} download was empty.`);
        if (format === 'PDF') assert.equal(bytes.subarray(0, 5).toString(), '%PDF-');
        if (format === 'PNG')
            assert.deepEqual([...bytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
        files.push({
            format,
            bytes: bytes.length,
            sha256: createHash('sha256').update(bytes).digest('hex'),
        });
        exportedBytes += bytes.length;
        await expect(dialog.getByRole('status', { name: 'Flow export status' })).toContainText(
            format + ' exported',
        );
        coverage.push('viewer-' + format.toLowerCase());
    }
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
    // Real navigation unmounts the entire viewer subtree; its own effect performs disposal.
    coverage.push('viewer-unmount');
    return { coverage, exportedBytes, files };
}

/** Bounded development cycle through actual product UI; receipts are case-specific. */
export async function exerciseProductSerial(
    page: Page,
    context: {
        ordinal: number;
        payloadBytes: number;
        viewer: boolean;
        resetDraft?: boolean;
        faults?: boolean;
        nativeDownload?: ProductViewerDownload;
    },
) {
    const coverage: string[] = [];
    const operations: Record<string, unknown>[] = [];
    let viewerFiles: Awaited<ReturnType<typeof exerciseProductViewer>>['files'] | undefined;
    let capturedBytes = 0,
        exportedBytes = 0;
    await page.evaluate(
        (bytes) =>
            window.memoryProduct.serial.configure({
                bytes,
                delayMs: 1,
                stall: false,
                holdWrite: false,
                holdOpen: false,
            }),
        context.payloadBytes,
    );
    await connectProductSerial(page);
    const command = 'product-qualification-' + context.ordinal;
    await setProductCommand(page, command, context.resetDraft);
    await runProductOnce(page);
    let rows = await page.evaluate(() => window.memoryProduct.catalog());
    const first = rows.find((r) => r.command === command);
    assert.ok(first);
    const read = await page.evaluate((id) => window.memoryProduct.readSummary(id), first.id);
    const delivered = await page.evaluate(() => window.memoryProduct.serial.snapshot());
    const expected = context.payloadBytes + new TextEncoder().encode('\r\nqualification# ').length;
    assert.equal(read.bytes, expected);
    assert.equal(first.committedBytes, expected);
    assert.equal(first.state, 'complete');
    assert.equal(read.outcome?.completion, 'prompt-observed');
    capturedBytes += read.bytes;
    coverage.push('run-success');
    if (context.payloadBytes > 32 * 1024 ** 2) coverage.push('large-slow-capture');
    await page.evaluate(() => window.memoryProduct.serial.configure({ bytes: 64, delayMs: 0 }));
    await runProductOnce(page);
    rows = await page.evaluate(() => window.memoryProduct.catalog());
    assert.equal(rows.filter((r) => r.command === command).length, 2);
    coverage.push('same-generation-rearm');
    if (context.viewer) {
        const viewer = await exerciseProductViewer(page, context.nativeDownload);
        coverage.push(...viewer.coverage);
        viewerFiles = viewer.files;
        exportedBytes += viewer.exportedBytes;
    }
    if (context.faults) {
        for (const [method, label] of [
            ['begin', 'start'],
            ['append', 'append'],
            ['seal', 'seal'],
            ['record', 'outcome'],
        ] as const) {
            await page.evaluate((m) => {
                window.memoryProduct.faults.arm(m, 'hold');
                window.memoryProduct.serial.configure({ bytes: 32768, delayMs: 0 });
            }, method);
            await setProductCommand(page, command + '-cancel-' + label);
            await flowOf(page).getByRole('button', { name: 'Run once', exact: true }).click();
            await page.waitForFunction(
                () => window.memoryProduct.faults.status()?.entered === true,
            );
            const entered = await page.evaluate(
                () => window.memoryProduct.faults.status()?.entered,
            );
            await flowOf(page).getByRole('button', { name: 'Cancel run', exact: true }).click();
            const busy = await page.evaluate(() => window.memoryProduct.runnerState().busy);
            assert.equal(
                busy,
                true,
                'Runner published idle before the held real repository operation settled.',
            );
            await page.evaluate(() => window.memoryProduct.faults.release());
            await page.waitForFunction(() => !window.memoryProduct.runnerState().busy);
            await page.waitForFunction(() => {
                const s = window.memoryProduct.serial.snapshot();
                return !s.remaining && !s.promptPending && !s.pumping;
            });
            await page.evaluate(() => window.memoryProduct.faults.clear());
            operations.push({
                method,
                entered,
                busy,
                joined: await page.evaluate(() => !window.memoryProduct.runnerState().busy),
            });
            coverage.push('cancel-' + label);
        }
        for (const [method, label] of [
            ['begin', 'quota-before-begin'],
            ['append', 'quota-append'],
        ] as const) {
            await page.evaluate((m) => {
                window.memoryProduct.faults.arm(m, 'quota');
                window.memoryProduct.serial.configure({ bytes: 32768, delayMs: 0 });
            }, method);
            const before = await page.evaluate(() => window.memoryProduct.serial.snapshot().sent);
            await setProductCommand(page, command + '-' + label);
            await flowOf(page).getByRole('button', { name: 'Run once', exact: true }).click();
            await page.waitForFunction(
                () =>
                    window.memoryProduct.faults.status()?.entered === true &&
                    !window.memoryProduct.runnerState().busy,
            );
            await page.waitForFunction(() => {
                const s = window.memoryProduct.serial.snapshot();
                return !s.remaining && !s.promptPending && !s.pumping;
            });
            const after = await page.evaluate(() => window.memoryProduct.serial.snapshot().sent);
            if (method === 'begin')
                assert.equal(after, before, 'Quota before begin sent command bytes.');
            const failed = await page.evaluate(() => window.memoryProduct.catalog());
            if (method === 'append')
                assert.ok(
                    failed.some(
                        (r) =>
                            r.command.endsWith(label) &&
                            r.state === 'incomplete' &&
                            r.failure?.code === 'quota',
                    ),
                );
            await page.evaluate(() => window.memoryProduct.faults.clear());
            operations.push({ method, quota: true, before, after });
            coverage.push(label);
        }
    }
    await disconnectProductSerial(page);
    coverage.push('connect-disconnect');
    await expect(flowOf(page).locator('.automation-results')).toHaveAttribute('aria-busy', 'false');
    // A disconnect can queue the next catalog refresh before React marks the
    // table busy. Join the real repository reservation or bridge RPC as well.
    await expect
        .poll(
            async () =>
                page.evaluate(() => {
                    const { owners } = window.memoryProduct.ownership();
                    return (
                        Object.values(owners).every((value) => value === 0) &&
                        document.querySelector('.automation-results')?.getAttribute('aria-busy') ===
                            'false'
                    );
                }),
            { timeout: 6000, intervals: [60, 100, 200] },
        )
        .toBe(true);
    const ownership = await page.evaluate(() => window.memoryProduct.ownership());
    for (const [kind, count] of Object.entries(ownership.owners))
        assert.equal(count, 0, `Product ${kind} remains: ${JSON.stringify(ownership)}`);
    return {
        coverage,
        operations,
        viewerFiles,
        firstRead: {
            id: first.id,
            bytes: read.bytes,
            frames: read.frames,
            verified: read.crcAndBoundariesVerified,
            completion: read.outcome?.completion,
            delivered,
        },
        capturedBytes,
        exportedBytes,
        catalog: await page.evaluate(() => window.memoryProduct.catalog()),
        ownership,
    };
}
