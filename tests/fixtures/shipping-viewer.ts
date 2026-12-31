import assert from 'node:assert/strict';
import { expect, type Page } from '@playwright/test';
import {
    connectProductSerial,
    disconnectProductSerial,
    setProductCommand,
} from './memory-product-ui';
import {
    ProductViewerWorkers,
    exerciseViewerWhileLive,
    assertViewerRunUnchanged,
    type ViewerLiveCheckpoint,
} from './memory-product-viewer-lifecycle';
import type {} from './shipping-controls';
import type {} from './memory-product-app';
export async function shippingViewer(
    page: Page,
    input: {
        ordinal: number;
        workers: ProductViewerWorkers;
        visibility?: () => Promise<unknown>;
        downloads: () => number;
    },
) {
    const command = 'aggregate-held-viewer-' + input.ordinal;
    await page.evaluate(() =>
        window.memoryProduct.serial.configure({
            bytes: 64,
            delayMs: 0,
            stall: false,
            holdPrompt: true,
            tail: '',
        }),
    );
    await connectProductSerial(page);
    await setProductCommand(page, command);
    const flow = page.getByRole('region', { name: 'Automation', exact: true });
    await flow.getByRole('button', { name: 'Run once', exact: true }).click();
    await expect
        .poll(() =>
            page.evaluate(async (command) => {
                const rows = await window.memoryProduct.catalog(),
                    serial = window.memoryProduct.serial.snapshot();
                return (
                    rows.some(
                        (row) =>
                            row.command === command &&
                            row.state === 'active' &&
                            row.committedBytes === 64,
                    ) &&
                    serial.promptPending &&
                    !serial.stalled &&
                    serial.promptHeld &&
                    serial.remaining === 0
                );
            }, command),
        )
        .toBe(true);
    const readCheckpoint = async (): Promise<ViewerLiveCheckpoint> => {
        const value = await page.evaluate(async () => ({
            rows: await window.memoryProduct.catalog(),
            serial: window.memoryProduct.serial.snapshot(),
            session: window.memoryProduct.serialStatus(),
            refs: window.memoryProduct.pageRefs(),
            runner: window.memoryProduct.runnerState(),
        }));
        const row = value.rows.find((row) => row.command === command);
        assert.ok(row?.state === 'active' && value.refs.inspectionId);
        return {
            transport: 'serial',
            viewerIdentity: value.refs.inspectionId,
            runIdentity: row.runId,
            armGeneration: JSON.stringify([
                value.refs.inspectionId,
                value.refs.activityEpoch,
                value.session.generation,
            ]),
            captureId: row.id,
            busy: value.runner.busy,
            cleanupPending: value.runner.cleanupPending,
            captureState: 'active',
            commandDispatches: value.serial.writes,
            transportWriteBytes: value.serial.sent,
            receivedBytes: value.serial.produced,
            committedBytes: row.committedBytes,
            stall: {
                source: 'serial-prompt-withheld',
                id: JSON.stringify([value.serial.generation, value.serial.writes]),
                releasePending: value.serial.promptHeld && value.serial.promptPending,
            },
            acknowledgements: {
                status: 'unsupported',
                reason: 'Actual Serial WebStreams use write promises and durable append joins; this transport has no framed SSH ACK IDs.',
            },
        };
    };
    const before = await readCheckpoint();

    const visibility = input.visibility ? await input.visibility() : null;
    const after = await readCheckpoint();
    assertViewerRunUnchanged(before, after);
    const live = await exerciseViewerWhileLive(page, {
        transport: 'serial',
        expectedViewerIdentity: before.viewerIdentity,
        repeatCount: 2,
        readCheckpoint,
        workers: input.workers,
    });
    const failures = [];
    async function exercise(action: 'hold' | 'oversize', unmount: boolean) {
        const format: 'pdf' | 'png' = unmount ? 'pdf' : 'png';
        const start = input.downloads();
        await flow.getByRole('button', { name: 'Show flow', exact: true }).click();
        const dialog = page.getByRole('dialog', { name: 'Automation flow', exact: true });
        await expect(dialog).toBeVisible();
        if (!unmount)
            await expect(dialog.locator('.flow-identity')).toHaveText(before.viewerIdentity);
        const token = input.workers.baseline();
        await page.evaluate(
            ({ action, format }) =>
                window.shippingControls.armViewer(action, format as 'png' | 'pdf'),
            { action, format },
        );
        await dialog
            .getByRole('button', { name: 'Export ' + format.toUpperCase(), exact: true })
            .click();
        await expect.poll(() => input.workers.since(token).length, { timeout: 12000 }).toBe(1);
        const [worker] = input.workers.since(token);
        if (action === 'oversize') {
            await expect(dialog.getByRole('status', { name: 'Flow export status' })).toContainText(
                'Full PNG exceeds',
            );
        } else {
            await expect(dialog.getByRole('status', { name: 'Flow export status' })).toContainText(
                'Preparing full',
            );
            assert.deepEqual(await page.evaluate(() => window.shippingControls.viewerState()), {
                action,
                format,
                entered: true,
                terminated: false,
            });
            assert.ok(!input.workers.isClosed(worker));
        }
        if (unmount) await page.evaluate(() => window.memoryProduct.unmount());
        else await page.keyboard.press('Escape');
        await expect(dialog).toHaveCount(0);
        await expect.poll(() => input.workers.isClosed(worker), { timeout: 8000 }).toBe(true);
        const [retired] = input.workers.assertClosed([worker]);
        input.workers.releaseBaseline(token);
        input.workers.retireClosed([worker]);
        const state = await page.evaluate(() => {
            const state = window.shippingControls.viewerState();
            window.shippingControls.finishViewer();
            return state;
        });
        assert.deepEqual(state, { action, format, entered: true, terminated: true });
        assert.equal(input.downloads(), start);
        if (!unmount) assertViewerRunUnchanged(before, await readCheckpoint());
        return { state, unmount, closed: retired.event };
    }
    failures.push(await exercise('hold', false), await exercise('oversize', false));
    await page.evaluate(() => window.memoryProduct.serial.releaseOutput());
    await expect(flow.locator('.automation-state')).toContainText('Flow finished', {
        timeout: 120000,
    });
    await page.waitForFunction(
        () => {
            const row = window.memoryProduct.runnerState();
            return !row.busy && !row.cleanupPending;
        },
        undefined,
        { timeout: 10000 },
    );
    const completed = await page.evaluate(async (command) => {
        const row = (await window.memoryProduct.catalog()).find((row) => row.command === command);
        if (!row) throw Error('Held aggregate capture vanished.');
        return { row, read: await window.memoryProduct.readSummary(row.id) };
    }, command);
    assert.equal(completed.read.bytes, 81);
    assert.equal(completed.read.outcome?.completion, 'prompt-observed');
    await disconnectProductSerial(page);

    failures.push(await exercise('hold', true));
    await page.evaluate(() => window.memoryProduct.mount());
    await page.getByRole('button', { name: 'Automation', exact: true }).click();
    await expect(flow).toBeVisible();
    await expect
        .poll(() => page.evaluate(() => (window.memoryProduct as any).verifyRemount()))
        .toBe(true);
    return {
        coverage: [
            ...live.coverage,
            'viewer-export-cancel-failure',
            ...(visibility ? ['hide-show'] : []),
        ],
        before,
        after,
        visibility,
        command,
        activeSnapshots: live.observations.length,
        failures,
        capturedBytes: completed.read.bytes,
    };
}
