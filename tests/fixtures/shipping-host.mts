import { readProductCensus, processRoots } from '../../scripts/lib/shipping-census.mjs';
import assert from 'node:assert/strict';
import { retainInProduct, retainInRenderer } from '../../scripts/lib/shipping-retention.mjs';
import { ownerCounts } from '../../scripts/lib/shipping-sensitivity.mjs';
import { ownExtraction } from './shipping-appimage.mts';
import { build } from 'esbuild';
import { verifyLinuxAppImageRuntimeSync } from '../../scripts/lib/linux-appimage-runtime.mjs';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import { subscribe, unsubscribe } from 'node:diagnostics_channel';
import type { ChildProcess } from 'node:child_process';
import path from 'node:path';
import {
    _electron as electron,
    chromium,
    firefox,
    webkit,
    expect,
    type Page,
    type BrowserServer,
    type BrowserContext,
    type Browser,
} from '@playwright/test';
import { observePackagedDesktopGC, observePageCollection } from './packaged-gc-probe';
import { launchWindowsPortableDesktop, type DesktopProbe } from './windows-portable-desktop';
import {
    monitorPids,
    browserBinary,
    linuxRole,
    nodeMemory,
    type Mode,
    type Sample,
} from './shipping-processes.mts';
import type { ProcessRow } from './memory-resource-processes';
import { nativeControl } from './shipping-native-control.mts';
import { readyStockPage, stockWorkload, type ShippingConnections } from './shipping-cycle.mts';
import { stagedAssetHash } from './staged-workload';
import { shippingTarget } from './shipping-target';
import { packagedWebGateway } from './packaged-web-gateway';
import { serveArchive } from '../shipping-web.mts';
import { idleRenderer, idleService, shippingDisk, rendererSnapshot } from './shipping-owners.mts';
import { shippingReopen } from './shipping-reopen.mts';
import { passiveVisibility } from './shipping-visible-host.mts';
import { planShippingCycle, shippingKinds } from '../../scripts/lib/shipping-workload.mjs';

