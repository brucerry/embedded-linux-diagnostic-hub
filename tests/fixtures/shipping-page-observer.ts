import { shippingControls } from './shipping-controls';
import { observeRetirement, retirementState, assertRetired } from './shipping-runner-retirement';
/** Private Playwright init script. Executed only in isolated test profiles. Read the live
 * production React owners. Do not load a second App or replace any bytes of the shipped assets.
 * The serial adapter and held/quota repository controls are the existing synthetic test devices.
 */
import { installProductSerial } from './memory-product-serial';
import { installBrowserResourceLedger } from './memory-product-browser-ledger';
import {
    productInstances,
    trackProduct,
    productFaults,
    productOwnership,
    type ProductKind,
} from './memory-product-registry';
import {
    trackProductPageRefs,
    beginStockPageRetirement,
    assertStockPageRetired,
    readProductPageCustody,
    readProductPageRefs,
} from './memory-product-page-refs';
import { captureVerifier, type CaptureRepository } from '../../shared/capture-store';
import type { SerialSession } from '../../src/features/serial/session';
import type { FlowRunner } from '../../src/features/automation/runner';

function install() {
    if (Object.hasOwn(window, 'memoryProduct') || Object.hasOwn(window, 'memoryProductLedger'))
        throw Error('Duplicate renderer observer.');
    const serial = installProductSerial();
    const controls = shippingControls(() => repository());
    const ledger = (window.memoryProductLedger = installBrowserResourceLedger(globalThis));
    const observed = new WeakSet<object>();
    const latest = <T>(kind: ProductKind) => {
        const value = productInstances(kind).at(-1)?.value;
        if (!value) throw Error('Missing real product owner: ' + kind);
        return value as T;
    };
    const register = (kind: ProductKind, value: any, methods: string[]) => {
        if (
            !value ||
            typeof value !== 'object' ||
            methods.some((k) => typeof value[k] !== 'function')
        )
            throw Error('Unsupported shipping observer boundary: ' + kind);
        if (!observed.has(value)) {
            observed.add(value);
            trackProduct(
                kind,
                value,
                () => new DOMException('Isolated quota control.', 'QuotaExceededError'),
            );
        }
    };
    const native = () => Boolean(window.diagnosticHub);
    let held: ReturnType<typeof observeRetirement> | undefined;
    let retiringPage: ReturnType<typeof trackProductPageRefs> | undefined;
    let remountRequested = false;
    const retired = new WeakSet<FlowRunner>();
    let Gateway: typeof import('../../src/services/GatewayClient').GatewayClient | undefined;
    function snapshot(requireFlow = true) {
        const element = document.getElementById('root') as any;
        if (!element) throw Error('Missing application root');
        const keys = Object.keys(element).filter((k) => k.startsWith('__reactContainer$'));
        if (keys.length !== 1) throw Error('No unique mounted production renderer.');
        const root = element[keys[0]].stateNode.current;
        let runner: FlowRunner | undefined;
        let page: ReturnType<typeof trackProductPageRefs> | undefined;
        let flow = 0,
            app = 0,
            repositories = 0,
            appHooks: any[] = [];
        const seen = new Set();
        function visit(fiber: any) {
            if (!fiber || seen.has(fiber)) return;
            if (seen.size > 24000) throw Error('Unbounded React tree.');
            seen.add(fiber);
            // React renders memo(SerialResults) as a SimpleMemoComponent (15).
            // Its real capture store lives on that fiber, alongside ordinary function components (0).
            if (fiber.tag === 0 || fiber.tag === 15) {
                const props = fiber.memoizedProps ?? {};
                const hooks = [];
                for (let h = fiber.memoizedState; h; h = h.next) {
                    if (hooks.length > 200) throw Error('Unbounded hook list');
                    hooks.push(h);
                }
                const states = hooks.map((h) => h.memoizedState);
                const ref = (index: number) => {
                    const obj = states[index];
                    if (!obj || !Object.hasOwn(obj, 'current'))
                        throw Error('Missing ref at ' + index);
                    return obj;
                };
                if (states[0]?.current?.setAutomationInputConsumer) {
                    app++;
                    appHooks = hooks;
                    register('serial', ref(0).current, [
                        'subscribe',
                        'setAutomationInputConsumer',
                        'close',
                    ]);
                    for (const x of states)
                        if (x?.openTerminal && x?.request && x?.disconnect) {
                            register('gateway', x, ['request', 'disconnect', 'openTerminal']);
                            Gateway = x.constructor;
                        }
                }
                if (props.clockAdmission && props.serial && Object.hasOwn(props, 'onSerial')) {
                    flow++;
                    runner = ref(75).current;
                    register('runner', runner, ['start', 'cancel', 'interrupt', 'retryCleanup']);
                    register('activity-release', ref(17).current, ['create', 'retryFailures']);
                    page = trackProductPageRefs(
                        ref(56),
                        ref(37),
                        {
                            arming: ref(38),
                            armAttempt: ref(39),
                            cleanupActivity: ref(15),
                            cleanupActivityRetirement: ref(16),
                            cleanupClock: ref(19),
                            cleanupConsoleResults: ref(60),
                            pendingClockSamples: ref(21),
                        },
                        ref(17).current,
                    );
                }
                if (
                    'running' in props &&
                    'headerOffset' in props &&
                    states[0]?.page &&
                    states[0]?.begin
                ) {
                    register(native() ? 'native-repository' : 'repository', states[0], [
                        'begin',
                        'append',
                        'seal',
                        'record',
                        'page',
                        'read',
                        'delete',
                    ]);
                    repositories++;
                }
            }
            visit(fiber.child);
            visit(fiber.sibling);
        }
        visit(root);
        if (app !== 1 || flow > 1 || (requireFlow && flow !== 1))
            throw Error('Expected current stock App and Automation page: ' + [app, flow].join('/'));
        return { appHooks, repositories, flow, runner, page };
    }
    function mounted() {
        const current = snapshot();
        if (!current.page || !current.runner || retired.has(current.runner))
            throw Error('Missing or previously retired Automation runner.');
        return { ...current, runner: current.runner, page: current.page };
    }
    const repository = () =>
        latest<CaptureRepository>(native() ? 'native-repository' : 'repository');
    async function openCaptureRepository() {
        return repository();
    }
    const api = {
        serial,
        faults: productFaults,
        bind() {
            if (held) throw Error('Automation remount has not been verified.');
            const { repositories } = mounted();
            if (!repositories) throw Error('Real repository is not mounted.');
            return {
                repositories,
                backend: native() ? 'native' : 'indexeddb',
                page: readProductPageCustody(),
                owners: productOwnership(),
            };
        },
        bindGateway() {
            snapshot();
            const gateway = latest<any>('gateway');
            if (!Gateway || gateway.constructor !== Gateway || !gateway.automationConnection())
                throw Error('No stock connected GatewayClient.');
            return true;
        },
        async stockCollection(input: any) {
            if (
                !Gateway ||
                !/^https:\/\/127\.0\.0\.1:\d+$/.test(input.url) ||
                input.options.host !== '127.0.0.1'
            )
                throw Error('Missing stock loopback client.');
            const client = new Gateway({ url: input.url, token: input.token });
            register('gateway', client, ['connect', 'collect', 'disconnect']);
            try {
                const fingerprint = await client.discover(input.options);
                if (fingerprint !== input.options.expectedFingerprint)
                    throw Error('Fingerprint mismatch.');
                await client.connect(input.options);
                const result = await client.collect();
                if (result.schemaVersion !== 1 || result.mode !== 'ssh' || !result.results.length)
                    throw Error('Actual snapshot missing.');
                return Promise.all(
                    result.results.map(async (row) => {
                        const digest = async (value: string) =>
                            [
                                ...new Uint8Array(
                                    await crypto.subtle.digest(
                                        'SHA-256',
                                        new TextEncoder().encode(value),
                                    ),
                                ),
                            ]
                                .map((x) => x.toString(16).padStart(2, '0'))
                                .join('');
                        return {
                            id: row.id,
                            status: row.status,
                            exitCode: row.exitCode,
                            stdoutSHA256: await digest(row.stdout),
                            stderrSHA256: await digest(row.stderr),
                        };
                    }),
                );
            } finally {
                await client.disconnect();
                if (client.automationConnection())
                    throw Error('Stock collection retained its session.');
            }
        },
        async closeSerial() {
            await latest<SerialSession>('serial').close(true);
        },
        serialStatus() {
            const s = latest<SerialSession>('serial');
            return { ...s.current, isOwned: s.isOwned };
        },
        runnerState() {
            if (held) return retirementState(held);
            const { runner: r } = mounted();
            return { busy: r.busy, cleanupPending: r.cleanupPending };
        },
        ownership() {
            snapshot(false);
            return productOwnership();
        },
        pageRefs: readProductPageRefs,
        ledger() {
            return ledger.snapshot();
        },
        // Exercise the actual React AutomationPage unmount, including its cleanup effect.
        // Only change the application's own 'automationSeen' state, never unhook a resource.
        async unmount(phase: 'serial' | 'viewer' = 'viewer') {
            const { appHooks, runner, page } = mounted();
            const hook = appHooks[2];
            if (hook.memoizedState !== true || typeof hook.queue?.dispatch !== 'function' || held)
                throw Error('Automation state is not mounted');
            held = observeRetirement(runner, phase);
            retiringPage = page;
            const settlePage = beginStockPageRetirement(page);
            retired.add(runner);
            hook.queue.dispatch(false);
            // The device session lives in App above AutomationPage. Exercise its real pagehide handler too.
            window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false }));
            const deadline = performance.now() + 15000;
            while (performance.now() < deadline) {
                const { busy, cleanupPending } = retirementState(held);
                if (!busy && !cleanupPending && snapshot(false).flow === 0 && settlePage()) return;
                await new Promise<void>((resolve) => setTimeout(resolve, 16));
            }
            throw Error('Stock Page or runner did not retire after React unmount.');
        },
        mount() {
            const { flow, appHooks } = snapshot(false);
            const hook = appHooks[2];
            if (flow !== 0 || hook.memoizedState !== false || !held || remountRequested)
                throw Error('Automation still mounted or remount already requested.');
            assertRetired(held);
            if (!retiringPage) throw Error('Missing retiring Page.');
            assertStockPageRetired(retiringPage);
            remountRequested = true;
            hook.queue.dispatch(true);
        },
        verifyRemount() {
            if (!held || !remountRequested) throw Error('Automation remount was not requested.');
            assertRetired(held);
            if (!retiringPage) throw Error('Missing retiring Page.');
            assertStockPageRetired(retiringPage);
            mounted();
            remountRequested = false;
            held = undefined;
            retiringPage = undefined;
            return true;
        },

        async abortActualVersionChange() {
            const store = latest<any>('repository');
            const db: IDBDatabase | undefined = store.db;
            if (!(db instanceof IDBDatabase) || store.closed)
                throw Error(
                    'Actual open product IndexedDB connection unavailable for versionchange.',
                );
            const before = { name: db.name, version: db.version };
            let versionchange: { oldVersion: number; newVersion: number | null } | undefined;
            db.addEventListener(
                'versionchange',
                (event) => {
                    versionchange = { oldVersion: event.oldVersion, newVersion: event.newVersion };
                },
                { once: true },
            );
            const upgrade = await new Promise<{ oldVersion: number; newVersion: number | null }>(
                (resolve, reject) => {
                    const request = indexedDB.open(db.name, db.version + 1);
                    let entered: { oldVersion: number; newVersion: number | null } | undefined;
                    request.onupgradeneeded = (event) => {
                        entered = { oldVersion: event.oldVersion, newVersion: event.newVersion };
                        request.transaction!.abort();
                    };
                    request.onerror = () => {
                        if (request.error?.name === 'AbortError' && entered) resolve(entered);
                        else reject(request.error ?? Error('Versionchange abort did not occur.'));
                    };
                    request.onsuccess = () => {
                        request.result.close();
                        reject(Error('Private upgrade committed unexpectedly.'));
                    };
                },
            );
            await store.releasing;
            if (!versionchange || !store.closed || store.leases.size || store.reserving)
                throw Error('Actual versionchange owner release was not acknowledged.');
            return {
                before,
                versionchange,
                abortedUpgrade: upgrade,
                storeClosed: store.closed,
                scope: 'Real upgrade transaction deliberately aborted; original schema/data must be verified after actual realm reload.',
            };
        },
        async catalog() {
            const repository = await openCaptureRepository();
            let after: number | undefined;
            const records = [];
            do {
                const page = await repository.page(after);
                records.push(
                    ...page.records.map((c) => ({
                        id: c.id,
                        sequence: c.sequence,
                        state: c.state,
                        committedBytes: c.committedBytes,
                        observedBytes: c.observedBytes,
                        command: c.header.command,
                        transport: c.header.transport,
                        name: c.header.name,
                        runId: c.header.runId,
                        failure: c.failure,
                    })),
                );
                after = page.next ?? undefined;
                if (records.length > 500) throw Error('Qualification catalog bound exceeded.');
            } while (after !== undefined);
            return records;
        },
        async clear() {
            const repository = await openCaptureRepository();
            for (const record of await api.catalog()) await repository.delete(record.id);
        },
        async deleteCaptures(ids: string[]) {
            if (ids.length > 500 || new Set(ids).size !== ids.length)
                throw Error('Invalid private product deletion membership.');
            const actual = new Set((await api.catalog()).map((row) => row.id));
            if (ids.some((id) => !actual.has(id)))
                throw Error('Private product deletion contains an unknown capture.');
            const repository = await openCaptureRepository();
            for (const id of ids) await repository.delete(id);
        },
        async storageUsage() {
            const estimate = await navigator.storage.estimate();
            return {
                usageBytes: typeof estimate.usage === 'number' ? estimate.usage : null,
                quotaBytes: typeof estimate.quota === 'number' ? estimate.quota : null,
                precision:
                    'browser origin estimate, includes intentional caches; not exact physical allocation',
            };
        },
        async readSummary(id: string) {
            const repository = await openCaptureRepository();
            let bytes = 0,
                frames = 0;
            const streamBytes = { stdout: 0, stderr: 0, serial: 0 };
            const streamSamples: Record<string, number[]> = { stdout: [], stderr: [], serial: [] };
            let verifier: ReturnType<typeof captureVerifier> | undefined;
            for await (const item of repository.read(id))
                if (item.type === 'metadata') verifier = captureVerifier(item.capture);
                else {
                    if (!verifier)
                        throw Error('Raw product read returned a frame before metadata.');
                    verifier.append(item.frame);
                    bytes += item.frame.bytes.length;
                    streamBytes[item.frame.stream] += item.frame.bytes.length;
                    for (const value of item.frame.bytes)
                        if (streamSamples[item.frame.stream].length < 32)
                            streamSamples[item.frame.stream].push(value);
                        else break;
                    frames++;
                }
            if (!verifier) throw Error('Raw product read omitted metadata.');
            verifier.finish();
            return {
                bytes,
                frames,
                streamBytes,
                streamSamples,
                crcAndBoundariesVerified: true,
                outcome: await repository.result?.(id),
            };
        },
        async closeRepository() {
            await (await openCaptureRepository()).close();
        },
    };
    Object.defineProperty(window, 'shippingControls', { value: controls });
    Object.defineProperty(window, 'memoryProduct', { value: api });
}
if (window.top === window) install();
