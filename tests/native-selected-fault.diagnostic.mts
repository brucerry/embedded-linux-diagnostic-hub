import { createSelectedReadFailureDriver } from './fixtures/native-selected-read-failure-driver';
/** Hosted Apple Silicon diagnostic; never select an interactive user's machine. */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { _electron, expect } from '@playwright/test';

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
const output = path.join(root,'downloads');
await fs.mkdir(output,{mode:0o700});
const env = {...Object.fromEntries(entries), HUB_PRODUCT_NATIVE_DOWNLOADS:output,
    HUB_PRIVATE_SELECTED_EXPORT_WARMUP:'1', HUB_PRIVATE_SELECTED_PAIR:'1',
    HUB_PRIVATE_SELECTED_CROSSPAGE:'1'};
const app = await _electron.launch({
    executablePath: electronPath, args: [process.cwd(), '--user-data-dir='+profile, '--disable-background-networking'],
    env, chromiumSandbox: true, timeout: 30000,
});
const child = app.process();
const exit = new Promise<{ code: number | null; signal: string | null }>(resolve =>
    child.once('exit', (code, signal) => resolve({code, signal})));
try {
    const browserReady = await app.firstWindow({ timeout: 20000 });
    await browserReady.waitForURL('app://bundle/index.html', { timeout: 15000 });
    await expect.poll(() => app.evaluate(({ app }) => {
        const fixture = (globalThis as any).__hubPrivateSelectedWarmup;
        return fixture !== undefined && process.env.HUB_PRIVATE_SELECTED_PAIR === '1'
            && process.env.HUB_PRIVATE_SELECTED_CROSSPAGE === '1'
            && !app.commandLine.hasSwitch('no-sandbox')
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
    const anchor:string=await app.evaluate(()=>(globalThis as any).__hubPrivateSelectedWarmup.preparePositive());
    assert.match(anchor,/^[a-f0-9-]{36}$/);
    await refresh.click();
    const rows=view.locator('tr[data-capture-id]');
    const visible=()=>rows.evaluateAll(xs=>xs.map(row=>row.getAttribute('data-capture-id') ?? ''));
    const next=view.getByRole('button',{name:'Next page',exact:true});
    const catalog: {first: string[];second: string[]} = await app.evaluate(()=>
        (globalThis as any).__hubPrivateSelectedWarmup.pagination());
    await expect.poll(visible,{message:'Renderer must show the native first-page IDs'}).toEqual(catalog.first);
    await expect(next,'Renderer needs Next page for a verified native cursor').toBeEnabled();
    const first=await visible();
    assert.ok(first.length);
    const id=first[0];
    assert.match(id,/^[a-f0-9-]{36}$/);
    const select=(which:string)=>view.locator('tr[data-capture-id="'+which+'"] input[type=checkbox]');
    await select(id).check();
    await next.click();
    await expect.poll(async()=>{
        const ids=await visible();
        return ids.length > 0 && ids.every(id=>!first.includes(id));
    }).toBe(true);
    const second=await visible();
    assert.deepEqual(second,catalog.second);
    const other=second[0];
    assert.match(other,/^[a-f0-9-]{36}$/);
    const target=select(other);
    await target.check();
    const ids=[id,other];
    await view.getByLabel('Export scope',{exact:true}).selectOption('selected');
    await view.getByLabel('Export format',{exact:true}).selectOption('json');
    await view.getByRole('button',{name:'Download QA results',exact:true}).click();
    await expect.poll(async()=>await fs.stat(path.join(output,'positive.json')).then(()=>true,()=>false))
        .toBe(true);
    await expect(view.getByRole('button',{name:'Download QA results',exact:true})).toBeEnabled();
    const joined = await app.evaluate((_e, selected)=>
        (globalThis as any).__hubPrivateSelectedWarmup.finishPositive(selected),ids);
    assert.ok(Number.isSafeInteger(joined.requestId) && joined.requestId > 0);
    assert.deepEqual(joined,{requestId:joined.requestId,diagnostic:true,measuredCoverage:false});
    const verdict=await createSelectedReadFailureDriver('cancelled')({
        page:browserReady,view,application:app,selectedCaptureIds:ids,
    });
    assert.deepEqual(verdict,{scope:'native selected cancel diagnostic',
        selectedCount:2,measuredCoverage:false,qualified:false});
    await expect(target).toBeChecked();
    const failed=await createSelectedReadFailureDriver('read-failure')({
        page:browserReady,view,application:app,selectedCaptureIds:ids,
    });
    assert.deepEqual(failed,{scope:'native selected read-failure diagnostic',
        selectedCount:2,measuredCoverage:false,qualified:false});
    assert.deepEqual(await app.evaluate(()=>(globalThis as any).__hubPrivateSelectedWarmup.completedPair()),
        {diagnosticCases:2,measuredCoverage:false,qualified:false});
    await app.evaluate(({ app }) => { setImmediate(() => app.quit()); });
    let timeout: NodeJS.Timeout | undefined;
    try {
        const observed = await Promise.race([exit, new Promise<never>((_, reject) => {
            timeout = setTimeout(() => reject(Error('Ordinary diagnostic quit not observed.')), 10000);
        })]);
        assert.deepEqual(observed, { code: 0, signal: null });
        console.log('HUB_NATIVE_JOINED_SAVE_DIAGNOSTIC_PASSED');
    } finally {
        if (timeout) clearTimeout(timeout);
    }
} finally {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
}
