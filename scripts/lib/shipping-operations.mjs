import assert from 'node:assert/strict';
import { digest } from './shipping-assessment.mjs';
import { primaryBytes, largeBytes, shippingLane, planShippingCycle } from './shipping-workload.mjs';

export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const hash = /^[0-9a-f]{64}$/;
export function count(n, min = 0, max = Number.MAX_SAFE_INTEGER) {
    assert.ok(
        Number.isSafeInteger(n) && n >= min && n <= max,
        'Invalid measured count ' + n + ' in [' + min + ', ' + max + ']',
    );
}
export function zero(values, required = []) {
    for (const key of required) assert.equal(values[key], 0, 'Missing or unsettled ' + key);
    assert.ok(Object.keys(values).length > 0);
    for (const [name, n] of Object.entries(values)) assert.equal(n, 0, 'Unsettled ' + name);
}
export function validateTarget(target) {
    zero(target.owners, [
        'clients',
        'channels',
        'pumps',
        'pendingOpen',
        'pendingWriteCallbacks',
        'delays',
        'outputGates',
    ]);
    const { totals, cache } = target;
    for (const value of Object.values(totals)) count(value);
    count(totals.openedChannels);
    assert.equal(totals.openedChannels, totals.closedChannels);
    assert.equal(cache.programLimit, 64);
    assert.equal(cache.eventLimit, 256);
    count(cache.programs, 0, cache.programLimit);
    count(cache.events, 0, cache.eventLimit);
    count(cache.droppedEvents);
}
function captureProof(work, anchor, captures) {
    const { plan, accounting: a, first, rearm, retained, delivery: d } = work;
    assert.ok(a.captures.length >= 2 && a.captures.length <= 500);
    let committed = 0,
        observed = 0;
    const unknown = [];
    const members = new Map();
    for (const row of a.captures) {
        assert.match(row.id, uuid);
        assert.match(row.runId, uuid);
        assert.ok(!captures.has(row.id), 'A capture was reused across cycles');
        captures.add(row.id);
        members.set(row.id, row);
        count(row.sequence, 1);
        count(row.committedBytes);
        committed += row.committedBytes;
        if (row.observedBytes === null) unknown.push(row.id);
        else {
            count(row.observedBytes, row.committedBytes);
            observed += row.observedBytes;
        }
    }
    assert.equal(a.createdRecords, members.size);
    assert.equal(a.committedBytes, committed);
    assert.equal(a.knownObservedSubtotal, observed);
    assert.equal(a.observedBytes, unknown.length ? null : observed);
    assert.deepEqual(a.unknownObservedCaptureIds, unknown);
    const command = 'product-qualification-' + plan.serialId;
    for (const [r, bytes] of [
        [first, plan.payloadBytes + 17],
        [rearm, 81],
    ]) {
        const record = members.get(r.id);
        assert.equal(record.command, command);
        assert.equal(record.transport, 'serial');
        assert.equal(record.state, 'complete');
        assert.equal(record.failure, null);
        assert.equal(record.committedBytes, bytes);
        assert.equal(record.observedBytes, bytes);
        assert.equal(r.verified, true);
        assert.equal(r.bytes, bytes);
        assert.equal(r.completion, 'prompt-observed');
    }
    assert.ok(members.get(first.id).sequence < members.get(rearm.id).sequence);
    assert.equal(d.chunks, plan.payloadBytes / 16384 + 1);
    assert.equal(d.produced, first.bytes);
    assert.equal(d.delayedChunks, d.chunks);
    count(d.pulls, d.chunks);
    count(first.frames, 1);
    assert.ok(Number.isFinite(d.elapsedMs) && d.elapsedMs > 0);
    if (plan.payloadBytes === largeBytes) assert.ok(d.elapsedMs >= 0.5 * d.delayedChunks);
    assert.equal(work.anchor, anchor.id);
    const expected = [
        anchor,
        ...(plan.diskRecords >= 2 ? [members.get(rearm.id)] : []),
        ...(plan.diskRecords === 3 ? [members.get(first.id)] : []),
    ];
    const ordered = (rows) => [...rows].sort((a, b) => a.sequence - b.sequence);
    assert.deepEqual(ordered(retained), ordered(expected));
    assert.equal(
        retained.reduce((n, r) => n + r.committedBytes, 0),
        plan.diskBytes,
    );
    return members;
}
function faults(work, members) {
    if (!work.plan.faults) {
        assert.deepEqual(work.operations, []);
        return;
    }
    const command = 'product-qualification-' + work.plan.serialId + '-';
    const suffixes = [...members.values()]
        .filter((r) => r.command.startsWith(command))
        .map((r) => r.command.slice(command.length))
        .sort();
    assert.deepEqual(suffixes, [
        'cancel-append',
        'cancel-outcome',
        'cancel-seal',
        'cancel-start',
        'quota-append',
    ]);
    const fault = [...members.values()].find((r) => r.command === command + 'quota-append');
    assert.equal(fault.failure.code, 'quota');
    assert.equal(fault.state, 'incomplete');
    assert.equal(work.operations.length, 6);
    assert.deepEqual(
        work.operations.slice(0, 4),
        ['begin', 'append', 'seal', 'record'].map((method) => ({
            method,
            entered: true,
            busy: true,
            joined: true,
        })),
    );
    for (const [index, method] of ['begin', 'append'].entries()) {
        const q = work.operations[index + 4];
        assert.equal(q.method, method);
        assert.equal(q.quota, true);
        count(q.before);
        count(q.after);
        if (method === 'begin') assert.equal(q.before, q.after);
        else assert.ok(q.after > q.before);
    }
}

