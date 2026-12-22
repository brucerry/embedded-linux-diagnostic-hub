import { downloadJoinedNativeReport } from './fixtures/memory-product-joined-report-reader';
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
    HUB_PRIVATE_AGGREGATE_REPORT_JOIN:'1', HUB_PRIVATE_AGGREGATE_FORMAT_SMOKE:'1'};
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
        const fixture = (globalThis as any).__hubPrivateAggregateReport;
        return fixture !== undefined && process.env.HUB_PRIVATE_AGGREGATE_REPORT_JOIN === '1'
            && process.env.HUB_PRIVATE_AGGREGATE_FORMAT_SMOKE === '1'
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
    const id:string=await app.evaluate(()=>(globalThis as any).__hubPrivateAggregateReport.seedDiagnosticCapture());
    assert.match(id,/^[a-f0-9-]{36}$/);
    await refresh.click();
    const row=view.locator('tr[data-capture-id="'+id+'"]');
    await expect(row).toBeVisible();
    await row.locator('input[type=checkbox]').check();
    await view.getByLabel('Export scope',{exact:true}).selectOption('selected');
    const ids=new Set<number>();
    const payload='native joined formats payload';
    const encoded=Buffer.from(payload).toString('base64');
    for(const [extension,format] of [['json','json'],['csv','csv'],['md','markdown'],['txt','text']] as const){
        await view.getByLabel('Export format',{exact:true}).selectOption(format);
        const result=await downloadJoinedNativeReport(app,browserReady,output,extension,async()=>{
            await view.getByRole('button',{name:'Download QA results',exact:true}).click();
            await expect(view.getByRole('button',{name:'Download QA results',exact:true})).toBeEnabled();
        });
        assert.equal(result.receipt.format,format);
        assert.equal(result.receipt.measuredCoverage,false);
        assert.ok(!ids.has(result.receipt.requestId));ids.add(result.receipt.requestId);
        const content=result.bytes.toString('utf8');
        if(format==='json'){
            assert.deepEqual(JSON.parse(content).captures.map((entry:{capture:{id:string}})=>entry.capture.id),[id]);
            assert.ok(content.includes(encoded));
        }else if(format==='csv'){
            assert.ok(content.includes(id)&&content.includes('base64:'+encoded));
        }else assert.ok(content.includes(payload));
        await expect(row.locator('input[type=checkbox]')).toBeChecked();
    }
    assert.equal(ids.size,4);
    const snapshot=await app.evaluate(()=>(globalThis as any).__hubPrivateAggregateReport.captureSnapshot());
    assert.ok(snapshot&&snapshot.services.storeOpen&&Object.values(snapshot.owners).every(n=>n===0));
    await app.evaluate(({ app }) => { setImmediate(() => app.quit()); });
    let timeout: NodeJS.Timeout | undefined;
    try {
        const observed = await Promise.race([exit, new Promise<never>((_, reject) => {
            timeout = setTimeout(() => reject(Error('Ordinary diagnostic quit not observed.')), 10000);
        })]);
        assert.deepEqual(observed, { code: 0, signal: null });
        console.log('HUB_NATIVE_JOINED_FORMATS_DIAGNOSTIC_PASSED');
    } finally {
        if (timeout) clearTimeout(timeout);
    }
} finally {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
}
