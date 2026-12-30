import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { inspectMacOfflinePayload, readMacOfflineRecords } from './macos-offline-lifecycle.mjs';

export const macRetirementRawName = 'offline-launch/evidence/observed-retirement.ndjson';
const limit = 16_384;
const maxProcesses = 32;
const noteExit = 0x80000000;
const hashPattern = /^[a-f0-9]{64}$/;
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const offlinePath = 'cases/macos-bundle/offline-launch.json';

function keys(value, names) {
    assert.ok(value && typeof value === 'object' && !Array.isArray(value));
    assert.deepEqual(Object.keys(value), names);
}

function pid(value) {
    assert.ok(Number.isSafeInteger(value) && value > 1 && value <= 2_147_483_647);
}

function parseLine(text) {
    const value = JSON.parse(text);
    assert.equal(JSON.stringify(value), text);
    return value;
}

function parseArmed(text, root) {
    const armed = parseLine(text);
    keys(armed, ['phase', 'root', 'processes']);
    pid(root);
    assert.equal(armed.root, root);
    assert.equal(armed.phase, 'armed');
    assert.ok(Array.isArray(armed.processes));
    assert.ok(armed.processes.length >= 2 && armed.processes.length <= maxProcesses);
    const observed = new Set();
    for (const [index, row] of armed.processes.entries()) {
        keys(row, ['pid', 'parentPid', 'startSeconds', 'startMicros']);
        pid(row.pid);
        pid(row.parentPid);
        assert.ok(Number.isSafeInteger(row.startSeconds) && row.startSeconds > 0);
        assert.ok(
            Number.isSafeInteger(row.startMicros) &&
                row.startMicros >= 0 &&
                row.startMicros < 1_000_000,
        );
        assert.ok(!observed.has(row.pid) && row.parentPid !== row.pid);
        if (index === 0) assert.equal(row.pid, root);
        else assert.ok(observed.has(row.parentPid));
        observed.add(row.pid);
    }
    return armed;
}

/** Restrict absence claims to the process identities registered and witnessed by the collector. */
export function inspectMacObservedRetirement(bytes, root) {
    assert.ok(Buffer.isBuffer(bytes) && bytes.length > 0 && bytes.length <= limit);
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    const [armedLine, retiredLine, end, extra] = text.split('\n');
    assert.equal(end, '');
    assert.equal(extra, undefined);
    const armed = parseArmed(armedLine, root);
    const retired = parseLine(retiredLine);
    keys(retired, ['phase', 'root', 'processes']);
    assert.equal(retired.phase, 'retired');
    assert.equal(retired.root, root);
    assert.ok(Array.isArray(retired.processes));
    assert.deepEqual(
        retired.processes.map((row) => row.pid),
        armed.processes.map((row) => row.pid),
    );
    for (const row of retired.processes) {
        keys(row, ['pid', 'notes', 'absence']);
        assert.equal(row.notes, noteExit);
        assert.ok(['pid-absent', 'pid-reused'].includes(row.absence));
    }
    return {
        status: 'observed-instances-retired',
        observedInstances: armed.processes.length,
        observedDescendants: armed.processes.length - 1,
        physicalDescendantClosure: false,
        releaseAcceptance: false,
    };
}

/** One helper, one arm acknowledgement, one complete stdout/exit/pipe join. No signals or retries. */
export async function startMacObservedRetirement(io, { executable, cwd, env }, app) {
    let resolveArmed;
    let rejectArmed;
    const ready = new Promise((resolve, reject) => {
        resolveArmed = resolve;
        rejectArmed = reject;
    });
    void ready.catch(() => {});
    let announced = false;
    let prefix = Buffer.alloc(0);
    const joined = io
        .child(executable, [String(app.pid), app.executable], env, cwd, {
            observeStdout(bytes) {
                if (announced) return;
                try {
                    assert.ok(prefix.length + bytes.length <= limit);
                    prefix = Buffer.concat([prefix, bytes]);
                    const lf = prefix.indexOf(10);
                    if (lf >= 0) {
                        const line = new TextDecoder('utf-8', { fatal: true }).decode(
                            prefix.subarray(0, lf),
                        );
                        parseArmed(line, app.pid);
                        announced = true;
                        resolveArmed();
                    }
                } catch (error) {
                    announced = true;
                    rejectArmed(error);
                }
            },
        })
        .then((result) => {
            assert.equal(result.exitObserved, true);
            assert.equal(result.exitCode, 0);
            assert.equal(result.signal, null);
            assert.equal(result.error, 'none');
            assert.equal(result.stderr, '');
            const bytes = Buffer.from(result.stdout, 'utf8');
            inspectMacObservedRetirement(bytes, app.pid);
            return bytes;
        });
    void joined.then(() => rejectArmed(Error('retirement-observer-arm-missing')), rejectArmed);
    await io.wait('independent-retirement-arm', () => ready);
    return { joined };
}

export function describeMacObservedRetirement(context, probe, offline, raw, bytes, root) {
    for (const ref of [probe.source, probe.executable, offline, raw]) {
        assert.match(ref.sha256, hashPattern);
        assert.ok(Number.isSafeInteger(ref.bytes) && ref.bytes > 0);
    }
    assert.equal(offline.path, offlinePath);
    assert.equal(raw.path, macRetirementRawName);
    assert.equal(raw.bytes, bytes.length);
    assert.equal(raw.sha256, hash(bytes));
    return {
        schemaVersion: 1,
        kind: 'macos-independent-observed-retirement',
        ...context,
        scope: 'sampled-process-instances-before-normal-quit',
        observer: probe,
        offline,
        raw,
        ...inspectMacObservedRetirement(bytes, root),
    };
}

/** Read back the native stream and the independently selected v2 offline roots and payload. */
export async function checkMacObservedRetirement(rawRecord, rawContext, probe, readBytes) {
    const record = structuredClone(rawRecord);
    const context = structuredClone(rawContext);
    const observer = structuredClone(probe);
    async function checked(ref, path, maximum) {
        assert.equal(ref.path, path);
        assert.ok(Number.isSafeInteger(ref.bytes) && ref.bytes > 0 && ref.bytes <= maximum);
        assert.match(ref.sha256, hashPattern);
        const bytes = await readBytes(ref.path, maximum);
        assert.ok(Buffer.isBuffer(bytes) && bytes.length === ref.bytes);
        assert.equal(hash(bytes), ref.sha256);
        return bytes;
    }
    const offline = await checked(record.offline, offlinePath, 128 * 1024);
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(offline);
    assert.equal(text.at(-1), '\n');
    const observed = parseLine(text.slice(0, -1));
    for (const name of ['version', 'sourceCommit', 'sourceTree', 'lane', 'runId', 'runAttempt'])
        assert.equal(observed[name], context[name]);
    assert.equal(observed.caseId, 'macos-bundle:offline-launch');
    assert.deepEqual(observed.package, context.archive);
    inspectMacOfflinePayload(
        observed.observation,
        {
            id: observed.caseId,
            evidence: Object.values(observed.observation.records),
        },
        { ...context, artifacts: [context.archive] },
    );
    await readMacOfflineRecords(observed.observation, readBytes);
    const bytes = await checked(record.raw, macRetirementRawName, limit);
    const root = observed.observation.prequit.identity.pid;
    assert.deepEqual(
        record,
        describeMacObservedRetirement(context, observer, record.offline, record.raw, bytes, root),
    );
}