const lifecycleCases = {
    'pending-open': { opens: 1, closes: 1, noEarlyClose: true, noCommandBytes: true },
    'held-write-cancel': {
        joinedHeldWrite: true,
        rearmBlockedWhileHeld: true,
        actualPortClosed: true,
        automaticCloseJoined: true,
    },
    timeout: { configuredTimeoutSeconds: 1, actualPortClosed: true },
    'owner-loss': { generationChanged: true, actualPortClosed: true },
    'stale-generation': {
        noQueuedBytes: true,
        noQueuedCapture: true,
        generationChanged: true,
        runnerDisarmed: true,
    },
    'repeat-delay': {
        committedFlows: 2,
        repeatDelaySeconds: 1,
        noOverlap: true,
        actualPortClosed: true,
    },
    'page-navigation': { continuedWhileHidden: true, actualPortClosed: true },
    'unmount-remount': { actualReactUnmount: true, oldPortClosed: true, actualReactRemount: true },
};
function lifecycle(name, rows, members) {
    assert.equal(rows.length, 1);
    assert.equal(rows[0].scenario, name);
    const { proof } = rows[0];
    for (const [key, value] of Object.entries(lifecycleCases[name]))
        assert.equal(proof[key], value, key);
    if (['repeat-delay', 'pending-open'].includes(name)) return;
    const capture = members.get(proof.captureId);
    assert.ok(capture);
    assert.equal(capture.transport, 'serial');
    assert.equal(proof.state, 'complete');
    assert.equal(proof.crcAndBoundariesVerified, true);
    assert.equal(proof.bytes, capture.committedBytes);
    assert.equal(proof.observedBytes, proof.bytes);
    const finished = ['page-navigation', 'stale-generation'].includes(name);
    assert.equal(
        proof.completion,
        finished ? 'prompt-observed' : name === 'timeout' ? 'timeout' : 'cancelled',
    );
    assert.equal(proof.exitCode, null);
    assert.equal(proof.bytes, finished ? 49 : 0);
}
function viewer({ viewer: v, viewerFiles: files }, native) {
    assert.deepEqual(
        files.map((f) => f.format),
        ['SVG', 'PNG', 'PDF'],
    );
    for (const file of files) {
        count(file.bytes, 101);
        assert.match(file.sha256, hash);
    }
    assert.deepEqual(v.before, v.after);
    assert.equal(v.before.transport, 'serial');
    assert.equal(v.before.busy, true);
    assert.equal(v.before.captureState, 'active');
    assert.equal(v.before.stall.releasePending, true);
    assert.equal(v.before.stall.source, 'serial-prompt-withheld');
    assert.equal(v.activeSnapshots, 5);
    assert.equal(v.capturedBytes, 81);
    assert.deepEqual(
        v.failures,
        [
            ['hold', 'png', false],
            ['oversize', 'png', false],
            ['hold', 'pdf', true],
        ].map(([action, format, unmount]) => ({
            state: { action, format, entered: true, terminated: true },
            unmount,
            closed: 'playwright-worker-close',
        })),
    );
    if (!native) assert.equal(v.visibility, null);
    else {
        const { minimized, restored } = v.visibility;
        count(minimized.windowId, 1);
        assert.equal(minimized.windowId, restored.windowId);
        for (const [value, hidden] of [
            [minimized, true],
            [restored, false],
        ]) {
            assert.equal(value.requestedHidden, hidden);
            assert.equal(value.nativeWindowState, hidden ? 'minimized' : 'normal');
            assert.equal(value.kind, 'native');
            assert.equal(value.activityLeaseHeld, true);
            assert.equal(value.leaseRetained, true);
            assert.equal(value.backgroundThrottling, false);
            assert.equal(value.documentVisibility, 'visible');
        }
    }
}
function reports(work, native) {
    const { pages, scopes, exports, controls: c } = work.results;
    const countSelected = work.plan.crossPage ? 2 : 1;
    assert.equal(scopes.selected.length, countSelected);
    assert.equal(scopes.selected[0], work.first.id);
    assert.deepEqual(scopes.filtered, [work.first.id, work.rearm.id]);
    assert.equal(new Set(scopes.all).size, scopes.all.length);
    assert.deepEqual([...pages.flat()].sort(), [...scopes.all].sort());
    assert.equal(pages.length, work.plan.crossPage ? 2 : 1);
    assert.ok(pages[0].includes(work.first.id));
    if (work.plan.crossPage) assert.ok(pages[1].includes(scopes.selected[1]));
    assert.deepEqual(
        exports.map((e) => e.format),
        ['json', 'csv', 'markdown', 'text', 'json', 'json'],
    );
    assert.deepEqual(
        exports.map((e) => e.captures),
        [countSelected, countSelected, countSelected, countSelected, 2, scopes.all.length],
    );
    for (const e of exports) {
        count(e.bytes, 1, 16 * 1024 ** 2);
        assert.match(e.sha256, hash);
    }
    if (native) {
        assert.deepEqual(
            c.map((r) => r.operation),
            ['arm-hold', 'arm-failure'],
        );
        for (const key of ['pin', 'reader', 'export']) count(c[0].pending.owners[key], 1);
        assert.equal(c[0].pending.temporary, 1);
        for (const r of c) {
            zero(r.after);
            assert.equal(r.verifiedBytes, work.first.bytes);
        }
    } else {
        assert.ok(
            c.held.held.some(
                (row) => row.name.endsWith(':capture:' + work.first.id) && row.mode === 'shared',
            ),
        );
        assert.deepEqual(c.after, { held: [], pending: [] });
        assert.equal(c.verifiedBytes, work.first.bytes);
        assert.equal(c.failedDownloads, 0);
        assert.equal(c.cancellation, 'pinned-read-cancelled');
        assert.equal(c.failure, 'missing-frame-rejected-and-restored');
    }
}