export type HostInput = {
    kind: string;
    asset: string;
    sha256: string;
    executable?: string;
    directory: string;
    mode: Mode;
    sampled: boolean;
    read: () => Promise<ProcessRow[]>;
};
const digest = (text: string) => createHash('sha256').update(text).digest('hex');
const engines = { chromium, firefox, webkit };
const browserKind = (kind: string) => (kind === 'gateway' ? 'chromium' : kind);
function environment() {
    // Never copy Actions credentials or inspector configuration into the product.
    const map: Record<string, string> = {};
    for (const [key, value] of Object.entries(process.env))
        if (
            value !== undefined &&
            /^(?:PATH|SystemRoot|SystemDrive|ProgramFiles(?:\(x86\))?|CommonProgramFiles(?:\(x86\))?|WINDIR|COMSPEC|USERNAME|USERPROFILE|LOCALAPPDATA|APPDATA|PATHEXT|HOMEDRIVE|HOMEPATH|TEMP|TMP|TMPDIR|HOME|USER|LANG|LC_ALL|DISPLAY|XAUTHORITY|DBUS_SESSION_BUS_ADDRESS|XDG_RUNTIME_DIR|__CF_USER_TEXT_ENCODING)$/i.test(
                key,
            )
        )
            map[key] = value;
    return map;
}
async function heap(page: Page) {
    const cdp = await page.context().newCDPSession(page);
    try {
        const { usedSize, totalSize, embedderHeapUsedSize, backingStorageSize } =
            await cdp.send('Runtime.getHeapUsage');
        assert.ok(usedSize > 0 && totalSize >= usedSize && backingStorageSize >= 0);
        return { usedSize, totalSize, embedderHeapUsedSize, backingStorageSize };
    } finally {
        await cdp.detach();
    }
}
async function launchNative(input: HostInput, profile: string, archive: Record<string, unknown>) {
    const executable = await fs.realpath(input.executable!);
    const env = environment();
    const portable = input.kind === 'win32-x64';
    const extraction =
        input.kind === 'linux-appimage'
            ? await fs.mkdtemp(path.join(input.directory, 'ai-'))
            : undefined;
    if (extraction) {
        env.APPIMAGE_EXTRACT_AND_RUN = '1';
        env.TMPDIR = extraction;
    }
    const version = JSON.parse(await fs.readFile('package.json', 'utf8')).version;
    const app: DesktopProbe = portable
        ? await launchWindowsPortableDesktop({ executable, version, profile, env })
        : await electron.launch({
              executablePath: executable,
              args: ['--user-data-dir=' + profile],
              chromiumSandbox: true,
              env,
              timeout: 45000,
          });
    const child = app.process();
    try {
        const page = await app.firstWindow({ timeout: 30000 });
        const runtime = await app.evaluate(({ app, BrowserWindow }) => {
            const [window] = BrowserWindow.getAllWindows();
            const pref = (window.webContents as any).getLastWebPreferences();
            return {
                pid: process.pid,
                version: app.getVersion(),
                packaged: app.isPackaged,
                platform: process.platform,
                arch: process.arch,
                electron: process.versions.electron,
                chromium: process.versions.chrome,
                node: process.versions.node,
                appDir: process.env.APPDIR ?? null,
                appImage: process.env.APPIMAGE ?? null,
                renderer: window.webContents.getOSProcessId(),
                sandbox: pref.sandbox,
                contextIsolation: pref.contextIsolation,
                nodeIntegration: pref.nodeIntegration,
                executable: process.execPath,
                asar: app.getAppPath(),
                profile: app.getPath('userData'),
                flags: process.argv
                    .filter((v) => v.startsWith('-'))
                    .map((v) =>
                        v
                            .replace(/^--user-data-dir=.+$/, '--user-data-dir=<profile>')
                            .replace(
                                /^(--(?:inspect|remote-debugging-port)=)(?:127\.0\.0\.1:)?\d+$/,
                                '$1<allocated>',
                            ),
                    ),
            };
        });
        assert.equal(runtime.version, version);
        assert.ok(
            runtime.packaged &&
                runtime.sandbox &&
                runtime.contextIsolation &&
                !runtime.nodeIntegration,
        );
        assert.ok(
            !runtime.flags.some((v) => /^--(?:no-sandbox|disable-web-security|js-flags)/i.test(v)),
        );
        assert.equal(runtime.electron, '44.5.1');
        assert.equal(runtime.platform, process.platform);
        assert.equal(runtime.arch, process.arch);
        assert.equal(await fs.realpath(runtime.profile), profile);
        assert.equal(path.basename(runtime.asar), 'app.asar');
        assert.equal(page.url(), 'app://bundle/index.html');
        const loaded = {
            executable: await stagedAssetHash(runtime.executable),
            asar: await stagedAssetHash(runtime.asar),
        };
        if (extraction) {
            assert.equal(path.dirname(runtime.appDir!), extraction);
            assert.match(path.basename(runtime.appDir!), /^appimage_extracted_[a-f0-9]{32}$/);
            assert.equal(
                verifyLinuxAppImageRuntimeSync(executable, {
                    main: runtime.pid,
                    launcher: child.pid,
                    appDir: runtime.appDir,
                    appImage: runtime.appImage,
                    executable: runtime.executable,
                }),
                process.pid,
            );
        } else if (input.kind === 'linux-folder') {
            assert.equal(path.basename(executable), 'AppRun');
            assert.equal(
                await fs.realpath(runtime.executable),
                path.join(path.dirname(executable), 'diagnostic-hub'),
            );
        } else if (!portable) assert.equal(await fs.realpath(runtime.executable), executable);
        if (process.platform === 'linux') {
            const status = await fs.readFile('/proc/' + runtime.renderer + '/status', 'utf8');
            assert.ok(/^NoNewPrivs:\s+1$/m.test(status) && /^Seccomp:\s+2$/m.test(status));
        }
        assert.ok(child.pid);
        const retireExtraction = extraction
            ? await ownExtraction(extraction, runtime.appDir!)
            : undefined;
        const monitor = await monitorPids(
            [...new Set([child.pid, runtime.pid])],
            input.read,
            input.sampled,
        );
        const sink = await fs.mkdtemp(path.join(input.directory, 'save-'));
        await page.getByRole('heading', { name: 'Device overview' }).waitFor({ timeout: 20000 });
        await page.emulateMedia({ reducedMotion: 'reduce' });
        return {
            app,
            page,
            runtime,
            monitor,
            async install() {
                const native = await nativeControl(app, page, sink, runtime.asar, portable);
                const loader = await native.loader();
                return {
                    native,
                    identity: { archive, loaded, runtime, loader, holder: child.pid },
                };
            },
            async close() {
                monitor.shutdown();
                await app.close();
                await expect.poll(() => child.exitCode, { timeout: 18000 }).toBe(0);
                assert.equal(child.signalCode, null);
                const processes = await monitor.join();
                const retired = await retireExtraction?.();
                assert.deepEqual(await fs.readdir(sink), []);
                return { processes, exit: [child.exitCode, child.signalCode], extraction: retired };
            },
        };
    } catch (error) {
        await app.close();
        throw error;
    }
}

