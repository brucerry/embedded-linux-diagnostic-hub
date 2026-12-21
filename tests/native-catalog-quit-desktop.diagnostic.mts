/** Hosted-only diagnostic with a synthetic catalog fault in unpackaged Electron. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { _electron, expect } from '@playwright/test';
import { NativeCaptureStore } from '../electron/capture-store';
import { CaptureWriter } from '../shared/capture-writer';

assert.equal(process.platform, 'darwin');
assert.equal(process.arch, 'arm64');
assert.equal(process.argv.length, 4);
const runner = await fs.realpath(process.env.RUNNER_TEMP ?? '');
const root = await fs.realpath(process.env.HUB_PRIVATE_CATALOG_QUIT_SMOKE ?? '');
assert.equal(path.dirname(root), runner);
assert.match(path.basename(root), /^\.hub-catalog-quit-[a-zA-Z0-9]+$/);
const profile = path.join(root, 'profile');
for (const dir of [root,profile]) {
    const stat = await fs.lstat(dir);
    assert.ok(stat.isDirectory() && !stat.isSymbolicLink());
    assert.equal(stat.mode & 0o777, 0o700);
    assert.equal(stat.uid, process.getuid?.());
    assert.equal(await fs.realpath(dir), dir);
}
const exe = await fs.realpath(process.argv[2]);
const main = await fs.realpath(process.argv[3]);
assert.equal(main, path.join(await fs.realpath(process.cwd()), 'dist-electron', 'main.cjs'));
const version = JSON.parse(await fs.readFile('package.json','utf8')).version;
assert.equal(version, '0.6.0');

const label = 'Private catalog package fixture';
const captureRoot = path.join(profile,'captures-v1');
const seed = await NativeCaptureStore.open(profile,{profileOwned:true});
let id: string;
try {
    const stamp = '2026-12-22T00:00:00.000Z';
    const writer = await CaptureWriter.begin(seed,{
        transport:'serial', receiveTimeSource:'local-client', runId:'fixture',stepId:'one',
        name:label, command:'synthetic fixture', startedAt:stamp,
    });
    await writer.append(Buffer.from('private synthetic package reopen bytes'),stamp,'serial');
    id=(await writer.finish('prompt-observed')).id;
} finally { await seed.close(); }

async function indexes() {
    return (await fs.readdir(captureRoot)).filter(name => /^\.catalog-[a-f0-9-]{36}\.sqlite$/.test(name)).sort();
}
async function evidence() {
    return Promise.all(['meta.json','raw.jsonl'].map(async name => {
        const file = path.join(captureRoot,id,name);
        const stat = await fs.lstat(file);
        assert.ok(stat.isFile() && !stat.isSymbolicLink() && stat.size <= 65536);
        return createHash('sha256').update(await fs.readFile(file)).digest('hex');
    }));
}
const baseline = await evidence();
assert.deepEqual(await indexes(), []);
const allowed = new Set(['HOME','PATH','TMPDIR','RUNNER_TEMP','USER','LOGNAME','LANG','LC_ALL']);
const pairs = Object.entries(process.env).filter(
    (entry): entry is [string,string] => allowed.has(entry[0]) && typeof entry[1] === 'string',
);
const env = Object.fromEntries(pairs);

async function verifyBlockedQuit() {
    const app = await _electron.launch({
        executablePath: exe, args: [process.cwd(),'--user-data-dir='+profile,'--disable-background-networking'],
        env, chromiumSandbox:true, timeout:30000,
    });
    const child = app.process();
    const exited = new Promise<{code:number|null;signal:string|null}>(resolve =>
        child.once('exit',(code,signal)=>resolve({code,signal})));
    try {
        const page = await app.firstWindow({timeout:20000});
        await page.waitForURL('app://bundle/index.html',{timeout:15000});
        const identity = await app.evaluate(({ app, BrowserWindow }) => {
            const windows=BrowserWindow.getAllWindows();
            const contents=windows[0]?.webContents as
                | { getLastWebPreferences?(): {sandbox?:boolean; contextIsolation?:boolean; nodeIntegration?:boolean} }
                | undefined;
            const prefs=contents?.getLastWebPreferences?.();
            return {packaged:app.isPackaged, exe:process.execPath,
                profile:app.getPath('userData'), arch:process.arch, totalWindows:windows.length,
                safe: !!prefs?.sandbox && !!prefs.contextIsolation && !prefs.nodeIntegration &&
                    !app.commandLine.hasSwitch('no-sandbox')};
        });
        assert.deepEqual(identity,{packaged:false,exe,profile,arch:'arm64',totalWindows:1,safe:true});
        await page.getByRole('button',{name:'Automation',exact:true}).click();
        const flow = page.getByRole('region',{name:'Automation',exact:true});
        await flow.getByRole('navigation',{name:'Automation setup steps'})
            .getByRole('button',{name:/Connection/}).click();
        await flow.getByLabel('Automation transport',{exact:true}).selectOption('serial');
        const view = flow.locator('[aria-label="Stored Serial captures"]');
        await view.getByRole('button',{name:'Refresh stored results',exact:true}).click();
        await expect(view.locator('tr[data-capture-id="'+id+'"]')).toContainText(label);
        const active = await indexes();
        assert.equal(active.length,1,'Live Electron app must open its own real SQLite index.');
        type Diagnostic = {
            arm(): Promise<void>;
            snapshot(): { phase: string; noticeCount: number; notice?: {title: string; content: string}; closeCalls: number; catalogRows: number };
            verifyOwnerRetained(): Promise<void>;
            finish(): void;
        };
        const arm = () => app.evaluate(async () => {
            await (globalThis as unknown as {__hubPrivateCatalogQuit: Diagnostic}).__hubPrivateCatalogQuit.arm();
        });
        const snapshot = () => app.evaluate(() =>
            (globalThis as unknown as {__hubPrivateCatalogQuit: Diagnostic}).__hubPrivateCatalogQuit.snapshot());
        const expected = {
            phase:'blocked', noticeCount:1, closeCalls:1, catalogRows:1, notice:{
                title:'Diagnostic Hub could not finish quitting',
                content:'Cleanup did not complete successfully. The application remains running ' +
                    'to preserve resources whose closure was not confirmed.',
            },
        };
        await arm();
        const requestQuit = () => app.evaluate(({app}) => { setImmediate(() => app.quit()); });
        await requestQuit();
        await expect.poll(snapshot,{timeout:10000}).toEqual(expected);
        // Schedule a second Quit and wait behind it in the same main-process event loop.
        await app.evaluate(async ({app}) => {
            await new Promise<void>(resolve => setImmediate(() => {
                app.quit();
                setImmediate(resolve);
            }));
        });
        assert.deepEqual(await snapshot(), expected);
        assert.equal(child.exitCode, null);
        assert.deepEqual(await indexes(), active);
        assert.deepEqual(await evidence(), baseline);
        await app.evaluate(() =>
            (globalThis as unknown as {__hubPrivateCatalogQuit: Diagnostic}).__hubPrivateCatalogQuit.verifyOwnerRetained());
        assert.deepEqual(await snapshot(), expected);
        console.log('HUB_NATIVE_CATALOG_QUIT_DIALOG_REQUEST_WITNESSED');
        await app.evaluate(() =>
            (globalThis as unknown as {__hubPrivateCatalogQuit: Diagnostic}).__hubPrivateCatalogQuit.finish());
        let timer: NodeJS.Timeout|undefined;
        try {
            const result = await Promise.race([exited, new Promise<never>((_,reject) => {
                timer = setTimeout(() => reject(Error('Fixture child did not exit.')), 10000);
            })]);
            assert.deepEqual(result,{code:73,signal:null},'Controlled diagnostic teardown, not ordinary quit.');
        } finally { if (timer) clearTimeout(timer); }
        assert.deepEqual(await evidence(), baseline);
    } finally {
        if (child.exitCode === null && child.signalCode === null)
            child.kill('SIGTERM'); // Exact diagnostic child only.
    }
}
await verifyBlockedQuit();
console.log('HUB_NATIVE_CATALOG_QUIT_DIALOG_REQUEST_DIAGNOSTIC_PASSED');
