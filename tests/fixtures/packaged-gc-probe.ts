import assert from 'node:assert/strict';
import { expect, type ElectronApplication, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';

export async function observePageCollection(page: Page) {
    const key = '__hubGCProbe_' + randomUUID().replaceAll('-', '');
    await page.evaluate((name) => {
        (globalThis as Record<string, unknown>)[name] = new WeakRef({});
    }, key);
    try {
        await expect
            .poll(
                async () => {
                    await page.requestGC();
                    return page.evaluate((name) => {
                        const probe = (globalThis as Record<string, unknown>)[name];
                        return probe instanceof WeakRef && probe.deref() === undefined;
                    }, key);
                },
                {
                    timeout: 6000,
                    message: 'The browser did not confirm collection of the test target.',
                },
            )
            .toBe(true);
    } finally {
        await page.evaluate((name) => {
            delete (globalThis as Record<string, unknown>)[name];
        }, key);
    }
}

export async function observePackagedDesktopGC(
    application: Pick<ElectronApplication, 'evaluate'>,
    page: Page,
    mode: 'normal' | 'forced',
) {
    const main = await application.evaluate(async ({ app }, force) => {
        if (!app.isPackaged || /expose.gc/i.test(app.commandLine.getSwitchValue('js-flags')))
            throw Error('Require the shipped Electron runtime and its normal launch flags.');
        if (typeof (globalThis as { gc?: unknown }).gc !== 'undefined')
            throw Error('Unexpected global GC exposure in the packaged main process.');
        const before = process.memoryUsage();
        if (force) {
            const inspector = process.getBuiltinModule('node:inspector');
            if (!inspector) throw Error('The packaged main process has no inspector API.');
            const listener = inspector.url();
            const session = new inspector.Session();
            session.connect();
            try {
                await new Promise<void>((resolve, reject) =>
                    session.post('HeapProfiler.collectGarbage', (error) =>
                        error ? reject(error) : resolve(),
                    ),
                );
            } finally {
                session.disconnect();
            }
            if (inspector.url() !== listener)
                throw Error('The inspector listener changed during collection.');
        }
        return { pid: process.pid, before, after: process.memoryUsage() };
    }, mode === 'forced');
    assert.ok(Number.isSafeInteger(main.pid) && main.pid > 0);
    for (const sample of [main.before, main.after])
        for (const bytes of Object.values(sample))
            assert.ok(Number.isSafeInteger(bytes) && bytes >= 0);
    assert.equal(
        await page.evaluate(() => typeof (globalThis as { gc?: unknown }).gc),
        'undefined',
    );
    if (mode === 'forced') await observePageCollection(page);
    return main;
}
