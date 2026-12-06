import { NativeOutputCustody } from './memory-product-native-output-custody';
import { keepCycleFailure } from './memory-product-native-cycle-custody';
import * as currentObserver from './memory-product-current-observer';
import * as resultsObserver from './memory-product-results-observer';
import { runNativeSaveFault, type NativeSaveFaultMode } from './memory-product-native-save-fault';
import { prepareNativeBuild } from './memory-product-native-preparation';

import { productStartup } from './memory-product-startup';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFile } from 'node:child_process';
import { createHash, randomUUID as cryptoRandomId } from 'node:crypto';
import { build } from 'esbuild';
import { _electron, expect } from '@playwright/test';
import { ProcessSampler } from './memory-resource-processes';
import { sshQualificationProfile } from './memory-resource-ssh-profile';
import type { ProcessSample } from './memory-resource-verdict';
import type {} from './memory-product-app';
import { runNativeCleanup } from './memory-product-native-cleanup';

import type { AggregateWindowTransition } from './memory-product-aggregate-contract';

export async function createProductNative(options: {
    signal?: AbortSignal;
    workDeadlineMs?: number;
    profile: string;
    gcMode: string;
    coldStart?: boolean;
    observerProfile?: 'results-tail-search';
    hashOnlyOutputs?: boolean;
    emit(stage: string, data: unknown): Promise<void>;
}) {
    const admit = productStartup(options);
    const {
        nativeObserverBuildPlugin,
        verifyNativeMainSources,
        verifyProductHostSources,
        assertProductNativeShutdown,
    } = options.observerProfile === 'results-tail-search' ? resultsObserver : currentObserver;
    admit();
    if (!options.profile || !path.isAbsolute(options.profile))
        throw Error('Private product native profile must be an explicit absolute path.');
    if (!['normal', 'forced'].includes(options.gcMode))
        throw Error('Unsupported product native GC mode.');
    const sourceRoot = path.resolve(import.meta.dirname, '../..'),
        require = createRequire(import.meta.url);
    // Verify the ownership snapshot producers before creating output or starting a build.
    const hostBinding = await verifyProductHostSources(sourceRoot, 'native');
    await verifyNativeMainSources(sourceRoot);
    const root = path.resolve(options.profile, '..', 'native-app'),
        renderer = path.join(root, 'dist'),
        desktop = path.join(root, 'dist-electron');
    const downloads = path.resolve(options.profile, '..', 'native-downloads');
    const outputCustody = options.hashOnlyOutputs ? new NativeOutputCustody(downloads) : null;
    const run = async (args: string[], env: NodeJS.ProcessEnv = process.env) =>
        new Promise<{ stdout: string; stderr: string }>(
            (resolve, reject) => (
                admit(),
                execFile(
                    process.execPath,
                    args,
                    {
                        cwd: sourceRoot,
                        env,
                        windowsHide: true,
                        timeout: 60000,
                        maxBuffer: 1024 ** 2,
                    },
                    (error, stdout, stderr) =>
                        error
                            ? reject(Object.assign(error, { stdout, stderr }))
                            : resolve({ stdout, stderr }),
                )
            ),
        );
    const vite = path.join(path.dirname(require.resolve('vite/package.json')), 'bin/vite.js');
    // Runtime profile activation remains outside the build-only module and is never
    // invoked by the compile-only smoke. The existing runtime creator still requires it.
    const profile = await sshQualificationProfile();
    let metadata!: { name: string; version: string; productName: string };
    await prepareNativeBuild({
        admit,
        verify: async () => {
            await verifyProductHostSources(sourceRoot, 'native');
            await verifyNativeMainSources(sourceRoot);
        },
        directories: async () => {
            await fs.mkdir(desktop, { recursive: true });
            await fs.mkdir(options.profile, { recursive: true });
            await fs.mkdir(downloads, { recursive: true, mode: 0o700 });
        },
        renderer: async () => {
            await options.emit(
                'native-renderer-build',
                await run(
                    [
                        vite,
                        'build',
                        '--mode',
                        'desktop',
                        '--config',
                        'tests/fixtures/memory-product.vite.mts',
                    ],
                    {
                        ...process.env,
                        HUB_PRODUCT_BUILD_OUT: renderer,
                        HUB_PRODUCT_AGGREGATE_COLD_START: options.coldStart ? '1' : '0',
                        HUB_PRODUCT_OBSERVER_PROFILE: options.observerProfile ?? '',
                    },
                ),
            );
        },
        main: async () => {
            await build({
                absWorkingDir: sourceRoot,
                entryPoints: ['electron/main.ts', 'electron/preload.ts'],
                bundle: true,
                platform: 'node',
                format: 'cjs',
                outdir: desktop,
                outExtension: { '.js': '.cjs' },
                external: ['electron'],
                plugins: [nativeObserverBuildPlugin(sourceRoot, hostBinding, profile.sshEntry)],
            });
        },
        syntax: async () => {
            for (const file of ['main.cjs', 'preload.cjs'])
                await run(['--check', path.join(desktop, file)]);
        },
        metadata: async () => {
            metadata = JSON.parse(await fs.readFile(path.join(sourceRoot, 'package.json'), 'utf8'));
            await fs.writeFile(
                path.join(root, 'package.json'),
                JSON.stringify({
                    name: metadata.name,
                    version: metadata.version,
                    productName: metadata.productName,
                    main: 'dist-electron/main.cjs',
                }),
            );
        },
    });
    const exitFile = path.resolve(options.profile, '..', 'native-will-quit.json');
    const environment = Object.fromEntries(
        Object.entries(process.env).filter(
            ([key, value]) => value !== undefined && key !== 'ELECTRON_RUN_AS_NODE',
        ),
    ) as Record<string, string>;
    admit();
    const application = await _electron.launch({
        chromiumSandbox: true,
        executablePath: require('electron'),
        args: [
            root,
            '--user-data-dir=' + path.resolve(options.profile),
            ...(options.gcMode === 'forced' ? ['--js-flags=--expose-gc'] : []),
        ],
        env: {
            ...environment,
            HUB_PRODUCT_NATIVE_EXIT: exitFile,
            HUB_PRODUCT_NATIVE_DOWNLOADS: downloads,
        },
    });
    const child = application.process();
    const termination = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>(
        (resolve) => child.once('exit', (code, signal) => resolve({ code, signal })),
    );
    const joinExit = async () => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
            return await Promise.race([
                termination,
                new Promise<never>((_resolve, reject) => {
                    timer = setTimeout(
                        () =>
                            reject(
                                Error(
                                    'Native process exit unverified after existing 10-second join bound.',
                                ),
                            ),
                        10000,
                    );
                }),
            ]);
        } finally {
            clearTimeout(timer);
        }
    };
    const sampler = new ProcessSampler([application.process().pid!]);
    let closed = false,
        captureExpected = false;
    let protocol: import('@playwright/test').CDPSession | undefined;
    const closeNative = async () => {
        let releaseSucceeded = false;
        await runNativeCleanup(
            [
                { name: 'pre-shutdown-history', run: () => sampler.sample() },
                {
                    name: 'detach-renderer-observer',
                    run: async () => {
                        await protocol?.detach();
                    },
                },
                {
                    name: 'request-actual-product-shutdown',
                    run: () =>
                        application.evaluate(() => {
                            (globalThis as any).__memoryNativeQuit.request();
                        }),
                },
                {
                    name: 'join-actual-product-shutdown-barrier',
                    run: async () => {
                        const deadline = Date.now() + 10000;
                        while (Date.now() < deadline) {
                            const observation = await application.evaluate(() => {
                                const quit = (globalThis as any).__memoryNativeQuit;
                                return {
                                    ready: quit.ready as boolean,
                                    error: quit.error as string | null,
                                };
                            });
                            if (observation.error) throw Error(observation.error);
                            if (observation.ready) return;
                            await new Promise((resolve) => setTimeout(resolve, 20));
                        }
                        throw Error(
                            'Actual product did not reach the private pre-release quit barrier.',
                        );
                    },
                },
                { name: 'pre-root-release-history', run: () => sampler.sample() },
                {
                    name: 'release-actual-root-quit',
                    run: async () => {
                        try {
                            await application.evaluate(() => {
                                (globalThis as any).__memoryNativeQuit.allow();
                            });
                            releaseSucceeded = true;
                        } finally {
                            if (!releaseSucceeded) await application.close();
                        }
                    },
                },
                {
                    name: 'observe-real-normal-exit',
                    run: async () => {
                        const ended = await joinExit();
                        if (ended.code !== 0 || ended.signal !== null)
                            throw Error('Native exit abnormal: ' + JSON.stringify(ended));
                        await options.emit('native-actual-exit', ended);
                    },
                },
                { name: 'observe-all-descendant-exits', run: () => sampler.assertExited() },
                {
                    name: 'validate-final-product-shutdown',
                    run: async () => {
                        const receipt = JSON.parse(await fs.readFile(exitFile, 'utf8'));
                        const verdict = assertProductNativeShutdown(receipt.snapshot, {
                            captureExpected,
                            downloads: receipt.downloads,
                        });
                        await options.emit('native-will-quit', { ...receipt, verdict });
                    },
                },
            ],
            options.emit,
        );
        closed = true;
    };
    try {
        await sampler.sample();
        admit();
        if (
            child.spawnargs.some((arg) =>
                /(?:^|[\s"'])--(?:no-sandbox|disable-setuid-sandbox)(?:=|[\s"']|$)/.test(arg),
            )
        )
            throw Error('Private product native launch disabled the OS sandbox.');
        admit();
        const page = await application.firstWindow();
        admit();
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await application.evaluate(() => {
            const downloads = (globalThis as any).__memoryNativeDownloads;
            if (!downloads?.ready)
                throw Error('Private native download observer failed: ' + String(downloads?.error));
        });

        const errors: string[] = [];
        page.on('pageerror', (error) => {
            if (errors.length < 32) errors.push(error.message);
        });
        await page.waitForFunction(() =>
            Boolean(window.memoryProduct && window.memoryProductLedger),
        );
        admit();
        protocol = await page.context().newCDPSession(page);
        admit();
        const rendererProtocol = protocol;
        const workers = new Set<import('@playwright/test').Worker>();
        page.on('worker', (worker) => {
            workers.add(worker);
            worker.once('close', () => workers.delete(worker));
        });
        const snapshot = async () => {
            const result = await application.evaluate(() => {
                const probe = (globalThis as any).__memoryNativeQualification;
                if (!probe) throw Error('Native product probe unavailable.');
                return probe.snapshot();
            });
            captureExpected ||= Boolean(result.capture);
            return result;
        };
        await options.emit('actual-native-product', {
            version: metadata.version,
            process: application.process().pid,
            preferences: await application.evaluate(({ BrowserWindow }) => {
                const contents = BrowserWindow.getAllWindows()[0].webContents as unknown as {
                    getLastWebPreferences?: () => Record<string, unknown>;
                };
                if (typeof contents.getLastWebPreferences !== 'function')
                    throw Error('Actual Electron web preferences inspection unavailable.');
                return contents.getLastWebPreferences();
            }),
            sshProfile: profile,
            initial: await snapshot(),
        });
        const diskFull =
            process.platform === 'linux'
                ? await fs.lstat('/dev/full').catch((error: NodeJS.ErrnoException) => {
                      if (error.code === 'ENOENT') return undefined;
                      throw error;
                  })
                : undefined;
        const nativeFaultAvailable =
            options.observerProfile === 'results-tail-search' && diskFull?.isCharacterDevice();
        return {
            page,
            root,
            version: metadata.version,
            application,
            async reportDownload(extension: string, action: () => Promise<void>) {
                if (!['json', 'csv', 'md', 'txt'].includes(extension))
                    throw Error('Unknown native report format.');
                const file = path.join(downloads, 'report-' + cryptoRandomId() + '.' + extension);
                try {
                    await fs.lstat(file);
                    throw Error('Private native report output already exists.');
                } catch (error) {
                    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
                }
                await application.evaluate(
                    (_electron, file) =>
                        (globalThis as any).__memoryNativeQualification.prepareReport(file),
                    file,
                );
                await action();
                const bound = Date.now() + 10000;
                while (true) {
                    const status = await application.evaluate(() =>
                        (globalThis as any).__memoryNativeQualification.reportStatus(),
                    );
                    if (status?.invoked && (await snapshot()).capture?.owners.export === 0) break;
                    if (Date.now() >= bound)
                        throw Error('Actual native report export did not join.');
                    await new Promise((resolve) => setTimeout(resolve, 20));
                }
                const receipt = await application.evaluate(() =>
                    (globalThis as any).__memoryNativeQualification.finishReport(),
                );
                if (!receipt.invoked || receipt.file !== file)
                    throw Error('Native trusted destination was not invoked.');
                const stat = await fs.lstat(file);
                if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 128 * 1024 ** 2)
                    throw Error('Native report file is invalid/oversized.');
                const captured = await outputCustody?.capture(file);
                const bytes = captured?.data ?? (await fs.readFile(file));
                await options.emit('actual-native-results-file', {
                    ...receipt,
                    bytes: bytes.length,
                    sha256: captured?.sha256 ?? createHash('sha256').update(bytes).digest('hex'),
                    scope: 'Actual UI/IPC/native store/export writer; private deterministic trusted-main destination replaces only Save selection, not the report pipeline.',
                });
                return bytes;
            },
            async reportRefusal(action: () => Promise<void>) {
                const file = path.join(downloads, 'refused-' + cryptoRandomId() + '.json');
                const baseline = (await fs.readdir(downloads)).sort();
                if (
                    baseline.some((name) => name.startsWith('.diagnostic-hub-export-')) ||
                    (await snapshot()).capture?.owners.export !== 0
                )
                    throw Error('Native empty-report fixture requires an idle Save owner.');
                await application.evaluate(
                    (_e, file) =>
                        (globalThis as any).__memoryNativeQualification.prepareReport(file),
                    file,
                );
                const joined = () =>
                    expect
                        .poll(async () => (await snapshot()).capture?.owners.export, {
                            timeout: 10000,
                        })
                        .toBe(0);
                await keepCycleFailure(
                    async () => {
                        await action();
                        await joined();
                        const status = await application.evaluate(() =>
                            (globalThis as any).__memoryNativeQualification.reportStatus(),
                        );
                        if (!status?.invoked || status.file !== file || status.format !== 'json')
                            throw Error(
                                'Empty Results refusal never joined the trusted native Save selection.',
                            );
                        const current = (await fs.readdir(downloads)).sort();
                        if (JSON.stringify(current) !== JSON.stringify(baseline))
                            throw Error(
                                'Native empty Results export left output or temporary files.',
                            );
                    },
                    async () => {
                        await joined();
                        await application.evaluate(() =>
                            (globalThis as any).__memoryNativeQualification.finishReport(),
                        );
                    },
                );
                await options.emit('native-empty-report-refusal', {
                    trustedSave: true,
                    ownerJoined: true,
                    noOutputOrTemp: true,
                });
            },
            reportWriteFault: nativeFaultAvailable
                ? async (
                      mode: NativeSaveFaultMode,
                      ui: {
                          invoke(): Promise<void>;
                          cancel(): Promise<void>;
                          expectResult(): Promise<void>;
                      },
                  ) => {
                      admit();
                      const file = path.join(downloads, 'fault-' + cryptoRandomId() + '.json');
                      const baseline = (await fs.readdir(downloads)).sort();
                      const names = async () => (await fs.readdir(downloads)).sort();
                      const key = 'memory-native-results-owned-writer';
                      const helper = path.join(
                          sourceRoot,
                          'tests',
                          'fixtures',
                          'owned-results-export-gate.cjs',
                      );
                      if (baseline.some((name) => name.startsWith('.diagnostic-hub-export-')))
                          throw Error('Another native report temporary file has not retired.');
                      if ((await snapshot()).capture?.owners.export !== 0)
                          throw Error('Another native report still owns the capture store.');
                      await application.evaluate(
                          (_e, { file, key, dir, helper, mode }) => {
                              const q = (globalThis as any).__memoryNativeQualification;
                              const k = Symbol.for(key);
                              if (!q || (globalThis as any)[k])
                                  throw Error('Native fault adapter is busy.');
                              const builtin = (process as any).getBuiltinModule('module');
                              const load = builtin.createRequire(process.execPath);
                              const owner = load(helper).attachHeldWriter(
                                  load('original-fs'),
                                  dir,
                                  {
                                      injectEnospc: mode === 'enospc',
                                  },
                              );
                              try {
                                  q.prepareReport(file);
                                  (globalThis as any)[k] = owner;
                              } catch (error) {
                                  owner.restore();
                                  throw error;
                              }
                          },
                          { file, key, dir: downloads, helper, mode },
                      );
                      const witness = () =>
                          application.evaluate((_e, key) => {
                              const owner = (globalThis as any)[Symbol.for(key)];
                              const q = (globalThis as any).__memoryNativeQualification;
                              if (!owner || !q)
                                  throw Error('Native fault ownership witness missing.');
                              return {
                                  state: owner.state(),
                                  kernelError: owner.failure(),
                                  report: q.reportStatus(),
                              };
                          }, key);
                      const joined = () =>
                          expect
                              .poll(async () => (await snapshot()).capture?.owners.export, {
                                  timeout: 10000,
                              })
                              .toBe(0);
                      return runNativeSaveFault(mode, {
                          ...ui,
                          async waitHeld() {
                              await expect
                                  .poll(async () => (await witness()).state.entered, {
                                      timeout: 10000,
                                  })
                                  .toBe(true);
                              const observed = await witness();
                              if (
                                  !observed.report?.invoked ||
                                  observed.report.file !== file ||
                                  observed.report.format !== 'json' ||
                                  (await snapshot()).capture?.owners.export !== 1
                              )
                                  throw Error(
                                      'The trusted native Save and writer were not both admitted.',
                                  );
                              return observed.state;
                          },
                          async verifyHeldFiles() {
                              const current = await names();
                              const extra = current.filter((name) => !baseline.includes(name));
                              if (
                                  extra.length !== 1 ||
                                  current.length !== baseline.length + 1 ||
                                  !/^\.diagnostic-hub-export-[a-f0-9-]{36}\.tmp$/.test(extra[0])
                              )
                                  throw Error(
                                      'Native Save did not hold exactly one private temporary path.',
                                  );
                          },
                          release: () =>
                              application.evaluate(
                                  (_e, key) => (globalThis as any)[Symbol.for(key)].unblock(),
                                  key,
                              ),
                          async waitJoined() {
                              await joined();
                              const { state, kernelError } = await witness();
                              return { state, kernelError };
                          },
                          async verifyRetiredFiles() {
                              const current = await names();
                              if (JSON.stringify(current) !== JSON.stringify(baseline))
                                  throw Error(
                                      'Failed native Save left a destination or temporary file.',
                                  );
                          },
                          async restore() {
                              await application.evaluate((_e, key) => {
                                  const k = Symbol.for(key);
                                  (globalThis as any)[k].restore();
                                  delete (globalThis as any)[k];
                              }, key);
                              await joined();
                              await application.evaluate(() =>
                                  (globalThis as any).__memoryNativeQualification.finishReport(),
                              );
                          },
                      });
                  }
                : undefined,
            readFault: {
                realm: 'native-main' as const,
                quotaMessage: 'Private synthetic export read quota control.',
                async arm(action: 'hold' | 'quota') {
                    await application.evaluate(
                        (_electron, action) =>
                            (globalThis as any).__memoryNativeQualification.readFault.arm(action),
                        action,
                    );
                },
                async status() {
                    const value = await application.evaluate(() =>
                        (globalThis as any).__memoryNativeQualification.readFault.status(),
                    );
                    if (!value) throw Error('Native actual read fault absent.');
                    return { method: 'read' as const, ...value };
                },
                async release() {
                    await application.evaluate(() =>
                        (globalThis as any).__memoryNativeQualification.readFault.release(),
                    );
                },
                async clear() {
                    await application.evaluate(() =>
                        (globalThis as any).__memoryNativeQualification.readFault.clear(),
                    );
                },
                snapshot,
            },
            async consumeFailedDownloads() {
                return application.evaluate(() => {
                    const records = (globalThis as any).__memoryNativeDownloads.records as {
                        state: string;
                    }[];
                    if (records.some((row) => !['cancelled', 'interrupted'].includes(row.state)))
                        throw Error(
                            'Native failure export has a live or successful unexpected download.',
                        );
                    return records.splice(0);
                });
            },
            async visibility(hidden: boolean): Promise<AggregateWindowTransition> {
                const observe = () =>
                    application.evaluate(({ BrowserWindow }) => {
                        const windows = BrowserWindow.getAllWindows();
                        if (windows.length !== 1)
                            throw Error('Native actual window identity is ambiguous.');
                        const win = windows[0],
                            activity = (globalThis as any).__memoryProductActivity;
                        const contents = win.webContents as any;
                        if (
                            !activity ||
                            typeof activity.lease !== 'string' ||
                            typeof contents.getBackgroundThrottling !== 'function'
                        )
                            throw Error(
                                'Actual native activity/throttling observation unavailable.',
                            );
                        return {
                            windowId: win.id,
                            minimized: win.isMinimized(),
                            lease: activity.lease as string,
                            backgroundThrottling: contents.getBackgroundThrottling() as boolean,
                        };
                    });
                const before = await observe();
                await application.evaluate(({ BrowserWindow }, hidden) => {
                    const windows = BrowserWindow.getAllWindows();
                    if (windows.length !== 1)
                        throw Error('Native actual window identity is ambiguous.');
                    if (hidden) windows[0].minimize();
                    else windows[0].restore();
                }, hidden);
                await expect
                    .poll(async () => (await observe()).minimized, { timeout: 10000 })
                    .toBe(hidden);
                const after = await observe();
                if (after.windowId !== before.windowId)
                    throw Error('Native window identity changed during transition.');
                return {
                    kind: 'native',
                    requestedHidden: hidden,
                    windowId: after.windowId,
                    nativeWindowState: after.minimized ? 'minimized' : 'normal',
                    documentVisibility: await page.evaluate(() => document.visibilityState),
                    activityLeaseHeld: Boolean(after.lease),
                    leaseRetained: Boolean(before.lease) && before.lease === after.lease,
                    backgroundThrottling: after.backgroundThrottling,
                };
            },
            async download(format: string, action: () => Promise<void>) {
                const ordinal = await application.evaluate(
                    () => (globalThis as any).__memoryNativeDownloads.next as number,
                );
                await action();
                const deadline = Date.now() + 30000;
                let record:
                    | { name: string; file: string; state: string; receivedBytes: number }
                    | undefined;
                while (Date.now() < deadline) {
                    record = await application.evaluate(
                        (_electron, index) =>
                            (globalThis as any).__memoryNativeDownloads.records.find(
                                (row: { ordinal: number }) => row.ordinal === index,
                            ),
                        ordinal,
                    );
                    if (record && record.state !== 'started') break;
                    await new Promise((resolve) => setTimeout(resolve, 20));
                }
                if (!record || record.state !== 'completed') {
                    await options.emit('native-download-failure-context', {
                        observed: await application.evaluate(() => ({
                            records: (globalThis as any).__memoryNativeDownloads.records,
                            navigations: (globalThis as any).__memoryNativeDownloads.navigations,
                        })),
                        rendererErrors: [...errors],
                        exportStatus: await page
                            .getByRole('status', { name: 'Flow export status' })
                            .allTextContents(),
                    });
                    throw Error(
                        'Native download did not complete: ' + JSON.stringify(record ?? null),
                    );
                }
                if (!record.name.toLowerCase().endsWith('.' + format.toLowerCase()))
                    throw Error('Unexpected native download name.');
                const captured = await outputCustody?.capture(record.file, record.receivedBytes);
                const bytes = captured?.data ?? (await fs.readFile(record.file));
                if (bytes.length !== record.receivedBytes)
                    throw Error('Native download byte receipt mismatch.');
                await options.emit('actual-native-download', record);
                await application.evaluate((_electron, index) => {
                    const records = (globalThis as any).__memoryNativeDownloads.records as {
                        ordinal: number;
                        state: string;
                    }[];
                    const position = records.findIndex((row) => row.ordinal === index);
                    if (position < 0 || records[position].state !== 'completed')
                        throw Error(
                            'Native completed download receipt changed before consumption.',
                        );
                    records.splice(position, 1);
                }, ordinal);
                return bytes;
            },
            async retireVerifiedOutputs() {
                return outputCustody?.retire((result) =>
                    options.emit('native-test-output-receipt', result),
                );
            },
            snapshot,
            errors: () => [...errors],
            async joinDedicatedWorkers() {
                await Promise.all(
                    [...workers].map((worker) => worker.waitForEvent('close', { timeout: 10000 })),
                );
                if (workers.size) throw Error('Native dedicated worker close event missing.');
            },
            sampleProcessHistory: () => sampler.sample(),
            async sample(input?: { quiescent: boolean; forceGc: boolean }) {
                if (closed) return sampler.sample();
                if (input?.forceGc) {
                    await application.evaluate(() => {
                        if (typeof (globalThis as any).gc !== 'function')
                            throw Error('Native main forced GC unavailable.');
                        (globalThis as any).gc();
                    });
                    await rendererProtocol.send('HeapProfiler.collectGarbage');
                }
                const rows: ProcessSample[] = await sampler.sample();
                const memory = await application.evaluate(() => ({
                    pid: process.pid,
                    memory: process.memoryUsage(),
                }));
                const main = rows.find((row) => row.pid === memory.pid && row.state === 'running');
                if (!main) throw Error('Native main identity unavailable.');
                Object.assign(main, {
                    role: 'electron-main',
                    heapUsedBytes: memory.memory.heapUsed,
                    externalBytes: memory.memory.external,
                    arrayBuffersBytes: memory.memory.arrayBuffers,
                    unsupported: [],
                });
                const metrics = await application.evaluate(({ app }) => app.getAppMetrics());
                for (const metric of metrics) {
                    const row = rows.find(
                        (row) => row.pid === metric.pid && row.state === 'running',
                    );
                    if (row && row !== main) row.role = 'electron-' + metric.type;
                }
                const binding = await application.evaluate(({ BrowserWindow }) => {
                    const windows = BrowserWindow.getAllWindows();
                    if (windows.length !== 1)
                        throw Error(
                            'Native renderer allocation attribution requires exactly the actual host window.',
                        );
                    return {
                        pid: windows[0].webContents.getOSProcessId(),
                        webContentsId: windows[0].webContents.id,
                        url: windows[0].webContents.getURL(),
                    };
                });
                if (binding.url !== page.url())
                    throw Error('Native renderer attribution URL differs from the actual page.');
                const renderer = rows.find(
                    (row) => row.pid === binding.pid && row.state === 'running',
                );
                if (!renderer) throw Error('Actual native renderer PID/creation sample absent.');
                const allocation = await rendererProtocol.send('Runtime.getHeapUsage');
                Object.assign(renderer, {
                    role: 'electron-renderer',
                    heapUsedBytes: allocation.usedSize,
                    externalBytes: null,
                    arrayBuffersBytes: null,
                    unsupported: [
                        'Renderer external and Node ArrayBuffers split unavailable. CDP backingStorageSize is separately reported, never aliased.',
                    ],
                });
                await options.emit('native-renderer-allocation', {
                    binding,
                    ...allocation,
                    units: 'bytes',
                    scope: 'CDP backingStorageSize is distinct from Node ArrayBuffers; no fabricated split',
                });
                return rows;
            },
            async close() {
                if (closed) return;
                await closeNative();
            },
            async assertExited() {
                if (!closed) throw Error('Native cleanup not verified.');
                await sampler.assertExited();
            },
        };
    } catch (error) {
        try {
            await closeNative();
            await options.emit('native-startup-failure-cleanup', { verified: true });
        } catch (cleanupError) {
            await options.emit('native-startup-cleanup-failure', {
                original: String(error),
                cleanup: String(cleanupError),
                verified: false,
            });
            throw new AggregateError(
                [error, cleanupError],
                'Native startup failed; cleanup could not be verified.',
            );
        }
        throw error;
    }
}
