/** Hosted Apple Silicon diagnostic; never select an interactive user's machine. */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { _electron, expect } from '@playwright/test';
import { exerciseNativeResultsCancel } from './fixtures/native-save-cancel-exercise';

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
const env = { ...Object.fromEntries(entries), HUB_PRIVATE_RESULTS_SAVE_SMOKE: root };
const app = await _electron.launch({
    executablePath: electronPath, args: [process.cwd(), '--user-data-dir='+profile, '--disable-background-networking'],
    env, chromiumSandbox: true, timeout: 30000,
});
const exit = new Promise<{ code: number | null; signal: string | null }>(resolve =>
    app.process().once('exit', (code, signal) => resolve({code, signal})));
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
await view.getByRole('checkbox', { name: /^Select result Private Results Save fixture / }).check();
const result = await exerciseNativeResultsCancel(browserReady, view, {
    snapshot: () => app.evaluate(() => (globalThis as any).__hubPrivateResultsSave.snapshot()),
    prepareHeldReadCancellation: () => app.evaluate(() => (globalThis as any).__hubPrivateResultsSave.prepareHeldReadCancellation()),
    readReached: () => app.evaluate(() => (globalThis as any).__hubPrivateResultsSave.readReached()),
    cancelReached: () => app.evaluate(() => (globalThis as any).__hubPrivateResultsSave.cancelReached()),
    releaseAndResumeSyntheticRead: () => app.evaluate(() => (globalThis as any).__hubPrivateResultsSave.releaseAndResumeSyntheticRead()),
    releaseIfStillHeld: () => app.evaluate(() => (globalThis as any).__hubPrivateResultsSave.releaseIfStillHeld()),
});
assert.equal(result.qualification, false);
await app.evaluate(({ app }) => { setImmediate(() => app.quit()); });
let timeout: NodeJS.Timeout | undefined;
try {
    const observed = await Promise.race([exit, new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(Error('Ordinary diagnostic quit not observed.')), 10000);
    })]);
    assert.deepEqual(observed, { code: 0, signal: null });
    console.log('HUB_NATIVE_RESULTS_CANCEL_DIAGNOSTIC_PASSED');
} finally {
    if (timeout) clearTimeout(timeout);
}
