/** Hosted Apple Silicon diagnostic; never select an interactive user's machine. */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { _electron, expect } from '@playwright/test';
import { verifyNativeAggregateExport, type NativeExportObservation } from './fixtures/native-aggregate-export-observation';

assert.equal(process.platform, 'darwin');
assert.equal(process.arch, 'arm64');
const runner = await fs.realpath(process.env.RUNNER_TEMP ?? '');
const root = await fs.realpath(process.env.HUB_PRIVATE_RESULTS_SAVE_SMOKE ?? '');
assert.equal(path.dirname(root), runner);
assert.match(path.basename(root), /^\.hub-results-save-[a-zA-Z0-9]+$/);
const profile = path.join(root, 'profile');
const electronPath = await fs.realpath(path.resolve('node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'));
const allowedEnvironment = new Set(['HOME', 'PATH', 'TMPDIR', 'RUNNER_TEMP', 'USER', 'LOGNAME', 'LANG', 'LC_ALL']);
const entries = Object.entries(process.env).filter(
    (pair): pair is [string, string] => allowedEnvironment.has(pair[0]) && typeof pair[1] === 'string',
);
const outcome = process.env.HUB_PRIVATE_RESULTS_OUTCOME;
assert.ok(outcome === 'cancelled' || outcome === 'read-failure');
const env = { ...Object.fromEntries(entries), HUB_PRIVATE_RESULTS_SAVE_SMOKE: root, HUB_PRIVATE_RESULTS_OUTCOME: outcome };
const app = await _electron.launch({
    executablePath: electronPath, args: [process.cwd(), '--user-data-dir='+profile, '--disable-background-networking'],
    env, chromiumSandbox: true, timeout: 30000,
});
const child = app.process();
const exit = new Promise<{ code: number | null; signal: string | null }>(resolve =>
    child.once('exit', (code, signal) => resolve({code, signal})));
const browserReady = await app.firstWindow({ timeout: 20000 });
await browserReady.waitForURL('app://bundle/index.html', { timeout: 15000 });
await expect.poll(() => app.evaluate(({ app }) => {
    const fixture = (globalThis as any).__hubPrivateResultsSave;
    return fixture !== undefined && !app.commandLine.hasSwitch('no-sandbox')
        && !process.env.ELECTRON_DISABLE_SANDBOX;
}), { timeout: 10000 }).toBe(true);
await browserReady.getByRole('button', { name: 'Automation', exact: true }).click();
const flow = browserReady.getByRole('region', { name: 'Automation', exact: true });
await flow.getByRole('navigation', { name: 'Automation setup steps' })
    .getByRole('button', { name: /Connection/ }).click();
const transport = flow.getByLabel('Automation transport', { exact: true });
await expect(transport).toHaveValue('ssh');
await transport.selectOption('serial');
await expect(transport).toHaveValue('serial');
const view = flow.locator('[aria-label="Stored Serial captures"]');
await expect(view).toBeVisible();
const refresh = view.getByRole('button', { name: 'Refresh stored results', exact: true });
await expect(refresh).toBeEnabled();
await refresh.click();
const firstRows = view.locator('tr[data-capture-id]');
const target = view.getByRole('checkbox', { name: /^Select result Private Results Save fixture / });
const next = view.getByRole('button', {name:'Next page',exact:true});
await expect(firstRows.first()).toBeVisible();
await expect(view.getByRole('checkbox', { name: /^Select result Supplemental private capture 0 / })).toBeVisible();
await expect(target).toHaveCount(0);
await expect(next).toBeEnabled();
const initialPage = await firstRows.first().getAttribute('data-capture-id');
assert.ok(initialPage);
await next.click();
await expect.poll(() => firstRows.first().getAttribute('data-capture-id'),{timeout:10000}).not.toBe(initialPage);
await expect(target).toBeEnabled({timeout:10000});
await target.check();
await expect(target).toBeChecked();
const control = view.getByRole('button', {name:'Download QA results', exact:true});
const cancel = view.getByRole('button', {name:'Cancel export', exact:true});
const snapshot = (): Promise<NativeExportObservation> =>
    app.evaluate(() => (globalThis as any).__hubPrivateResultsSave.snapshot());
await view.getByLabel('Export format', {exact:true}).selectOption('json');
await view.getByLabel('Export scope', {exact:true}).selectOption('selected');
await expect(control).toBeEnabled();
const initial = await snapshot();
let downloads = 0;
const downloaded = () => { downloads++; };
browserReady.on('download', downloaded);
try {
    await app.evaluate(() => (globalThis as any).__hubPrivateResultsSave.prepareHeldReadCancellation());
    await control.click();
    await expect.poll(() => app.evaluate(() => (globalThis as any).__hubPrivateResultsSave.readReached()), {timeout:10000}).toBe(true);
    await expect(control).toBeDisabled();
    const held = await snapshot();
    let cancelling: NativeExportObservation | undefined;
    if (outcome === 'cancelled') {
        await expect(cancel).toBeEnabled();
        await cancel.click();
        await expect.poll(() => app.evaluate(() => (globalThis as any).__hubPrivateResultsSave.cancelReached()), {timeout:10000}).toBe(true);
        await expect(cancel).toBeDisabled();
        cancelling = await snapshot();
    }
    await app.evaluate(() => (globalThis as any).__hubPrivateResultsSave.releaseAndResumeSyntheticRead());
    const message = outcome === 'cancelled' ? 'Export cancelled.' : 'Native Results export did not complete.';
    const notice = view.getByRole(outcome === 'cancelled' ? 'status' : 'alert').filter({hasText:message});
    await expect(notice).toBeVisible();
    await expect(control).toBeEnabled();
    await expect(cancel).toHaveCount(0);
    const final = await snapshot();
    const ui = { accessible: await notice.isVisible(), text: (await notice.textContent()) ?? '',
        downloadEnabled:await control.isEnabled(), cancelVisible:await cancel.isVisible() };
    assert.equal(downloads,0);
    const receipt = verifyNativeAggregateExport(outcome === 'cancelled'
        ? {outcome,before:initial,held,cancelling:cancelling!,after:final,ui}
        : {outcome,before:initial,held,after:final,ui});
    assert.equal(receipt.qualified,false);
} finally {
    browserReady.off('download', downloaded);
    await app.evaluate(() => (globalThis as any).__hubPrivateResultsSave.releaseIfStillHeld());
}
await app.evaluate(({ app }) => { setImmediate(() => app.quit()); });
let timeout: NodeJS.Timeout | undefined;
try {
    const observed = await Promise.race([exit, new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(Error('Ordinary diagnostic quit not observed.')), 10000);
    })]);
    assert.deepEqual(observed, { code: 0, signal: null });
    console.log('HUB_NATIVE_AGGREGATE_EXPORT_DIAGNOSTIC_PASSED ' + outcome);
} finally {
    if (timeout) clearTimeout(timeout);
}