async function launchBrowser(input: HostInput, engine: keyof typeof engines, profile: string) {
    const type = engines[engine];
    let server: BrowserServer | undefined, browser: Browser | undefined;
    try {
        const options = {
            ignoreHTTPSErrors: true,
            viewport: { width: 1360, height: 920 },
            reducedMotion: 'reduce' as const,
        };
        let owner: ChildProcess, context: BrowserContext;
        if (engine === 'webkit') {
            // WebKit reports cumulative IndexedDB writes as estimated usage even after
            // deletion. Retain that reading, and measure the complete persistent profile.
            // Observe the SDK's child directly without patching Playwright or the browser.
            const launched: ChildProcess[] = [];
            const onChild = (message: unknown) => {
                const cp = (message as { process: ChildProcess }).process;
                cp.once('spawn', () => {
                    if (cp.spawnfile === type.executablePath()) launched.push(cp);
                });
            };
            subscribe('child_process', onChild);
            try {
                context = await type.launchPersistentContext(profile, {
                    ...options,
                    headless: true,
                    env: environment(),
                });
            } finally {
                unsubscribe('child_process', onChild);
            }
            browser = context.browser() ?? undefined;
            assert.ok(browser);
            assert.equal(launched.length, 1);
            owner = launched[0];
            assert.ok(owner.spawnargs.includes('--user-data-dir=' + profile));
        } else {
            server = await type.launchServer({
                headless: true,
                ...(engine === 'chromium' ? { chromiumSandbox: true } : {}),
                env: environment(),
            });
            owner = server.process();
            browser = await type.connect(server.wsEndpoint());
            context = await browser.newContext(options);
        }
        assert.ok(owner.pid);
        const root = owner.pid;
        assert.equal(owner.exitCode, null);
        assert.equal(owner.signalCode, null);
        const closeEvent = new Promise<[number | null, NodeJS.Signals | null]>((resolve) =>
            owner.once('close', (code, signal) => resolve([code, signal])),
        );
        const monitor = await monitorPids([root], input.read, input.sampled);
        const page = context.pages()[0] ?? (await context.newPage());
        assert.equal(context.pages().length, 1);
        const live = await browserBinary(root);
        return {
            page,
            root,
            monitor,
            async processes() {
                const session = await browser!.newBrowserCDPSession();
                try {
                    const info = await session.send('SystemInfo.getProcessInfo');
                    assert.ok(info.processInfo.some((p) => p.id === root && p.type === 'browser'));
                    return info.processInfo.map(({ id, type }) => ({ id, type }));
                } finally {
                    await session.detach();
                }
            },
            identity: {
                engine,
                root,
                version: browser.version(),
                live,
                distribution: await stagedAssetHash(type.executablePath()),
            },
            async close() {
                monitor.shutdown();
                await context.close();
                await browser!.close();
                await server?.close();
                assert.deepEqual(await closeEvent, [0, null]);
                await expect.poll(() => owner.exitCode, { timeout: 15000 }).toBe(0);
                assert.equal(owner.signalCode, null);
                return {
                    processes: await monitor.join(),
                    exit: [owner.exitCode, owner.signalCode],
                };
            },
        };
    } catch (error) {
        await browser?.close();
        await server?.close();
        throw error;
    }
}

