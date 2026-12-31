import { checkProductCensus } from './shipping-census.mjs';
import assert from 'node:assert/strict';
import { ownerCounts, boundedControls } from './shipping-sensitivity.mjs';
import { validateProcessSample } from './memory-assessment.mjs';
import { shippingLane } from './shipping-workload.mjs';
import { count, hash, validateTarget, zero } from './shipping-operations.mjs';

export function checkRenderer(value, native, initial, reloaded = false) {
    const { owners, retained, custody, runner, serial, resources, locks, controlsClosed } = value;
    zero(owners, [
        'producer',
        'channel',
        'writer',
        'reader',
        'pin',
        'export',
        'ack',
        'rpc',
        'httpReader',
        'queuedInput',
        'cleanup',
    ]);
    const { pages, ...rest } = custody;
    count(pages, 1);
    zero(rest, [
        'arming',
        'armAttempts',
        'hostLeases',
        'retirementContinuations',
        'clockSuspensions',
        'consoleSuspensions',
        'pendingClockSamples',
    ]);
    assert.deepEqual(runner, { busy: false, cleanupPending: false });
    count(serial.opens, reloaded ? 0 : 1);
    assert.deepEqual(serial, {
        opens: serial.opens,
        closes: serial.opens,
        readerActive: false,
        writerActive: false,
        pumping: false,
        remaining: 0,
        promptPending: false,
        heldWrite: false,
        heldOpen: false,
        isOwned: false,
    });
    assert.deepEqual(locks, native ? null : { held: 0, pending: 0 });
    assert.equal(controlsClosed, true);
    const { listeners, mounted, transient, replaced, uncertainties } = resources;
    assert.deepEqual(transient, {});
    assert.deepEqual(replaced, []);
    assert.deepEqual(uncertainties, []);
    const stable = (row) =>
        Object.fromEntries(
            Object.entries(row).filter(
                ([k]) => !['connected', 'detached'].includes(k) && !k.startsWith('canvas-'),
            ),
        );
    assert.equal(mounted['idb-connection'] ?? 0, native ? 0 : 1);
    assert.equal(mounted['mutation-observer'], 1);
    assert.equal(mounted.interval, 1);
    count(mounted['resize-observer'], 1);
    for (const n of Object.values({ ...listeners, ...mounted })) count(n);
    count(listeners.connected, 1);
    for (const key of ['window/pagehide/false', 'document/visibilitychange/false'])
        count(listeners[key], 1);
    // DOM nodes, including detached weak references, are retained in the cache census.
    // Non-node listeners and mounted services cannot grow after the initial settled page.
    if (initial) {
        assert.deepEqual(stable(mounted), stable(initial.mounted));
        assert.deepEqual(stable(listeners), stable(initial.listeners));
    }
    const kinds = new Set();
    for (const r of retained) {
        kinds.add(r.kind);
        const d = r.details;
        if (r.kind === 'gateway') zero(d, ['listeners', 'heartbeat']);
        if (r.kind === 'serial') assert.equal(d.queuedBytes, 0);
        if (r.kind === 'runner')
            assert.deepEqual(d, { controller: 0, sshCleanup: false, retryPending: false });
        if (r.kind === 'repository') assert.equal(d.releasingBarrierRetained, 0);
        if (r.kind === 'activity-release') zero(d);
    }
    for (const kind of [
        'serial',
        'runner',
        'activity-release',
        native ? 'native-repository' : 'repository',
    ])
        assert.ok(kinds.has(kind), 'Missing observed ' + kind);
    return resources;
}
export function checkService(value, binding) {
    const { mode } = binding;
    if (shippingLane(binding.kind) === 'desktop') {
        validateTarget(value.target);
        const n = value.native;
        assert.equal(n.sshHasResources, false);
        assert.equal(n.ssh.connected, false);
        assert.equal(n.ssh.collecting, false);
        assert.deepEqual(n.ssh.connections, []);
        assert.deepEqual(n.ssh.terminals, []);
        assert.equal(n.ssh.terminal, null);
        for (const k of ['pendingOperations', 'independentExecution', 'consoleActor', 'clockRead'])
            assert.equal(n.ssh[k], 0);
        zero(n.ssh.streams, ['currentStates', 'producers']);
        zero(n.ssh.execSlots, ['active', 'queued']);
        zero(n.capture.owners, ['writer', 'reader', 'pin', 'export']);
        assert.deepEqual(n.capture.services, {
            rpcTimer: true,
            storeOpen: true,
            catalogOpen: true,
        });
        assert.equal(n.consoleHasResources, false);
        const { closed, writer, transition, ...consoleOwners } = n.console;
        zero(consoleOwners, ['references', 'pins', 'readers', 'requests', 'exports']);
        assert.equal(writer, false);
        assert.equal(transition, false);
        zero(n.main.owners);
        assert.equal(n.main.quitPhase, 'idle');
        assert.equal(n.controlledRead, null);
        assert.equal(n.exportState, 'idle');
        assert.equal(n.ingressState, 'idle');
        assert.deepEqual(n.activity, { lease: false, suspended: false });
        return;
    }
    const { observed, product, target } = value.gateway;
    assert.equal(value.gateway.activeSessions, 0);
    assert.deepEqual(observed.socketCensus, value.gateway.baselineSockets);
    validateTarget(target);
    assert.equal(observed.forcedGcAcknowledged, mode === 'forced');
    count(observed.socketCensus.count, 1);
    assert.match(observed.socketCensus.sha256, hash);
    const { connectionAttempts, cancelledAttemptCache, ...state } = product;
    count(connectionAttempts, 0, 128);
    count(cancelledAttemptCache, 0, 128);
    assert.deepEqual(state, {
        stopping: false,
        serverListening: true,
        cleanupTimers: 1,
        requestTasks: 0,
        httpSockets: 0,
        httpResponses: 0,
        httpBodyReaders: 0,
        pendingConnections: 0,
        sessions: 0,
        inFlight: 0,
        ownedSessions: 0,
        retiringSessions: 0,
        sessionOwners: [],
        allSessionOwners: [],
    });
}
export function checkQuiescence(q, row, binding, initial) {
    const { kind, mode, host } = binding;
    const native = !!host.desktop;
    const forced = mode === 'forced';
    const engine = kind === 'gateway' ? 'chromium' : kind;
    checkProductCensus(q.census, binding, row.processes);
    const facts = checkRenderer(q.owners, native, initial);
    boundedControls(ownerCounts(q.owners, q.service.native));
    checkService(q.service, binding);
    assert.deepEqual(q.collection, {
        engine,
        mode,
        pageAcknowledged: forced,
        ...(native ? { mainPid: host.desktop.runtime.pid, mainCollection: forced } : {}),
    });
    count(q.disk.usageBytes, 0, 64 * 1024 ** 2);
    assert.equal(row.diskBytes, q.disk.usageBytes);
    if (native || engine === 'webkit') {
        count(q.disk.profileFiles, 1, 20000);
        count(q.disk.usageBytes, 1, 64 * 1024 ** 2);
        assert.equal(q.disk.precision, 'private user profile, logical file bytes');
        if (engine === 'webkit') {
            count(q.disk.databases, 1);
            count(q.disk.origin.usageBytes, 1);
        }
    } else
        assert.equal(
            q.disk.precision,
            'browser origin estimate, includes intentional caches; not exact physical allocation',
        );
    if (native) {
        const p = row.processes.find((v) => v.role === 'electron-main');
        assert.equal(q.electron.pid, p.pid);
        assert.equal(p.arrayBuffersBytes, null);
        for (const record of [q.electron.before, q.electron.after]) {
            assert.equal(record.arrayBuffers, 0);
            for (const field of ['heapUsed', 'external', 'rss', 'heapTotal'])
                count(record[field], 1);
        }
        assert.equal(p.externalBytes, q.electron.after.external);
        assert.equal(p.heapUsedBytes, q.electron.after.heapUsed);
    } else {
        const sample = row.processes.find((x) => x.role === 'gateway');
        const memory = q.service.gateway.observed.memory;
        for (const metric of ['heapUsed', 'external', 'arrayBuffers'])
            assert.equal(sample[metric + 'Bytes'], memory[metric]);
    }
    if (native || engine === 'chromium') {
        const renderers = row.processes.filter((p) => p.role === 'renderer');
        assert.equal(renderers.length, 1);
        count(q.rendererHeap.usedSize, 1);
        count(q.rendererHeap.totalSize, q.rendererHeap.usedSize);
        count(q.rendererHeap.backingStorageSize);
        assert.equal(renderers[0].heapUsedBytes, q.rendererHeap.usedSize);
    }
    return facts;
}
const pair = (p) => String(p.pid) + '/' + p.created;
function terminated(trace, expected, sampled) {
    const { roots, history, samples, first, last, maxGap } = trace;
    assert.equal(sampled, trace.sampled);
    count(samples, 2);
    assert.ok(first > 0 && last >= first && maxGap > 0 && maxGap <= last - first);
    if (sampled)
        assert.ok(samples >= Math.floor((last - first) / 310), 'Missing 250ms sampling intervals');
    assert.ok(history.length >= roots.length && roots.length > 0);
    assert.equal(new Set(history.map(pair)).size, history.length);
    for (const p of history) {
        count(p.pid, 2);
        assert.ok(typeof p.created === 'string' && p.created.length);
        assert.equal(p.state, 'terminated');
        if (p.peakRssBytes !== null) count(p.peakRssBytes);
    }
    for (const pid of roots) assert.ok(history.some((p) => p.pid === pid));
    for (const image of expected) {
        const entry = history.find((p) => pair(p) === pair(image));
        assert.ok(entry, 'Missing retired process ' + image.role);
        count(entry.peakRssBytes, 1);
    }
}
function closed(result, binding, images) {
    assert.deepEqual(result.exit, [0, null]);
    if (binding.kind === 'linux-appimage') {
        const { appDir, loaded, removedBy, absent } = result.extraction;
        assert.match(
            appDir,
            /^\/tmp\/hub-soak-[A-Za-z0-9]{6}\/ai-[A-Za-z0-9]{6}\/appimage_extracted_[0-9a-f]{32}$/,
        );
        if (images.length) assert.equal(appDir, binding.host.desktop.runtime.appDir);
        assert.deepEqual(loaded, binding.host.desktop.loaded);
        assert.ok(['runtime', 'private-launch-owner'].includes(removedBy));
        assert.equal(absent, true);
    } else assert.equal(result.extraction, undefined);
    assert.equal(result.workers.retired, result.workers.observed);
    checkRenderer(result.owners, !!binding.host.desktop, undefined, images.length === 0);
    checkService(result.service, binding);
    terminated(result.processes, images, binding.observer === '250ms');
}
export function checkShutdown(sd, binding, processes, auxiliary) {
    const { released, joined, profileRemoved } = sd;
    assert.deepEqual(joined, { settledFailures: 0 });
    assert.equal(profileRemoved, true);
    count(sd.observedMs, 1);
    const { images, host, observer } = binding;
    const sampled = observer === '250ms';
    const main = images.filter((p) => !['controller-target', 'gateway'].includes(p.role));
    closed(released.closed, binding, main);
    for (const entry of auxiliary) closed(entry, binding, []);
    if (host.desktop) {
        validateTarget(released.targetExit);
        assert.deepEqual(released.targetExit, released.closed.service.target);
        assert.ok(!released.gatewayExit && !released.gatewayProcesses);
    } else {
        const { gatewayExit, gatewayProcesses } = released;
        assert.equal(gatewayExit.normalGatewayExit, true);
        assert.equal(gatewayExit.sshFixtureClosed, true);
        assert.equal(gatewayExit.inspectorExit.wasClean, true);
        assert.ok([1000, 1005].includes(gatewayExit.inspectorExit.code));
        terminated(
            gatewayProcesses,
            images.filter((i) => i.role === 'gateway'),
            sampled,
        );
    }
    // In observer-disabled runs the supervisor inventories the worker at launch and
    // samples the tree again only when the child announces shutdown. The worker
    // still measures the exact population at every quiescent checkpoint.
    terminated(
        processes,
        sampled ? images : images.filter((i) => i.role === 'controller-target'),
        sampled,
    );
    assert.deepEqual(
        processes.roots,
        images.filter((i) => i.role === 'controller-target').map((i) => i.pid),
    );
}
export function checkFootprint(samples) {
    for (const sample of samples) {
        validateProcessSample(sample);
        if (sample.role === 'renderer' && sample.heapUsedBytes !== null)
            count(sample.heapUsedBytes, 1);
    }
}
