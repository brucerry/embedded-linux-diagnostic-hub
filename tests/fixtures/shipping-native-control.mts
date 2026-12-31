import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { randomUUID } from 'node:crypto';
import { readFile, unlink, lstat, readdir } from 'node:fs/promises';
import path from 'node:path';
import { expect, type Page } from '@playwright/test';
import { extractFile } from '@electron/asar';
import type { DesktopProbe } from './windows-portable-desktop.ts';
import {
    prepareNativeControl,
    observeNativeMainRuntime,
    nativeSink,
} from './shipping-native-inspect.mjs';
import {
    shippingSshModules,
    verifyShippingModules,
} from '../../scripts/lib/shipping-runtime-inspection.mjs';
import { verifyPackagedSsh } from '../../scripts/verify-shipping-ssh2.cjs';
import { assertAggregateWindowTransition } from './memory-product-aggregate-contract.ts';

export async function nativeControl(
    app: DesktopProbe,
    page: Page,
    directory: string,
    asar: string,
    portable: boolean,
) {
    const projection = (
        await build({
            entryPoints: ['tests/fixtures/shipping-native-projection.ts'],
            bundle: true,
            globalName: 'hubNativeProbe',
            format: 'iife',
            platform: 'node',
            write: false,
            target: 'es2022',
        })
    ).outputFiles[0].text;
    assert.ok(projection.length < 64000);
    verifyPackagedSsh(asar);
    async function loader() {
        return verifyShippingModules(
            await app.evaluate(shippingSshModules),
            asar,
            (relative: string) => Buffer.from(extractFile(asar, relative)),
        );
    }
    assert.ok(await app.evaluate(prepareNativeControl, { directory, portable }));
    const snapshot = async (operation = 'observe') =>
        app.evaluate(observeNativeMainRuntime, { operation, projection });
    const sink = async (action = 'status') => app.evaluate(nativeSink, action);
    return {
        snapshot,
        loader,
        sink,
        async visibility() {
            const start = await snapshot('before-minimize');
            async function transition(hidden: boolean) {
                await expect
                    .poll(async () => (await snapshot()).window.minimized, { timeout: 10000 })
                    .toBe(hidden);
                const state = await snapshot();
                const facts = {
                    kind: 'native' as const,
                    requestedHidden: hidden,
                    windowId: state.window.id,
                    nativeWindowState: state.window.minimized ? 'minimized' : 'normal',
                    documentVisibility: await page.evaluate(() => document.visibilityState),
                    activityLeaseHeld: state.activity.lease,
                    leaseRetained: state.window.leaseRetained,
                    backgroundThrottling: state.window.backgroundThrottling,
                };
                assert.equal(facts.windowId, start.window.id);
                assertAggregateWindowTransition(facts, hidden);
                return facts;
            }
            const minimized = await transition(true);
            await snapshot('restore');
            const restored = await transition(false);
            await snapshot('after-restore');
            return { minimized, restored };
        },
        async download(format: string, action: () => Promise<void>) {
            const viewer = /^(SVG|PNG|PDF)$/.test(format);
            assert.match(format, /^(SVG|PNG|PDF|md|json|txt|csv)$/);
            const file = path.join(directory, randomUUID() + '.' + format.toLowerCase());
            const before = await sink(file);
            if (viewer && portable) {
                const [download] = await Promise.all([
                    page.waitForEvent('download', { timeout: 18000 }),
                    action(),
                ]);
                await download.saveAs(file);
                assert.equal(await download.failure(), null);
                await download.delete();
            } else {
                await action();
                if (viewer)
                    await expect
                        .poll(async () => (await sink()).download, { timeout: 20000 })
                        .toBe('completed');
                else
                    await expect(page.getByText('Export saved.', { exact: true })).toBeVisible({
                        timeout: 15000,
                    });
            }
            const after = await sink();
            assert.equal(after.dialogs - before.dialogs, Number(!viewer));
            assert.equal(after.count - before.count, Number(viewer && !portable));
            const info = await lstat(file);
            assert.ok(
                info.isFile() && info.nlink === 1 && info.size > 0 && info.size <= 16 * 1024 ** 2,
            );
            const bytes = await readFile(file);
            assert.equal(bytes.length, info.size);
            await unlink(file);
            await sink('reset');
            return bytes;
        },
        async resultsControls(id: string) {
            const view = page.locator('[aria-label="Stored Serial captures"]');
            await view.getByLabel('Export scope', { exact: true }).selectOption('selected');
            const start = view.getByRole('button', { name: 'Download QA results', exact: true });
            const cancel = view.getByRole('button', { name: 'Cancel export', exact: true });
            const original = await page.evaluate(() => window.memoryProduct.catalog());
            const before = await page.evaluate((id) => window.memoryProduct.readSummary(id), id);
            const cases = [];
            for (const operation of ['arm-hold', 'arm-failure']) {
                const file = path.join(directory, randomUUID() + '.json');
                const seen = await sink(file);
                await snapshot(operation);
                await start.click();
                let pending;
                if (operation === 'arm-hold') {
                    await expect
                        .poll(async () => (await snapshot()).controlledRead?.entered, {
                            timeout: 10000,
                        })
                        .toBe(true);
                    const status = await snapshot();
                    const owners = status.capture.owners;
                    assert.ok(owners.export > 0 && owners.pin > 0 && owners.reader > 0);
                    assert.equal(status.exportState, 'active');
                    assert.equal(status.ingressState, 'active');
                    const files = await readdir(directory);
                    assert.equal(files.length, 1);
                    assert.match(files[0], /^\.diagnostic-hub-export-[0-9a-f-]{36}\.tmp$/);
                    pending = { owners, temporary: files.length };
                    await cancel.click();
                    await expect(start).toBeDisabled();
                    await snapshot('release');
                    await expect(view.getByText('Export cancelled.', { exact: true })).toBeVisible({
                        timeout: 10000,
                    });
                } else
                    await expect(view.getByRole('alert')).toContainText(
                        'Native Results export did not complete.',
                    );
                await expect(start).toBeEnabled({ timeout: 10000 });
                const status = await snapshot();
                assert.ok(status.controlledRead.entered && status.controlledRead.finished);
                assert.ok(Object.values(status.capture.owners).every((v) => v === 0));
                assert.equal(status.exportState, 'idle');
                assert.equal(status.ingressState, 'idle');
                assert.deepEqual(await readdir(directory), []);
                assert.equal((await sink('reset')).dialogs, seen.dialogs + 1);
                await snapshot('finish');
                assert.deepEqual(
                    await page.evaluate(() => window.memoryProduct.catalog()),
                    original,
                );
                assert.deepEqual(
                    await page.evaluate((id) => window.memoryProduct.readSummary(id), id),
                    before,
                );
                cases.push({
                    operation,
                    pending,
                    after: status.capture.owners,
                    verifiedBytes: before.bytes,
                });
            }
            return cases;
        },
    };
}