export async function shippingHost(input: HostInput) {
    const { kind, asset, mode } = input;
    assert.ok(shippingKinds.includes(kind));
    const engine = browserKind(kind) as keyof typeof engines;
    const web = Object.hasOwn(engines, engine);
    const content = (
        await build({
            entryPoints: ['tests/fixtures/shipping-page-observer.ts'],
            bundle: true,
            write: false,
        })
    ).outputFiles[0].text;
    const archive = { name: path.basename(asset), ...(await stagedAssetHash(asset)) };
    assert.equal(archive.sha256, input.sha256);
    const site = web ? await serveArchive(asset, input.sha256) : undefined;
    const gateway = site ? await packagedWebGateway(site.origin, mode, 2400000) : undefined;
    const target = site ? undefined : await shippingTarget();
    const gwMonitor = gateway
        ? await monitorPids([gateway.identity.pid], input.read, input.sampled)
        : undefined;
    async function launch(profile: string) {
        const desktop = site ? undefined : await launchNative(input, profile, archive);
        const browser = site ? await launchBrowser(input, engine, profile) : undefined;
        const view = desktop ?? browser!;
        const page = view.page;
        const errors: string[] = [];
        let tearingDown = false;
        const interrupted: string[] = [];
        page.on('pageerror', (err) => {
            // WebKit reports the fetch that the old document lost even for a caught rejection.
            // Permit only the intentional interruption of our own isolated gateway stream,
            // paired with the actual failed capture, session retirement and fresh rearm.
            const message =
                err.name === 'Fetch API cannot load https'
                    ? 'Fetch API cannot load https://' + err.message.replace(/^\/+/, '')
                    : err.message;
            if (
                tearingDown &&
                engine === 'webkit' &&
                gateway &&
                message.includes(gateway.url + '/api/sessions/')
            ) {
                const match = message.match(
                    /^Fetch API cannot load https:\/\/127\.0\.0\.1:\d+\/api\/sessions\/[A-Za-z0-9_-]{32}\/automation\/stream\/(cancel|read) due to access control checks\.$/,
                );
                if (match && !interrupted.includes(match[1])) {
                    interrupted.push(match[1]);
                    return;
                }
            }
            if (errors.length < 4)
                errors.push(
                    message
                        .replace(/https?:\/\/\S+/g, '[endpoint]')
                        .replace(/\/api\/sessions\/\S+/g, '[session]')
                        .slice(0, 150),
                );
        });
        page.setDefaultTimeout(30000);
        try {
            await page.addInitScript({ content });
            if (site) await page.goto(site.siteURL);
            else await page.reload();
            assert.equal(await readyStockPage(page), site ? 'indexeddb' : 'native');
            const installed = await desktop?.install();
            const links: ShippingConnections = installed
                ? { native: installed.native, target: target! }
                : { gateway: gateway! };
            const task = stockWorkload(page, links, input.directory);
            return {
                page,
                links,
                task,
                desktop,
                browser,
                profile,
                monitor: view.monitor,
                catalogFile: installed
                    ? async () => String((await installed.native.snapshot()).catalogFile)
                    : undefined,
                identity: {
                    observerSHA256: digest(content),
                    archive,
                    desktop: installed?.identity,
                    browser: browser?.identity,
                    gateway: gateway
                        ? {
                              archive: gateway.archive,
                              runtime: gateway.runtime,
                              loader: gateway.loader,
                              process: gateway.identity,
                          }
                        : undefined,
                },
                expectReload: () => {
                    assert.ok(!tearingDown);
                    tearingDown = true;
                    return () => {
                        tearingDown = false;
                        assert.deepEqual(errors, []);
                        return interrupted;
                    };
                },
                check: () => assert.deepEqual(errors, []),
                async close() {
                    let owners, service, workers, observationFailure;
                    try {
                        owners = await idleRenderer(page, !!installed);
                        service = await idleService(links);
                        workers = await task.drainWorkers();
                    } catch (error) {
                        observationFailure = error;
                    }
                    const result = await view.close();
                    assert.ok(page.isClosed());
                    task.dispose();
                    assert.deepEqual(errors, []);
                    if (observationFailure) throw observationFailure;
                    return { ...result, owners, service, workers };
                },
            };
        } catch (err) {
            await view.close();
            throw err;
        }
    }
    const profile = async () =>
        fs.realpath(await fs.mkdtemp(path.join(input.directory, 'profile-')));
    const main = await launch(await profile());
    return {
        identity: main.identity,
        async retainedAllocation(
            control: string,
            role: string,
            chunkMiB: number,
            release: boolean,
        ) {
            if (role === 'gateway') {
                assert.ok(gateway && input.kind === 'gateway' && chunkMiB === 64);
                return gateway.retainedControl(control, release);
            }
            if (role === 'electron-main') {
                assert.ok(main.desktop);
                return main.desktop.app.evaluate(retainInProduct, { control, chunkMiB, release });
            }
            assert.equal(role, 'renderer');
            return main.page.evaluate(retainInRenderer, { control, chunkMiB, release });
        },
        async retainedOwner(control: string) {
            const inspect = async () => {
                const owner = await rendererSnapshot(main.page);
                const native = await main.links.native?.snapshot();
                return ownerCounts(owner, native);
            };
            const before = await inspect();
            const toggle = (release: boolean) =>
                main.page.evaluate(
                    ({ control, release }) =>
                        window.shippingControls.retainedControl(control, release),
                    { control, release },
                );
            await toggle(false);
            let held;
            try {
                held = await inspect();
            } finally {
                await toggle(true);
            }
            const restored = await inspect();
            await idleRenderer(main.page, !!main.desktop);
            await idleService(main.links);
            return { before, held, restored };
        },
        async cycle(plan: ReturnType<typeof planShippingCycle>, trace: (label: string) => void) {
            const result = await main.task.cycle(plan, trace);
            let reopened, passive;
            const coverage = new Set(result.coverage);
            if (plan.reopen) {
                reopened = await shippingReopen(plan, await profile(), launch);
                coverage.add('reload');
                coverage.add('client-loss');
                coverage.add('clear-reopen');
                coverage.add(web ? 'versionchange' : 'native-stale-catalog-rebuild');
                trace('cold-reopen');
            }
            if (plan.passive) {
                assert.ok(site);
                passive = await passiveVisibility(
                    engine,
                    engines[engine].executablePath(),
                    input.directory,
                    asset,
                    input.sha256,
                );
                coverage.add('hide-show');
                trace('passive');
            }
            main.check();
            return { ...result, coverage: [...coverage].sort(), reopened, passive };
        },
        async checkpoint() {
            const { page, desktop, browser, monitor } = main;
            const owners = await idleRenderer(page, !!desktop);
            const disk = await shippingDisk(
                page,
                desktop || engine === 'webkit' ? main.profile : undefined,
                engine === 'webkit',
            );
            const service = await idleService(main.links);
            let electron: Awaited<ReturnType<typeof observePackagedDesktopGC>> | undefined,
                rendererHeap: Awaited<ReturnType<typeof heap>> | undefined,
                rendererPid: number | undefined;
            const roles = new Map<number, string>();
            if (desktop) {
                electron = await observePackagedDesktopGC(desktop.app, page, mode);
                assert.equal(electron.pid, desktop.runtime.pid);
                const metrics = await desktop.app.evaluate(({ app, BrowserWindow }) => ({
                    renderer: BrowserWindow.getAllWindows()[0].webContents.getOSProcessId(),
                    roles: app.getAppMetrics().map(({ pid, type }) => ({ pid, type })),
                }));
                rendererPid = metrics.renderer;
                for (const { pid, type } of metrics.roles)
                    roles.set(pid, 'electron-' + type.toLowerCase().replaceAll(' ', '-'));
                rendererHeap = await heap(page);
            } else if (browser) {
                if (mode === 'forced') await observePageCollection(page);
                if (engine === 'chromium') rendererHeap = await heap(page);
            }
            const live = (await monitor.inspect())
                .filter((r) => r.state === 'running')
                .sort((a, b) => a.pid - b.pid);
            if (browser)
                for (const row of live)
                    roles.set(row.pid, await linuxRole(row.pid, engine, browser.root));
            if (desktop) {
                for (const pid of roles.keys())
                    assert.ok(
                        live.some((r) => r.pid === pid),
                        'Electron reported an unobserved child process.',
                    );
                for (const p of live)
                    if (!roles.has(p.pid) && p.role !== 'fixture-root') {
                        if (process.platform !== 'linux') {
                            const table = await input.read();
                            const current = table.find(
                                (r) => r.pid === p.pid && r.created === p.created,
                            );
                            const parent = table.find((r) => r.pid === current?.parent);
                            throw Error(
                                'Unexpected unreported desktop child. ' +
                                    JSON.stringify({
                                        present: !!current,
                                        parentReported: !!parent && roles.has(parent.pid),
                                        parentLauncher:
                                            !!parent && parent.pid === desktop.app.process().pid,
                                        bornBeforeParent: !!parent && p.created < parent.created,
                                    }),
                            );
                        }
                        roles.set(p.pid, await linuxRole(p.pid, 'electron', desktop.runtime.pid));
                    }
            }
            if (browser && engine === 'chromium') {
                const typed = await browser.processes();
                for (const { id, type } of typed) {
                    assert.ok(
                        live.some((p) => p.pid === id),
                        'The browser observer missed a live OS process: ' + type,
                    );
                    roles.set(id, type.toLowerCase().replaceAll(' ', '-'));
                }
                const renderers = live.filter((p) => roles.get(p.pid) === 'renderer');
                assert.equal(renderers.length, 1, 'Require a unique measured renderer.');
                rendererPid = renderers[0].pid;
            }
            const processes: Sample[] = live.map((r): Sample => {
                assert.ok(r.rssBytes && r.rssBytes > 0);
                if (electron && r.pid === electron.pid)
                    return nodeMemory(
                        r.pid,
                        r.created,
                        'electron-main',
                        electron.after,
                        r.rssBytes,
                    );
                if (r.pid === rendererPid && rendererHeap)
                    return {
                        ...r,
                        role: 'renderer',
                        heapUsedBytes: rendererHeap.usedSize,
                        unsupported: [
                            'Runtime.getHeapUsage has no separate ArrayBuffer/external accounting. Backing storage is retained separately.',
                        ],
                    };
                const role =
                    roles.get(r.pid) ?? (r.role === 'fixture-root' ? 'launcher' : undefined);
                assert.ok(role, 'Missing a retained product role.');
                return { ...r, role };
            });
            if (desktop) assert.ok(processes.some((p) => p.role === 'electron-main'));
            if (rendererHeap)
                assert.ok(processes.some((p) => p.role === 'renderer' && p.pid === rendererPid));
            if (gateway && gwMonitor && service.gateway) {
                const samples = (await gwMonitor.inspect()).filter((s) => s.state === 'running');
                assert.equal(samples.length, 1);
                assert.equal(samples[0].pid, gateway.identity.pid);
                assert.equal(samples[0].created, gateway.identity.startTicks);
                processes.push(
                    nodeMemory(
                        samples[0].pid,
                        samples[0].created,
                        'gateway',
                        service.gateway.observed.memory,
                        samples[0].rssBytes!,
                    ),
                );
            }
            const census = readProductCensus(await input.read(), processRoots(main.identity));
            main.check();
            return {
                census,
                electron,
                processes,
                rendererHeap,
                owners,
                service,
                disk,
                collection: {
                    engine,
                    mode,
                    pageAcknowledged: mode === 'forced',
                    ...(electron
                        ? { mainPid: electron.pid, mainCollection: mode === 'forced' }
                        : {}),
                },
            };
        },
        async close() {
            const failures: unknown[] = [];
            const record = (e: unknown) => {
                failures.push(e);
            };
            const closed = await main.close().catch(record);
            console.log(kind, mode, 'main close settled', failures.length);
            gwMonitor?.shutdown();
            const gatewayExit = await gateway?.close().catch(record);
            if (gateway) console.log(kind, mode, 'gateway close settled', failures.length);
            const gatewayProcesses = await gwMonitor?.join().catch(record);
            const targetExit = await target?.close().catch(record);
            await site?.close().catch(record);
            if (failures.length)
                throw new AggregateError(
                    failures,
                    'One or more resource observations or joins failed. ' +
                        failures
                            .map((x) => (x instanceof Error ? x.message.slice(0, 256) : 'unknown'))
                            .join(', '),
                );
            assert.deepEqual(await stagedAssetHash(asset), {
                bytes: archive.bytes,
                sha256: archive.sha256,
            });
            return { closed, gatewayExit, gatewayProcesses, targetExit };
        },
    };
}