function ssh(result, plan, native, auxiliary = false) {
    const prefix = native ? 'native-' : '';
    const seen = new Map(result.receipts.map(({ scenario, proof }) => [scenario, proof]));
    assert.equal(seen.size, result.receipts.length);
    const get = (name) => {
        const found = seen.get(prefix + name);
        assert.ok(found, 'Missing SSH receipt ' + name);
        return found;
    };
    const connected = get('connect-modal');
    if (native) assert.equal(connected.trust.source, 'actual-native-host-dialog');
    else {
        assert.match(connected.endpoint, /^127\.0\.0\.1:[1-9]\d*$/);
        assert.match(connected.gatewayOrigin, /^https:\/\/127\.0\.0\.1:[1-9]\d*$/);
        assert.match(connected.fingerprint, /^SHA256:/);
        if (!auxiliary) assert.equal(get('serial-to-ssh-selection').selected, 'ssh');
    }
    const ids = [];
    let bytes = 0;
    function stream(name, stdout, stderr) {
        const proof = get(name);
        assert.match(proof.captureId, uuid);
        ids.push(proof.captureId);
        assert.equal(proof.crcAndBoundariesVerified, true);
        assert.equal(proof.completion, 'exit');
        assert.equal(proof.exitCode, 0);
        assert.equal(proof.bytes, stdout + stderr);
        bytes += proof.bytes;
        assert.deepEqual(proof.streamBytes, { stdout, stderr, serial: 0 });
        count(proof.frames, 1);
        if (native) {
            const main = proof.activeNativeMain;
            assert.equal(main.sshHasResources, true);
            assert.equal(main.ssh.independentExecution, 1);
            assert.equal(main.ssh.streams.producers, 1);
            count(main.capture.owners.writer, 1);
            assert.equal(proof.releasedNativeMain.ssh.independentExecution, 0);
        } else {
            const routes = proof.routes;
            for (const key of ['start', 'finalize']) assert.equal(routes[key], 1);
            assert.equal(routes.ack, proof.frames);
            assert.equal(routes.read, routes.ack + 1);
            for (const key of ['cancel', 'legacy', 'failedResponses']) assert.equal(routes[key], 0);
        }
        if (!name.includes('navigation-live')) assert.equal(proof.serialSentUnchanged, true);
        return proof;
    }
    if (!auxiliary) {
        const streamProof = stream('independent-stream-stored', 49152, 16384);
        if (plan.manual) {
            const manual = get('manual-pty');
            assert.equal(manual.catalogUnchanged, true);
            count(manual.channel, 1);
            assert.equal(manual.channel, streamProof.manualChannel);
            assert.notEqual(streamProof.channel, manual.channel);
        }
    }
    if (auxiliary || plan.loss) {
        const lost = get(
            auxiliary
                ? native
                    ? 'client-loss'
                    : 'client-reload-loss'
                : native
                  ? 'server-loss'
                  : 'server-connection-loss',
        );
        assert.match(lost.captureId, uuid);
        ids.push(lost.captureId);
        assert.equal(lost.committedBytes, 0);
        if (native) assert.equal(lost.crcAndBoundariesVerified, true);
        if (auxiliary) {
            assert.equal(native ? lost.actualMainFrameReload : lost.actualNavigation, true);
            if (!native) {
                assert.equal(lost.frames, 0);
                assert.equal(lost.state, 'incomplete');
                assert.equal(lost.failure.code, 'io');
                assert.ok(lost.observedBytes === null || lost.observedBytes === 0);
                assert.equal(
                    lost.failure.message,
                    lost.observedBytes === null
                        ? 'Capture interrupted before final commit; uncommitted tail is unknown.'
                        : 'SSH observation delivery was interrupted.',
                );
            }
        } else {
            assert.equal(lost.observedBytes, 0);
            assert.equal(lost.completion, 'transport-error');
        }
        const label = auxiliary ? (native ? 'client-loss' : 'client-reload') : 'server-loss';
        const next = get(label + '-reconnect');
        if (native) assert.notEqual(next.generation, connected.generation);
        else assert.equal(next.fingerprint, connected.fingerprint);
        stream(label + '-explicit-rearm', 64, 32);
    }
    if (!auxiliary && plan.navigation) {
        assert.equal(
            stream(native ? 'navigation-live' : 'page-navigation-live', 128, 0)
                .continuedWhileHidden,
            true,
        );
        if (!native) stream('navigation-explicit-rearm', 64, 32);
    }
    if (native) assert.equal(get('ui-disconnect').snapshot.sshHasResources, false);
    else {
        const joined = get('ui-disconnect-joined');
        assert.equal(joined.productOwnedSessions, 0);
        assert.equal(joined.retiringSessions, 0);
        zero(joined.targetOwners);
    }
    assert.equal(result.capturedBytes, bytes);
    assert.equal(new Set(ids).size, ids.length);
    assert.deepEqual(result.ids, ids);
    validateTarget(result.closed);
}
function passive(x, host) {
    assert.equal(x.engine, host.browser.engine);
    assert.deepEqual(x.archive, host.archive);
    const [open, hidden, visible, closed] = x.rows;
    assert.deepEqual(
        x.rows.map((r) => r.phase),
        ['ready', 'hidden', 'restored', 'closed'],
    );
    assert.equal(hidden.trusted, true);
    assert.equal(visible.trusted, true);
    assert.equal(hidden.visibility, 'hidden');
    assert.equal(visible.visibility, 'visible');
    for (const row of [hidden, visible]) assert.deepEqual(row.facts, open.facts);
    assert.equal(open.facts.promptHeld, true);
    assert.equal(open.facts.produced, 64);
    assert.equal(closed.facts.produced, 81);
    assert.equal(closed.facts.opens, 1);
    assert.equal(closed.facts.closes, 1);
    assert.equal(closed.facts.readerActive, false);
    assert.equal(closed.facts.writerActive, false);
    assert.deepEqual(x.observedExit, [0, null]);
    assert.ok(x.retired.every((p) => p.state === 'terminated' && p.rssBytes === null));
    assert.ok(x.retired.some((p) => p.pid === x.host.pid && p.created === x.host.created));
    assert.match(x.host.executable.sha256, hash);
}
function reopen(x, plan, native) {
    ssh(x.client, plan, native, true);
    assert.deepEqual(x.before, x.after);
    assert.deepEqual(x.cleared, []);
    assert.equal(x.before.length, 4);
    assert.deepEqual(
        x.before.map((r) => r.bytes).sort((a, b) => a - b),
        [0, 81, 96, 8209],
    );
    assert.ok(x.before.some((r) => r.id === x.client.ids[0] && r.frames === 0 && r.bytes === 0));
    assert.ok(
        x.before.some((r) => r.id === x.client.ids[1] && r.completion === 'exit' && r.bytes === 96),
    );
    assert.equal(x.exits.length, native ? 3 : 1);
    if (native) {
        const c = x.catalogRebuild;
        assert.equal(new Set([c.original, c.stale, c.active]).size, 3);
        assert.equal(c.bogus.sequence, 900001);
        assert.ok(!c.contents.some((r) => r.id === c.bogus.id));
        assert.deepEqual(c.contents.map((r) => r.id).sort(), x.before.map((r) => r.id).sort());
    } else {
        const v = x.versionchange;
        assert.equal(v.storeClosed, true);
        assert.equal(v.before.name, 'diagnostic-hub-captures-v1');
        assert.deepEqual(v.versionchange, {
            oldVersion: v.before.version,
            newVersion: v.before.version + 1,
        });
        assert.deepEqual(v.abortedUpgrade, v.versionchange);
        assert.ok(x.interruptedRequests.every((n) => ['read', 'cancel'].includes(n)));
    }
}
const extras = {
    'pending-open': ['pending-open'],
    'held-write-cancel': ['blocked-write', 'cancel-write'],
    timeout: ['timeout'],
    'owner-loss': ['owner-loss'],
    'stale-generation': ['stale-generation'],
    'repeat-delay': ['run-repeat-delay'],
    'page-navigation': ['page-switch-active'],
    'unmount-remount': ['unmount-remount'],
};
function expectedCoverage(plan, native) {
    const cases = [
        'run-success',
        'same-generation-rearm',
        'connect-disconnect',
        plan.diskRecords === 1 ? 'constant-catalog' : 'bounded-growing-catalog',
    ];
    if (plan.lifecycle) cases.push(...extras[plan.lifecycle]);
    if (plan.ssh) cases.push('stdout-stderr', 'transport-switch');
    if (plan.manual) cases.push('manual-pty-separate');
    if (plan.loss) cases.push('server-loss');
    if (plan.navigation) cases.push('page-switch-active');
    if (plan.reopen)
        cases.push(
            'reload',
            'client-loss',
            'clear-reopen',
            native ? 'native-stale-catalog-rebuild' : 'versionchange',
        );
    if (plan.passive || (native && plan.viewer)) cases.push('hide-show');
    if (plan.faults)
        cases.push(
            'cancel-append',
            'cancel-outcome',
            'cancel-seal',
            'cancel-start',
            'quota-append',
            'quota-before-begin',
        );
    if (plan.results)
        cases.push(
            'export-json',
            'export-csv',
            'export-markdown',
            'export-text',
            'export-cancel',
            'export-failure',
        );
    if (plan.crossPage) cases.push('search-page-offscreen-selection');
    if (plan.viewer)
        cases.push(
            'viewer-open-close-live',
            'viewer-pointer-keyboard',
            'viewer-reduced-motion',
            'viewer-svg',
            'viewer-png',
            'viewer-pdf',
            'viewer-export-cancel-failure',
            'viewer-unmount',
        );
    if (plan.payloadBytes > primaryBytes) cases.push('large-slow-capture');
    return [...new Set(cases)].sort();
}
export function replayOperations(binding, work, phase, ordinal, anchor, seen) {
    const plan = planShippingCycle(binding.kind, phase, ordinal);
    const native = shippingLane(binding.kind) === 'desktop';
    assert.deepEqual(work.plan, plan);
    const members = captureProof(work, anchor, seen);
    faults(work, members);
    const { observedWorkers: workers } = work;
    count(workers.observed);
    assert.equal(workers.observed, workers.retired);
    for (const r of workers.closed) assert.equal(r.event, 'playwright-worker-close');
    for (const [condition, name] of [
        [plan.lifecycle, 'life'],
        [plan.ssh, 'transport'],
        [plan.collection, 'collection'],
        [plan.reopen, 'reopened'],
        [plan.results, 'results'],
        [plan.passive, 'passive'],
        [plan.viewer, 'viewer'],
        [plan.viewer, 'viewerFiles'],
    ])
        assert.equal(
            Object.hasOwn(work, name),
            !!condition,
            'Unexpected operation presence for ' + name,
        );
    if (plan.lifecycle) lifecycle(plan.lifecycle, work.life, members);
    if (plan.viewer) viewer(work, native);
    if (plan.ssh) {
        ssh(work.transport, plan, native);
        for (const id of work.transport.ids) assert.equal(members.get(id).transport, 'ssh');
    }
    if (plan.collection) {
        const { probes, before, after } = work.collection;
        validateTarget(before);
        validateTarget(after);
        assert.ok(after.totals.closedChannels - before.totals.closedChannels >= 36);
        assert.equal(probes.length, 36);
        // Ordered probe IDs, result codes and exact stdout and stderr hashes on the Debian fixture.
        assert.equal(
            digest(probes),
            'd62ff553d8ab393969dd8d82208ab186e676de827e5fccac0bebe22f356737da',
        );
    }
    if (plan.reopen) reopen(work.reopened, plan, native);
    if (plan.passive) passive(work.passive, binding.host);
    if (plan.results) reports(work, native);
    const exported = [...(work.viewerFiles ?? []), ...(work.results?.exports ?? [])].reduce(
        (n, file) => n + file.bytes,
        0,
    );
    assert.equal(work.exportedBytes, exported);
    assert.deepEqual(work.coverage, expectedCoverage(plan, native));
    return plan;
}
