/** Hosted-only smoke for an unmodified packaged Apple Silicon Hub binary. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { _electron, expect } from '@playwright/test';
import { NativeCaptureStore } from '../electron/capture-store';
import { CaptureWriter } from '../shared/capture-writer';

assert.equal(process.platform, 'darwin');
assert.equal(process.arch, 'arm64');
assert.equal(process.argv.length, 3);
const runner = await fs.realpath(process.env.RUNNER_TEMP ?? '');
const root = await fs.realpath(process.env.HUB_PRIVATE_CATALOG_PACKAGE_SMOKE ?? '');
assert.equal(path.dirname(root), runner);
assert.match(path.basename(root), /^\.hub-catalog-package-[a-zA-Z0-9]+$/);
const profile = path.join(root, 'profile');
for (const dir of [root, profile]) {
    const stat = await fs.lstat(dir);
    assert.ok(stat.isDirectory() && !stat.isSymbolicLink());
    assert.equal(stat.mode & 0o777, 0o700);
    assert.equal(stat.uid, process.getuid?.());
    assert.equal(await fs.realpath(dir), dir);
}
const bundle = await fs.realpath(process.argv[2]);
assert.equal(path.extname(bundle), '.app');
const exe = path.join(bundle, 'Contents', 'MacOS', 'Diagnostic Hub');
const executable = await fs.lstat(exe);
assert.ok(executable.isFile() && !executable.isSymbolicLink());
assert.equal(await fs.realpath(exe), exe);
const version = JSON.parse(await fs.readFile('package.json', 'utf8')).version;
assert.equal(version, '0.6.0');

const label = 'Private catalog package fixture';
const captureRoot = path.join(profile, 'captures-v1');
const seed = await NativeCaptureStore.open(profile, { profileOwned: true });
let id: string;
try {
    const stamp = '2026-12-22T00:00:00.000Z';
    const writer = await CaptureWriter.begin(seed, {
        transport: 'serial',
        receiveTimeSource: 'local-client',
        runId: 'fixture',
        stepId: 'one',
        name: label,
        command: 'synthetic fixture',
        startedAt: stamp,
    });
    await writer.append(Buffer.from('private synthetic package reopen bytes'), stamp, 'serial');
    id = (await writer.finish('prompt-observed')).id;
} finally {
    await seed.close();
}

async function indexes() {
    return (await fs.readdir(captureRoot))
        .filter((name) => /^\.catalog-[a-f0-9-]{36}\.sqlite$/.test(name))
        .sort();
}
async function evidence() {
    return Promise.all(
        ['meta.json', 'raw.jsonl'].map(async (name) => {
            const file = path.join(captureRoot, id, name);
            const stat = await fs.lstat(file);
            assert.ok(stat.isFile() && !stat.isSymbolicLink() && stat.size <= 65536);
            return createHash('sha256')
                .update(await fs.readFile(file))
                .digest('hex');
        }),
    );
}
const baseline = await evidence();
assert.deepEqual(await indexes(), []);
const allowed = new Set([
    'HOME',
    'PATH',
    'TMPDIR',
    'RUNNER_TEMP',
    'USER',
    'LOGNAME',
    'LANG',
    'LC_ALL',
]);
const pairs = Object.entries(process.env).filter(
    (entry): entry is [string, string] => allowed.has(entry[0]) && typeof entry[1] === 'string',
);
const env = Object.fromEntries(pairs);

async function launchAndClose() {
    const app = await _electron.launch({
        executablePath: exe,
        args: ['--user-data-dir=' + profile, '--disable-background-networking'],
        env,
        chromiumSandbox: true,
        timeout: 30000,
    });
    const exited = new Promise<{ code: number | null; signal: string | null }>((resolve) =>
        app.process().once('exit', (code, signal) => resolve({ code, signal })),
    );
    const page = await app.firstWindow({ timeout: 20000 });
    await page.waitForURL('app://bundle/index.html', { timeout: 15000 });
    const identity = await app.evaluate(({ app, BrowserWindow }) => {
        const windows = BrowserWindow.getAllWindows();
        const contents = windows[0]?.webContents as
            | {
                  getLastWebPreferences?(): {
                      sandbox?: boolean;
                      contextIsolation?: boolean;
                      nodeIntegration?: boolean;
                  };
              }
            | undefined;
        const prefs = contents?.getLastWebPreferences?.();
        return {
            packaged: app.isPackaged,
            version: app.getVersion(),
            exe: process.execPath,
            profile: app.getPath('userData'),
            arch: process.arch,
            totalWindows: windows.length,
            safe:
                !!prefs?.sandbox &&
                !!prefs.contextIsolation &&
                !prefs.nodeIntegration &&
                !app.commandLine.hasSwitch('no-sandbox'),
        };
    });
    assert.deepEqual(identity, {
        packaged: true,
        version,
        exe,
        profile,
        arch: 'arm64',
        totalWindows: 1,
        safe: true,
    });
    await page.getByRole('button', { name: 'Automation', exact: true }).click();
    const flow = page.getByRole('region', { name: 'Automation', exact: true });
    await flow
        .getByRole('navigation', { name: 'Automation setup steps' })
        .getByRole('button', { name: /Connection/ })
        .click();
    await flow.getByLabel('Automation transport', { exact: true }).selectOption('serial');
    const view = flow.locator('[aria-label="Stored Serial captures"]');
    await view.getByRole('button', { name: 'Refresh stored results', exact: true }).click();
    await expect(view.locator('tr[data-capture-id="' + id + '"]')).toContainText(label);
    const active = await indexes();
    assert.equal(active.length, 1, 'Live packaged app must open its own real SQLite index.');
    await app.evaluate(({ app }) => {
        setImmediate(() => app.quit());
    });
    let timer: NodeJS.Timeout | undefined;
    try {
        const result = await Promise.race([
            exited,
            new Promise<never>((_, reject) => {
                timer = setTimeout(
                    () => reject(Error('Packaged Hub did not quit normally.')),
                    12000,
                );
            }),
        ]);
        assert.deepEqual(result, { code: 0, signal: null });
    } finally {
        if (timer) clearTimeout(timer);
    }
    assert.deepEqual(await indexes(), [], 'The acknowledged catalog is retired after quit.');
    assert.deepEqual(await evidence(), baseline);
    return active[0];
}
const first = await launchAndClose(),
    second = await launchAndClose();
assert.notEqual(first, second);
console.log('HUB_STOCK_PACKAGE_CATALOG_REOPEN_DIAGNOSTIC_PASSED');
