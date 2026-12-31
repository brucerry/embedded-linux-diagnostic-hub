import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { _electron as electron, expect } from '@playwright/test';
import {
    automationCaptureTarget,
    exercisePackagedAutomation,
} from './fixtures/packaged-automation-workload.ts';
import { gatewaySshTarget } from './fixtures/gateway.ts';
import { observePackagedDesktopGC } from './fixtures/packaged-gc-probe.ts';
import {
    launchWindowsPortableDesktop,
    type DesktopProbe,
} from './fixtures/windows-portable-desktop.ts';

async function hash(file: string) {
    const sha256 = createHash('sha256');
    let bytes = 0;
    for await (const chunk of createReadStream(file)) {
        bytes += chunk.length;
        assert.ok(bytes <= 512 * 1024 ** 2);
        sha256.update(chunk);
    }
    assert.ok(bytes > 0);
    return { bytes, sha256: sha256.digest('hex') };
}

async function main() {
    const [asset, executableArg, expectedSHA256, mode, evidence] = process.argv.slice(2);
    assert.ok(asset && executableArg && evidence);
    assert.match(expectedSHA256, /^[a-f0-9]{64}$/);
    assert.ok(mode === 'normal' || mode === 'forced');
    const archive = { name: path.basename(asset), ...(await hash(asset)) };
    assert.equal(archive.sha256, expectedSHA256);
    const executable = await realpath(executableArg);
    const portable = process.platform === 'win32' && archive.name === 'Diagnostic-Hub.exe';
    const profile = await realpath(await mkdtemp(path.join(tmpdir(), 'hub-packaged-automation-')));
    const target = automationCaptureTarget();
    const fixture = await gatewaySshTarget(target);
    const env = Object.fromEntries(
        Object.entries(process.env).filter(
            ([key, value]) => key !== 'ELECTRON_RUN_AS_NODE' && value !== undefined,
        ),
    ) as Record<string, string>;
    if (archive.name.endsWith('.AppImage')) env.APPIMAGE_EXTRACT_AND_RUN = '1';
    let app: DesktopProbe | undefined;
    let result;
    let retired = false;
    try {
        const { version } = JSON.parse(await readFile('package.json', 'utf8'));
        app = portable
            ? await launchWindowsPortableDesktop({ executable, version, profile, env })
            : await electron.launch({
                  executablePath: executable,
                  args: ['--user-data-dir=' + profile],
                  chromiumSandbox: true,
                  env,
                  timeout: 30000,
              });
        const page = await app.firstWindow();
        const runtime = await app.evaluate(({ app, BrowserWindow }) => {
            const [window] = BrowserWindow.getAllWindows();
            const preferences = (
                window.webContents as typeof window.webContents & {
                    getLastWebPreferences(): { sandbox?: boolean };
                }
            ).getLastWebPreferences();
            return {
                packaged: app.isPackaged,
                version: app.getVersion(),
                electron: process.versions.electron,
                platform: process.platform,
                arch: process.arch,
                noSandbox: process.argv.includes('--no-sandbox'),
                sandbox: preferences.sandbox,
                executable: process.execPath,
                asar: app.getAppPath(),
            };
        });
        assert.equal(runtime.packaged, true);
        assert.equal(runtime.noSandbox, false);
        assert.equal(runtime.sandbox, true);
        assert.equal(runtime.version, version);
        assert.equal(runtime.electron, '44.5.1');
        assert.equal(page.url(), 'app://bundle/index.html');
        assert.equal(path.basename(runtime.asar), 'app.asar');
        const loaded = {
            executable: await hash(runtime.executable),
            asar: await hash(runtime.asar),
        };
        const profileProof = await app.evaluate(({ app }) => app.getPath('userData'));
        assert.equal((await realpath(profileProof)).toLowerCase(), profile.toLowerCase());
        await app.evaluate(({ dialog, session }, observeNativeDownload) => {
            const state = { path: '', download: '' };
            Object.assign(globalThis, { automationDownloadObservation: state });
            dialog.showSaveDialog = async () => ({ canceled: false, filePath: state.path });
            if (!observeNativeDownload) return;
            session.defaultSession.on('will-download', (_event, item) => {
                if (!state.path) throw Error('No reviewed fixture output for native download.');
                item.setSavePath(state.path);
                item.once('done', (_event, serviceState) => (state.download = serviceState));
            });
        }, !portable);
        await page.getByRole('button', { name: 'Connect device', exact: true }).first().click();
        const modal = page.getByRole('dialog', { name: 'Connect a Linux device' });
        await modal.getByLabel('Hostname or IP address').fill(fixture.options.host);
        await modal.getByLabel('Port', { exact: true }).fill(String(fixture.options.port));
        await modal.getByLabel('SSH username').fill(fixture.options.username);
        await modal.getByLabel('Password', { exact: true }).fill(fixture.options.password);
        await modal.getByRole('button', { name: 'Connect via SSH', exact: true }).click();
        await page.getByRole('button', { name: 'Trust device', exact: true }).click();
        await expect(modal).not.toBeVisible({ timeout: 20000 });
        const { capture, viewerExports } = await exercisePackagedAutomation(
            page,
            async (name, action) => {
                const file = path.join(profile, name);
                const app = currentApp();
                await app.evaluate((_modules, output) => {
                    const state = (
                        globalThis as typeof globalThis & {
                            automationDownloadObservation: { path: string; download: string };
                        }
                    ).automationDownloadObservation;
                    state.path = output;
                    state.download = '';
                }, file);
                if (portable && name !== 'capture.json') {
                    const [download] = await Promise.all([page.waitForEvent('download'), action()]);
                    await download.saveAs(file);
                    assert.equal(await download.failure(), null);
                    assert.ok((await stat(file)).size <= 16 * 1024 ** 2);
                    return readFile(file);
                }
                await action();
                if (name === 'capture.json') {
                    await expect(page.getByText('Export saved.', { exact: true })).toBeVisible();
                } else {
                    await expect
                        .poll(
                            () =>
                                app.evaluate(
                                    () =>
                                        (
                                            globalThis as typeof globalThis & {
                                                automationDownloadObservation: { download: string };
                                            }
                                        ).automationDownloadObservation.download,
                                ),
                            { timeout: 10000 },
                        )
                        .toBe('completed');
                }
                assert.ok((await stat(file)).size <= 16 * 1024 ** 2);
                return readFile(file);
            },
            target.count,
        );
        function currentApp() {
            assert.ok(app);
            return app;
        }
        await page.getByRole('button', { name: 'Overview', exact: true }).click();
        await page.getByRole('button', { name: 'Disconnect device', exact: true }).click();
        await expect.poll(fixture.connectedSessions).toBe(0);
        const gc = await observePackagedDesktopGC(app, page, mode);
        result = { archive, runtime, loaded, gcMode: mode, gc, capture, viewerExports };
    } finally {
        try {
            if (app) {
                const child = app.process();
                await app.close();
                await expect.poll(() => child.exitCode, { timeout: 15000 }).toBe(0);
                assert.equal(child.signalCode, null);
                retired = true;
            }
        } finally {
            await fixture.close();
            if (retired || !app)
                await rm(profile, {
                    recursive: true,
                    force: true,
                    maxRetries: 10,
                    retryDelay: 100,
                });
        }
    }
    assert.ok(result && retired);
    assert.deepEqual(await hash(asset), { bytes: archive.bytes, sha256: archive.sha256 });
    await writeFile(
        evidence,
        JSON.stringify({
            kind: 'shipped-native-automation-functions',
            ...result,
            normalExit: retired,
            releaseAcceptance: false,
        }) + '\n',
        { flag: 'wx', mode: 0o600 },
    );
    console.log(`Shipped native Automation capture and viewer exports passed in ${mode} GC mode.`);
}

await main();
