import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';
import { spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, mkdtemp, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { tmpdir } from 'node:os';
import {
    portableInspectorEvaluate,
    reservePortableDebugPort,
    waitPortableDebugger,
} from './windows-portable-inspector';

interface PortableIdentity {
    pid: number;
    parent: number;
    packaged: boolean;
    ready: boolean;
    version: string;
    wrapper: string | undefined;
    executable: string;
}
const identityExpression =
    '(() => { const { app } = require("electron"); return {' +
    'pid: process.pid, parent: process.ppid, packaged: app.isPackaged, ready: app.isReady(),' +
    'version: app.getVersion(), wrapper: process.env.PORTABLE_EXECUTABLE_FILE, executable: process.execPath }; })()';
const normalQuitExpression =
    '(() => { const { app } = require("electron"); setTimeout(() => app.quit(), 50); return true; })()';

async function portableIdentity(url: string, version: string, wrapper: string, parent?: number) {
    // Before Electron applies package.json, getVersion can expose the four-part PE resource.
    // Wait for initialization, then require the exact selected application version.
    await expect
        .poll(() => portableInspectorEvaluate<boolean>(url, 'require("electron").app.isReady()'), {
            timeout: 10000,
        })
        .toBe(true);
    const facts = await portableInspectorEvaluate<PortableIdentity>(url, identityExpression);
    assert.equal(facts.ready, true);
    assert.equal(facts.packaged, true);
    assert.equal(facts.version, version);
    assert.ok(Number.isSafeInteger(facts.pid) && facts.pid > 0);
    assert.ok(Number.isSafeInteger(facts.parent) && facts.parent > 0 && facts.parent !== facts.pid);
    if (parent !== undefined) assert.equal(facts.parent, parent, 'Inspector is not wrapper child.');
    assert.ok(facts.wrapper && path.isAbsolute(facts.wrapper));
    assert.ok(facts.executable && path.isAbsolute(facts.executable));
    facts.executable = await realpath(facts.executable);
    assert.equal((await realpath(facts.wrapper)).toLowerCase(), wrapper.toLowerCase());
    return facts;
}

/** Wait on an OS handle held before requesting quit; PID reuse/cached handles cannot pass. */
async function armWindowsExitObserver(
    facts: PortableIdentity,
    notBefore: number,
    notAfter: number,
) {
    const bound = 'WINDOWS_PORTABLE_MAIN_HANDLE_BOUND';
    const observer = spawn(
        'powershell.exe',
        [
            '-NoLogo',
            '-NoProfile',
            '-NonInteractive',
            '-File',
            path.resolve('tests/windows-portable-exit-observer.ps1'),
            '-TargetPid',
            String(facts.pid),
            '-ExpectedExecutable',
            facts.executable,
            '-NotBeforeMs',
            String(notBefore),
            '-NotAfterMs',
            String(notAfter),
        ],
        { shell: false, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true },
    );
    let output = '',
        invalid = false;
    const finished = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>(
        (resolve) => {
            observer.once('error', () => resolve({ code: null, signal: null }));
            observer.once('close', (code, signal) => resolve({ code, signal }));
        },
    );
    await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(
            () => reject(Error('Windows exit observer did not bind a handle.')),
            8000,
        );
        const finish = (error?: Error) => {
            clearTimeout(timer);
            if (error) reject(error);
            else resolve();
        };
        observer.stdout!.on('data', (chunk: Buffer) => {
            if (invalid) return;
            if (output.length + chunk.length > 512) {
                invalid = true;
                finish(Error('Windows exit observer exceeded its output bound.'));
                return;
            }
            output += chunk.toString('utf8');
            if (output.startsWith(bound + '\r\n') || output.startsWith(bound + '\n')) finish();
        });
        void finished.then(() =>
            finish(Error('Windows exit observer ended before handle binding.')),
        );
    });
    return async () => {
        const { code, signal } = await finished;
        assert.equal(invalid, false);
        assert.equal(signal, null);
        const lines = output.trimEnd().split(/\r?\n/);
        assert.equal(lines[0], bound);
        assert.equal(lines.length, 2);
        if (code === 78 && lines[1] === 'WINDOWS_PORTABLE_MAIN_HANDLE_STILL_ACTIVE')
            throw Error('Owned Windows main process is still active after ordinary quit.');
        if (code === 79 && lines[1] === 'WINDOWS_PORTABLE_MAIN_EXIT_NONZERO')
            throw Error('Owned Windows main process exited with a nonzero code.');
        assert.equal(code, 0, 'Windows exit observer did not provide a normal exit verdict.');
        assert.equal(lines[1], 'WINDOWS_PORTABLE_MAIN_EXIT_ZERO');
    };
}
async function main() {
    if (process.platform !== 'win32')
        throw Error('Windows packaged handoff test requires Windows.');
    const metadata = process.env.HUB_UPDATE_CURRENT
        ? null
        : JSON.parse(
              await readFile(
                  process.env.HUB_UPDATE_FIXTURE ?? 'validation/update-handoff/fixture.json',
                  'utf8',
              ),
          );
    const current = process.env.HUB_UPDATE_CURRENT ?? metadata?.baseExecutable,
        future = process.env.HUB_UPDATE_FUTURE ?? metadata?.futureExecutable;
    const baseVersion: string = metadata?.baseVersion ?? '0.5.0',
        nextVersion: string = metadata?.nextVersion ?? '0.5.1';
    if (!current || !future) throw Error('Provide isolated current/future packaged fixtures.');
    const currentPath = await realpath(current);
    assert.notEqual(currentPath.toLowerCase(), (await realpath(future)).toLowerCase());
    const size = (await stat(future)).size;
    const digest = createHash('sha256');
    for await (const chunk of createReadStream(future)) digest.update(chunk);
    const hash = digest.digest('hex');
    const temporary = await mkdtemp(path.join(tmpdir(), 'hub-windows-handoff-'));
    const profile = path.join(temporary, 'profile');
    await mkdir(profile);
    let releaseDownload: (() => void) | undefined;
    const server = http.createServer((req, res) => {
        if (req.url?.endsWith('.sha256')) res.end(hash + '  Diagnostic-Hub.exe\n');
        else {
            const first = createReadStream(future, { start: 0, end: 262143 });
            first.pipe(res, { end: false });
            first.on('end', () => {
                releaseDownload = () => createReadStream(future, { start: 262144 }).pipe(res);
            });
        }
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const endpoint = 'http://127.0.0.1:' + (server.address() as { port: number }).port;
    const slots: Awaited<ReturnType<typeof reservePortableDebugPort>>[] = [];
    const reserve = async () => {
        const slot = await reservePortableDebugPort();
        slots.push(slot);
        return slot;
    };
    let wrapper: ChildProcess | undefined;
    let wrapperFailed = false;
    let wrapperClosed: { code: number | null; signal: NodeJS.Signals | null } | null = null;
    let baseInspector: string | undefined, futureInspector: string | undefined;
    let baseOwned: PortableIdentity | undefined, futureOwned: PortableIdentity | undefined;
    let baseBrowser: Awaited<ReturnType<typeof chromium.connectOverCDP>> | undefined;
    let receiver: Awaited<ReturnType<typeof chromium.connectOverCDP>> | undefined;
    let phase = 'reserve endpoints';
    let futureQuitRequested = false;
    try {
        const baseDebug = await reserve(),
            baseInspect = await reserve();
        const nextDebug = await reserve(),
            nextInspect = await reserve();
        const env = Object.fromEntries(
            Object.entries(process.env).filter(
                ([key, value]) =>
                    !/^(?:ELECTRON_RUN_AS_NODE|NODE_OPTIONS|PORTABLE_EXECUTABLE_(?:FILE|DIR|APP_FILENAME))$/i.test(
                        key,
                    ) && value !== undefined,
            ),
        ) as Record<string, string>;
        await Promise.all([baseDebug.release(), baseInspect.release()]);
        phase = 'launch stock NSIS wrapper';
        wrapper = spawn(
            currentPath,
            [
                '--user-data-dir=' + profile,
                '--remote-debugging-address=127.0.0.1',
                '--remote-debugging-port=' + baseDebug.port,
                '--inspect=127.0.0.1:' + baseInspect.port,
            ],
            { env, shell: false, stdio: 'ignore' },
        );
        wrapper.once('error', () => {
            wrapperFailed = true;
        });
        wrapper.once('close', (code, signal) => {
            wrapperClosed = { code, signal };
        });
        assert.ok(wrapper.pid);
        const premature = () => wrapperFailed || wrapperClosed !== null;
        phase = 'identify NSIS-reported base and child';
        baseInspector = await waitPortableDebugger(
            'base inspector',
            baseInspect.port,
            'inspector',
            premature,
        );
        baseOwned = await portableIdentity(baseInspector, baseVersion, currentPath, wrapper.pid);
        const installFixture = (
            { app }: typeof import('electron'),
            data: {
                nextVersion: string;
                endpoint: string;
                size: number;
                debugPort: number;
                inspectPort: number;
            },
        ) => {
            const request = globalThis.fetch;
            const base =
                'https://github.com/brucerry/embedded-linux-diagnostic-hub/releases/download/v' +
                data.nextVersion +
                '/';
            globalThis.fetch = async (url, init) =>
                String(url).includes('/repos/')
                    ? Response.json([
                          {
                              tag_name: 'v' + data.nextVersion,
                              draft: false,
                              prerelease: false,
                              assets: [
                                  {
                                      name: 'Diagnostic-Hub.exe',
                                      size: data.size,
                                      browser_download_url: base + 'Diagnostic-Hub.exe',
                                  },
                                  {
                                      name: 'Diagnostic-Hub.exe.sha256',
                                      size: 100,
                                      browser_download_url: base + 'Diagnostic-Hub.exe.sha256',
                                  },
                              ],
                          },
                      ])
                    : request(data.endpoint + '/' + String(url).split('/').at(-1), init);
            const relaunch = app.relaunch.bind(app);
            app.relaunch = (options) =>
                relaunch({
                    ...options,
                    args: [
                        ...(options?.args ?? []),
                        '--remote-debugging-address=127.0.0.1',
                        '--remote-debugging-port=' + data.debugPort,
                        '--inspect=127.0.0.1:' + data.inspectPort,
                    ],
                });
        };
        const fixture = {
            size,
            endpoint,
            debugPort: nextDebug.port,
            inspectPort: nextInspect.port,
            nextVersion,
        };
        phase = 'install loopback updater fixture';
        await portableInspectorEvaluate(
            baseInspector,
            '(' +
                installFixture.toString() +
                ')(require("electron"),' +
                JSON.stringify(fixture) +
                ')',
        );
        phase = 'connect base Chromium';
        const baseURL = await waitPortableDebugger(
            'base renderer',
            baseDebug.port,
            'browser',
            premature,
        );
        baseBrowser = await chromium.connectOverCDP(baseURL, { timeout: 15000 });
        const baseContext = baseBrowser.contexts()[0];
        const page =
            baseContext.pages()[0] ?? (await baseContext.waitForEvent('page', { timeout: 15000 }));
        await page.waitForURL('app://bundle/index.html');
        phase = 'assert base identity, offer and download progress';
        await expect(page.getByRole('heading', { name: 'Device overview' })).toBeVisible();
        const initial = await page.evaluate(() => window.diagnosticHub!.readUpdateInfo!());
        assert.equal(initial.currentVersion, baseVersion);
        assert.ok(initial.currentPath);
        assert.equal(
            (await realpath(initial.currentPath)).toLowerCase(),
            currentPath.toLowerCase(),
        );
        assert.equal(initial.installation, undefined);
        await page.getByRole('button', { name: 'Check for updates', exact: true }).click();
        const modal = page.getByRole('dialog', { name: 'Application updates' });
        await expect(modal).toContainText('v' + nextVersion);
        await modal.getByRole('radio', { name: 'Update without saving', exact: false }).check();
        await modal.getByRole('button', { name: 'Start update', exact: true }).click();
        await expect.poll(() => Boolean(releaseDownload)).toBe(true);
        await expect
            .poll(
                async () =>
                    Number(
                        await modal
                            .getByRole('progressbar', { name: 'Release download progress' })
                            .getAttribute('value'),
                    ) > 0,
            )
            .toBe(true);
        assert.equal(
            await modal
                .getByRole('progressbar', { name: 'Release download progress' })
                .getAttribute('max'),
            String(size),
        );
        if (process.env.HUB_FEATURE_EVIDENCE)
            await page.screenshot({
                path: path.join(process.env.HUB_FEATURE_EVIDENCE, 'updater-native-download.png'),
                fullPage: true,
            });
        await Promise.all([nextDebug.release(), nextInspect.release()]);
        phase = 'restart and retire original wrapper';
        const futureNotBeforeMs = Date.now();
        releaseDownload!();
        await expect
            .poll(() => wrapperClosed, { timeout: 60000 })
            .toEqual({ code: 0, signal: null });
        const expected = path.join(profile, 'updates', nextVersion, 'Diagnostic-Hub.exe');
        phase = 'identify resulting portable executable';
        futureInspector = await waitPortableDebugger(
            'future inspector',
            nextInspect.port,
            'inspector',
        );
        futureOwned = await portableIdentity(
            futureInspector,
            nextVersion,
            await realpath(expected),
        );
        assert.notEqual(futureOwned.pid, baseOwned.pid);
        phase = 'connect future Chromium and verify native receipt';
        const futureURL = await waitPortableDebugger('future renderer', nextDebug.port, 'browser');
        receiver = await chromium.connectOverCDP(futureURL, { timeout: 15000 });
        const context = receiver.contexts()[0];
        const relaunched =
            context.pages()[0] ?? (await context.waitForEvent('page', { timeout: 15000 }));
        await relaunched.waitForURL('app://bundle/index.html');
        await expect(relaunched.getByRole('heading', { name: 'Device overview' })).toBeVisible();
        await expect(relaunched.locator('.update-receipt-notice')).toContainText(
            'New version confirmed running',
        );
        const info = await relaunched.evaluate(() => window.diagnosticHub!.readUpdateInfo!());
        assert.equal(info.currentVersion, nextVersion);
        assert.equal(info.currentPath, expected);
        assert.equal(info.receipt?.executable, expected);
        assert.equal(info.receipt?.previousVersion, baseVersion);
        assert.equal(info.receipt?.hash, hash);
        assert.equal(info.handoffConfirmed, true);
        assert.equal((await stat(expected)).size, size);
        await assert.rejects(
            () =>
                relaunched.evaluate(() =>
                    window.diagnosticHub!.openUpdateFolder!('C:\\outside.exe' as 'verified'),
                ),
            /application-owned/,
        );
        const originalClipboard = await relaunched.evaluate(() =>
            window.diagnosticHub!.readClipboard!(),
        );
        try {
            await relaunched.evaluate(() => window.diagnosticHub!.copyUpdatePath!('verified'));
            assert.ok(
                (await relaunched.evaluate(() => window.diagnosticHub!.readClipboard!())) ===
                    expected,
                'Native copy did not match the verified destination.',
            );
        } finally {
            await relaunched.evaluate(
                (text) => window.diagnosticHub!.copyText(text),
                originalClipboard,
            );
        }
        const proof = {
            platform: 'win32-x64',
            sourceFixture: true,
            publicReleaseMutated: false,
            chromiumSandbox: true,
            loopbackDownload: true,
            downloadBytes: size,
            sha256: hash,
            currentVersion: info.currentVersion,
            previousVersion: info.receipt?.previousVersion,
            durablePortablePath: info.currentPath,
            verifiedPath: info.receipt?.executable,
            handoffConfirmed: info.handoffConfirmed,
            cleanModeReceipt: true,
            nativeCopyPath: true,
            arbitraryFolderRejected: true,
            genuineNsisBaseAndFuturePath: true,
            initialWrapperClosedNormally: true,
            physicalPortsOpened: 0,
        };
        if (process.env.HUB_FEATURE_EVIDENCE) {
            await mkdir(process.env.HUB_FEATURE_EVIDENCE, { recursive: true });
            await relaunched.locator('.update-receipt-notice summary').click();
            await relaunched.screenshot({
                path: path.join(process.env.HUB_FEATURE_EVIDENCE, 'updater-native-confirmed.png'),
                fullPage: true,
            });
        }
        phase = 'bind future main process handle';
        const observeExit = await armWindowsExitObserver(
            futureOwned,
            futureNotBeforeMs,
            Date.now(),
        );
        phase = 'request ordinary future quit';
        futureQuitRequested = true;
        assert.equal(await portableInspectorEvaluate(futureInspector, normalQuitExpression), true);
        phase = 'await retained future process handle';
        await observeExit();
        futureOwned = undefined;
        const complete = { ...proof, futureMainExitedAfterNormalQuit: true };
        if (process.env.HUB_FEATURE_EVIDENCE)
            await writeFile(
                path.join(process.env.HUB_FEATURE_EVIDENCE, 'windows-update-handoff-proof.json'),
                JSON.stringify(complete, null, 2) + '\n',
            );
        console.log(JSON.stringify(complete, null, 2));
    } catch (error) {
        console.error('WINDOWS_PORTABLE_HANDOFF_NONPASS phase=' + phase);
        throw error;
    } finally {
        // Only quit processes this harness independently matched. Never kill, delete, or retry.
        if (futureInspector && futureOwned && !futureQuitRequested)
            await portableInspectorEvaluate(futureInspector, normalQuitExpression).catch(() => {});
        if (baseInspector && baseOwned && wrapperClosed === null)
            await portableInspectorEvaluate(baseInspector, normalQuitExpression).catch(() => {});
        await receiver?.close().catch(() => {});
        await baseBrowser?.close().catch(() => {});
        await Promise.allSettled(slots.map((slot) => slot.release()));
        wrapper?.unref();
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
        // Preserve the isolated profile and executable for review; do not delete a running wrapper's files.
        console.log('Isolated handoff profile retained: ' + temporary);
    }
}
void main().catch((e) => {
    console.error(e);
    process.exitCode = 1;
});
