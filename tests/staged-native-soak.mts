import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, open, readFile, realpath, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { _electron as electron, expect } from '@playwright/test';
import { observeStagedSoak } from '../scripts/lib/staged-soak-window.mjs';
import { ProcessSampler } from './fixtures/memory-resource-processes.ts';
import { clearStagedCaptures, stagedAssetHash } from './fixtures/staged-workload.ts';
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

const formats = ['svg', 'png', 'pdf'] as const;
const digest = (value: Buffer) => createHash('sha256').update(value).digest('hex');

async function main() {
    const [asset, executableArg, expectedSHA256, mode, evidence, preflight] = process.argv.slice(2);
    assert.ok(asset && executableArg && evidence);
    assert.match(expectedSHA256, /^[a-f0-9]{64}$/);
    assert.ok(mode === 'normal' || mode === 'forced');
    const gcMode: 'normal' | 'forced' = mode;
    assert.ok(preflight === undefined || preflight === '--preflight');
    const archive = { name: path.basename(asset), ...(await stagedAssetHash(asset)) };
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
    const timeline = await open(evidence + '.cycles.jsonl', 'wx', 0o600);
    let sampler: ProcessSampler | undefined;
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
                pid: process.pid,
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
            executable: await stagedAssetHash(runtime.executable),
            asar: await stagedAssetHash(runtime.asar),
        };
        const holder = app.process();
        assert.ok(holder.pid);
        sampler = new ProcessSampler([...new Set([holder.pid, runtime.pid])]);
        await sampler.sample();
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
        async function connect(first: boolean) {
            await page.getByRole('button', { name: 'Overview', exact: true }).click();
            await page.getByRole('button', { name: 'Connect device', exact: true }).first().click();
            const modal = page.getByRole('dialog', { name: 'Connect a Linux device' });
            await modal.getByLabel('Hostname or IP address').fill(fixture.options.host);
            await modal.getByLabel('Port', { exact: true }).fill(String(fixture.options.port));
            await modal.getByLabel('SSH username').fill(fixture.options.username);
            await modal.getByLabel('Password', { exact: true }).fill(fixture.options.password);
            await modal.getByRole('button', { name: 'Connect via SSH', exact: true }).click();
            if (first)
                await page.getByRole('button', { name: 'Trust device', exact: true }).click();
            await expect(modal).not.toBeVisible({ timeout: 20000 });
        }
        async function readDownload(name: string, action: () => Promise<void>) {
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
            if (portable && name.startsWith('viewer.')) {
                const [download] = await Promise.all([page.waitForEvent('download'), action()]);
                await download.saveAs(file);
                assert.equal(await download.failure(), null);
                assert.ok((await stat(file)).size <= 16 * 1024 ** 2);
                const bytes = await readFile(file);
                await unlink(file);
                return bytes;
            }
            await action();
            if (name === 'capture.json') {
                await expect(page.getByText('Export saved.', { exact: true })).toBeVisible();
            } else if (name.startsWith('viewer.')) {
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
            await expect
                .poll(
                    async () => {
                        try {
                            return (await stat(file)).size;
                        } catch (error) {
                            if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 0;
                            throw error;
                        }
                    },
                    { timeout: 10000 },
                )
                .toBeGreaterThan(0);
            assert.ok((await stat(file)).size <= 16 * 1024 ** 2);
            const bytes = await readFile(file);
            await unlink(file);
            return bytes;
        }
        function currentApp() {
            assert.ok(app);
            return app;
        }
        const known = sampler;
        let first = true;
        const errors: string[] = [];
        page.on('pageerror', (error) => {
            if (errors.length < 8) errors.push(error.message.slice(0, 250));
        });
        async function exercise(_phase: string, ordinal: number) {
            const beforeProbes = fixture.probeExecutions();
            const opened = fixture.terminal.opens;
            const closed = fixture.terminal.closes;
            await connect(first);
            first = false;
            assert.ok(fixture.probeExecutions() > beforeProbes);
            let report;
            if (ordinal % 3 === 1) {
                const bytes = await readDownload('overview.json', () =>
                    page.getByRole('button', { name: 'Export report', exact: true }).click(),
                );
                const raw = JSON.parse(bytes.toString('utf8'));
                assert.equal(raw.mode, 'ssh');
                assert.equal(raw.endpoint, fixture.options.host + ':' + fixture.options.port);
                report = { bytes: bytes.length, sha256: digest(bytes) };
            }
            if (ordinal % 3 === 2) {
                await expect(
                    page.getByRole('region', { name: 'Device time', exact: true }),
                ).toContainText('CST · UTC+08:00');
                await page.getByRole('button', { name: 'Terminal', exact: true }).click();
                const terminal = page.getByRole('region', { name: 'Connected device terminal' });
                await expect(terminal.getByText('Ready', { exact: true })).toBeVisible();
                await terminal.locator('.xterm-helper-textarea').focus();
                await page.keyboard.type('pwd');
                await page.keyboard.press('Enter');
                await expect
                    .poll(() => Buffer.concat(fixture.terminal.inputs).toString())
                    .toContain('pwd');
                assert.equal(fixture.terminal.opens, opened + 1);
            }
            const automationProof = await exercisePackagedAutomation(
                page,
                readDownload,
                target.count,
                [formats[(ordinal - 1) % formats.length]],
            );
            await clearStagedCaptures(page);
            await page.getByRole('button', { name: 'Overview', exact: true }).click();
            await page.getByRole('button', { name: 'Disconnect device', exact: true }).click();
            await expect.poll(fixture.connectedSessions).toBe(0);
            if (ordinal % 3 === 2)
                await expect.poll(() => fixture.terminal.closes).toBe(closed + 1);
            fixture.terminal.inputs.splice(0);
            assert.equal(errors.length, 0, 'The packaged renderer raised an error.');
            return {
                report,
                automation: automationProof,
                ssh: {
                    probes: fixture.probeExecutions() - beforeProbes,
                    sessionsAfter: fixture.connectedSessions(),
                },
                gc: await observePackagedDesktopGC(currentApp(), page, gcMode),
                browserForcedGcAcknowledged: mode === 'forced',
                processes: await known.sample(),
            };
        }
        async function record(row: unknown) {
            const line = JSON.stringify(row) + '\n';
            assert.ok(Buffer.byteLength(line) < 128 * 1024);
            await timeline.write(line);
            await timeline.sync();
        }
        let measurement;
        if (preflight) {
            for (const ordinal of [1, 2, 3])
                await record({
                    phase: 'preflight',
                    ordinal,
                    ...(await exercise('preflight', ordinal)),
                });
        } else measurement = await observeStagedSoak(exercise, record);
        result = {
            archive,
            runtime,
            loaded,
            gcMode: mode,
            measurement,
            timelineSHA256: digest(await readFile(evidence + '.cycles.jsonl')),
        };
    } finally {
        try {
            if (app) {
                const child = app.process();
                await app.close();
                await expect.poll(() => child.exitCode, { timeout: 15000 }).toBe(0);
                assert.equal(child.signalCode, null);
                if (sampler) {
                    await expect
                        .poll(
                            async () =>
                                (await sampler!.sample()).filter((row) => row.state === 'running')
                                    .length,
                            { timeout: 15000 },
                        )
                        .toBe(0);
                    await sampler.assertExited();
                }
                retired = true;
            }
        } finally {
            await timeline.close();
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
    assert.deepEqual(await stagedAssetHash(asset), {
        bytes: archive.bytes,
        sha256: archive.sha256,
    });
    await writeFile(
        evidence,
        JSON.stringify({
            kind: preflight
                ? 'staged-native-user-workload-preflight'
                : 'staged-native-user-workload-soak',
            ...result,
            normalExit: retired,
            observedProcessesRetired: true,
            releaseAcceptance: false,
        }) + '\n',
        { flag: 'wx', mode: 0o600 },
    );
    console.log(`Collected staged native user cycles in ${mode} GC mode.`);
}

await main();
