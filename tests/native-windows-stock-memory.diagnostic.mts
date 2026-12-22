/** Exact staged Windows EXE/ASAR startup, two process instances, unforced diagnostic only. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, readFileSync, realpathSync } from 'node:fs';
import { mkdtemp, realpath, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stockWindowsRow, stockWindowsExit } from './fixtures/windows-stock-memory.mjs';

const script = fileURLToPath(new URL('./fixtures/windows-stock-memory.ps1', import.meta.url));
const powershell = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
const hex = /^[a-f0-9]{64}$/;
const hash = async (file: string) => {
    const h = createHash('sha256');
    for await (const bytes of createReadStream(file)) h.update(bytes);
    return h.digest('hex');
};
function probe(operation: 'sample' | 'retired', target: number, created = '0') {
    assert.ok(Number.isSafeInteger(target) && target > 1);
    assert.match(created, /^(0|[1-9][0-9]{0,18})$/);
    return JSON.parse(
        execFileSync(
            powershell,
            [
                '-NoProfile',
                '-NonInteractive',
                '-File',
                script,
                '-Target',
                String(target),
                '-Operation',
                operation,
                '-Created',
                created,
            ],
            {
                encoding: 'utf8',
                timeout: 15000,
                maxBuffer: 128 * 1024,
                windowsHide: true,
                stdio: ['ignore', 'pipe', 'pipe'],
            },
        ),
    );
}
type Closed = { code: number | null; signal: NodeJS.Signals | null };
async function ordinary(close: Promise<Closed>) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        return await Promise.race([
            close,
            new Promise<never>((_resolve, reject) => {
                timer = setTimeout(
                    () => reject(Error('Ordinary stock process exit not observed.')),
                    15000,
                );
            }),
        ]);
    } finally {
        clearTimeout(timer);
    }
}
let probePhase = 'preflight';
function nativeNodeCapability() {
    probePhase = 'sample-self';
    const canary = probe('sample', process.pid);
    assert.equal(canary.pid, process.pid);
    assert.match(canary.created, /^[1-9][0-9]{0,18}$/);
    assert.ok(canary.workingSetBytes > 0 && canary.privateCommitBytes > 0);
    probePhase = 'created-retained';
    assert.equal(probe('retired', process.pid, canary.created).state, 'still-running');
    probePhase = 'reused-identity-refused';
    assert.equal(
        probe('retired', process.pid, String(BigInt(canary.created) + 1n)).state,
        'different-instance',
    );
}
function systemFailure(error: unknown) {
    if (!error || typeof error !== 'object') return 'other';
    const e = error as { code?: unknown; status?: unknown };
    if (e.code === 'ETIMEDOUT') return 'timeout';
    if (e.code === 'ENOENT') return 'not-found';
    if (e.code === 'EACCES' || e.code === 'EPERM') return 'access';
    if (e.code === 'ERR_ASSERTION') return 'assertion';
    if (typeof e.status === 'number') return 'child-exit';
    return 'other';
}
async function main() {
    assert.equal(process.platform, 'win32');
    assert.equal(process.arch, 'x64');
    assert.equal(process.env.GITHUB_REPOSITORY, 'brucerry/embedded-linux-diagnostic-hub');
    assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
    assert.equal(process.env.GITHUB_RUN_ATTEMPT, '1');
    const args = process.argv.slice(2);
    if (args.length) {
        assert.deepEqual(args, ['--native-node-capability']);
        assert.equal(
            process.env.GITHUB_REF,
            'refs/heads/ci/v060-windows-stock-node-nested-trace-20261223',
        );
        assert.equal(readFileSync(0, 'utf8'), 'RUN_HUB_STOCK_MEMORY\r\n');
        const ownImage = process.env.HUB_TEST_NODE_IMAGE;
        assert.ok(ownImage && process.env.HUB_TEST_NODE_SHA && hex.test(process.env.HUB_TEST_NODE_SHA));
        assert.equal(realpathSync.native(process.execPath).toLowerCase(), realpathSync.native(ownImage).toLowerCase());
        assert.equal(await hash(process.execPath), process.env.HUB_TEST_NODE_SHA);
        nativeNodeCapability();
        console.log('HUB_WINDOWS_STOCK_MEMORY=node-three-native-probes');
        return;
    }

    const executable = process.env.HUB_TEST_EXECUTABLE,
        output = process.env.HUB_STAGED_IDENTITY;
    const exeSHA = process.env.HUB_TEST_EXECUTABLE_SHA256,
        asarSHA = process.env.HUB_TEST_ASAR_SHA256;
    assert.ok(executable && path.isAbsolute(executable) && output && path.isAbsolute(output));
    assert.ok(exeSHA && hex.test(exeSHA) && asarSHA && hex.test(asarSHA));
    assert.equal(await realpath(executable), executable);
    const asar = path.join(path.dirname(executable), 'resources', 'app.asar');
    assert.equal(await realpath(asar), asar);
    assert.equal(await hash(executable), exeSHA);
    assert.equal(await hash(asar), asarSHA);
    nativeNodeCapability();
    const { _electron: electron, expect } = await import('@playwright/test');
    const profile = await realpath(
        await mkdtemp(path.join(os.tmpdir(), 'hub-stock-windows-memory-')),
    );
    const env = Object.fromEntries(
        Object.entries(process.env).filter(
            (entry): entry is [string, string] =>
                entry[0].toUpperCase() !== 'ELECTRON_RUN_AS_NODE' && entry[1] !== undefined,
        ),
    );
    const app = await electron.launch({
        executablePath: executable,
        args: ['--user-data-dir=' + profile],
        chromiumSandbox: true,
        env,
        timeout: 30000,
    });
    const child = app.process();
    const close = new Promise<Closed>((resolve) =>
        child.once('close', (code, signal) => resolve({ code, signal })),
    );
    let failure: unknown, rows: ReturnType<typeof stockWindowsRow>[] | undefined;
    try {
        const page = await app.firstWindow();
        await page.waitForURL('app://bundle/index.html');
        await expect(page.getByRole('heading', { name: 'Device overview' })).toBeVisible();
        const p = await app.evaluate(({ app, BrowserWindow }) => {
            const c = BrowserWindow.getAllWindows()[0].webContents;
            const r = c.getOSProcessId(),
                managed = process.memoryUsage();
            return {
                pid: process.pid,
                renderer: r,
                exe: process.execPath,
                asar: app.getAppPath(),
                packaged: app.isPackaged,
                sandbox: app.getAppMetrics().find((m) => m.pid === r)?.sandboxed,
                managed: {
                    probe: 'electron-main-process-memoryUsage',
                    usedSize: managed.heapUsed,
                    totalSize: managed.heapTotal,
                    externalBytes: managed.external,
                    arrayBuffersBytes: managed.arrayBuffers,
                },
            };
        });
        assert.equal(p.pid, child.pid);
        assert.notEqual(p.renderer, p.pid);
        assert.equal(p.packaged, true);
        assert.equal(p.sandbox, true);
        assert.equal(await realpath(p.exe), executable);
        assert.equal(await realpath(p.asar), asar);
        const main = probe('sample', p.pid),
            renderer = probe('sample', p.renderer);
        const cdp = await page.context().newCDPSession(page);
        try {
            const managed = await cdp.send('Runtime.getHeapUsage');
            const again = await app.evaluate(({ BrowserWindow }) =>
                BrowserWindow.getAllWindows()[0].webContents.getOSProcessId(),
            );
            assert.equal(again, p.renderer);
            rows = [
                stockWindowsRow(probe('sample', p.pid, main.created), p.managed, {
                    pid: p.pid,
                    role: 'main',
                    executable,
                    created: main.created,
                }),
                stockWindowsRow(
                    probe('sample', p.renderer, renderer.created),
                    { ...managed, probe: 'renderer-CDP-Runtime.getHeapUsage' },
                    {
                        pid: p.renderer,
                        role: 'window-renderer',
                        executable,
                        created: renderer.created,
                    },
                ),
            ];
        } finally {
            await cdp.detach();
        }
    } catch (error) {
        failure = error;
    }
    // Ask Electron to quit through its normal code path; never signal or force-stop the app.
    try {
        await app.evaluate(({ app }) => {
            setTimeout(() => app.quit(), 100);
        });
    } catch (error) {
        failure ??= error;
    }
    const exit = await ordinary(close);
    assert.ifError(failure);
    assert.ok(rows);
    const termination = stockWindowsExit(
        exit,
        rows.map((r) => probe('retired', r.pid, r.created)),
    );
    assert.equal(await hash(executable), exeSHA);
    assert.equal(await hash(asar), asarSHA);
    await writeFile(
        output,
        JSON.stringify({
            kind: 'windows-stock-two-process-memory-diagnostic',
            gcMode: 'unforced',
            sourceCommit: process.env.GITHUB_SHA,
            exeSHA,
            asarSHA,
            rows,
            termination,
            releaseAcceptance: false,
        }) + '\n',
        { flag: 'wx' },
    );
    console.log('HUB_WINDOWS_STOCK_MEMORY=measured-two-instances-unqualified');
}
await main().catch((error) => {
    process.exitCode = 1;
    if (process.argv[2] === '--native-node-capability') {
        console.error(
            'HUB_WINDOWS_STOCK_NODE_PHASE=' + probePhase + ' STATUS=' + systemFailure(error),
        );
        return;
    }
    console.error('HUB_WINDOWS_STOCK_MEMORY=unavailable-or-unproved-no-qualification');
});
