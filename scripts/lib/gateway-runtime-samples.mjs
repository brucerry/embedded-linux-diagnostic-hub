import { retainInProduct } from './shipping-retention.mjs';
import {
    gatewayOwners,
    shippingSshModules,
    verifyShippingModules,
} from './shipping-runtime-inspection.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';
import { parseLinuxProcIdentity } from './linux-web-namespace-retirement.mjs';
import { readStableArtifactFile } from './stable-artifact-file.mjs';

const inspectFlag = '--inspect=127.0.0.1:0';
const entryFile = 'dist-gateway/main.cjs';
const deadlineMs = 5000;
const maxScriptBytes = 2 * 1024 ** 2;
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');

async function inspector(endpoint, entry) {
    assert.match(
        endpoint,
        /^ws:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/,
    );
    const socket = new WebSocket(endpoint);
    let closing = false,
        failure,
        pending,
        nextId = 0;
    const scripts = [];
    const fail = (error) => {
        failure ??= error;
        pending?.reject(failure);
    };
    const onClose = () => {
        if (!closing) fail(Error('Gateway inspector disconnected.'));
    };
    const onError = () => fail(Error('Gateway inspector transport failed.'));
    function onMessage(event) {
        try {
            assert.equal(typeof event.data, 'string');
            assert.ok(Buffer.byteLength(event.data) <= 4 * maxScriptBytes);
            const message = JSON.parse(event.data);
            if (message.id !== undefined) {
                assert.equal(message.id, pending?.id);
                if (message.error !== undefined) throw Error('Gateway inspector command failed.');
                pending.resolve(message.result);
            } else if (
                message.method === 'Debugger.scriptParsed' &&
                message.params?.url === entry
            ) {
                assert.equal(scripts.length, 0, 'Ambiguous Gateway entry script.');
                const script = message.params;
                assert.match(script.scriptId, /^[1-9][0-9]{0,10}$/);
                assert.equal(script.startLine, 0);
                assert.equal(script.startColumn, 0);
                scripts.push(script.scriptId);
            }
        } catch (error) {
            fail(error);
        }
    }
    socket.addEventListener('message', onMessage);
    socket.addEventListener('error', onError);
    socket.addEventListener('close', onClose);
    async function close() {
        closing = true;
        let acknowledgement;
        if (socket.readyState !== WebSocket.CLOSED) {
            const closed = once(socket, 'close', { signal: AbortSignal.timeout(deadlineMs) });
            socket.close(1000);
            const [event] = await closed;
            assert.equal(event.wasClean, true, 'Gateway inspector close was not acknowledged.');
            // Node's inspector replies with a valid empty close frame on some builds.
            assert.ok([1000, 1005].includes(event.code), 'Gateway inspector closed abnormally.');
            acknowledgement = { wasClean: true, code: event.code };
        }
        socket.removeEventListener('message', onMessage);
        socket.removeEventListener('error', onError);
        socket.removeEventListener('close', onClose);
        if (failure) throw failure;
        return acknowledgement;
    }
    async function call(method, params = {}) {
        if (failure) throw failure;
        assert.ok(!pending && socket.readyState === WebSocket.OPEN);
        const id = ++nextId;
        let timer;
        try {
            return await new Promise((resolve, reject) => {
                pending = { id, resolve, reject };
                timer = setTimeout(
                    () => fail(Error('Gateway inspector reply timed out.')),
                    deadlineMs,
                );
                socket.send(JSON.stringify({ id, method, params }));
            });
        } finally {
            clearTimeout(timer);
            pending = undefined;
        }
    }
    try {
        await once(socket, 'open', { signal: AbortSignal.timeout(deadlineMs) });
        await call('Debugger.enable');
        assert.equal(scripts.length, 1, 'Shipping Gateway entry was not observed in V8.');
        const { scriptSource } = await call('Debugger.getScriptSource', { scriptId: scripts[0] });
        assert.equal(typeof scriptSource, 'string');
        const compiled = Buffer.from(scriptSource, 'utf8');
        assert.ok(compiled.length > 0 && compiled.length <= maxScriptBytes);
        await call('Debugger.disable');
        return {
            compiledSHA256: hash(compiled),
            collectGarbage: () => call('HeapProfiler.collectGarbage'),
            heapUsage: () => call('Runtime.getHeapUsage'),
            owners: () => gatewayOwners(call),
            async read(expression) {
                const reply = await call('Runtime.evaluate', { expression, returnByValue: true });
                assert.ok(!reply.exceptionDetails, 'Runtime self-observation failed.');
                return reply.result.value;
            },
            close,
        };
    } catch (error) {
        try {
            await close();
        } catch (cleanup) {
            throw new AggregateError(
                [error, cleanup],
                'Gateway inspector setup and cleanup failed.',
            );
        }
        throw error;
    }
}

/** Observe the exact admitted shipping entry in an owned, locally inspectable Node process.
 * The caller owns launch, the stderr endpoint, workload quiescence and normal process exit.
 * An attached inspector is a distinct observation profile, even when GC is natural.
 */
export async function openGatewayRuntimeSamples({ child, root, entrySHA256, endpoint, gcMode }) {
    assert.equal(process.platform, 'linux');
    assert.match(process.versions.node, /^24\./);
    assert.ok(process.getuid() > 0);
    assert.ok(['normal', 'forced'].includes(gcMode));
    assert.match(entrySHA256, /^[a-f0-9]{64}$/);
    assert.ok(path.isAbsolute(root) && (await fs.realpath(root)) === root);
    const executable = await fs.realpath(process.execPath);
    const entry = path.join(root, entryFile);
    const argv = [executable, inspectFlag, entry];
    assert.equal(child.spawnfile, executable);
    assert.deepEqual(child.spawnargs, argv);
    const { pid } = child;
    assert.ok(Number.isSafeInteger(pid) && pid > 1);
    const proc = '/proc/' + pid;
    async function lifetime() {
        assert.equal(child.exitCode, null);
        assert.equal(child.signalCode, null);
        const { parent, startTicks, state } = parseLinuxProcIdentity(
            await fs.readFile(proc + '/stat'),
            pid,
        );
        assert.equal(parent, process.pid);
        assert.ok(!['Z', 'X', 'x'].includes(state));
        assert.equal(await fs.readlink(proc + '/exe'), executable);
        return { pid, parent, startTicks };
    }
    async function sockets() {
        const directory = proc + '/fd';
        const descriptors = await fs.readdir(directory);
        assert.ok(descriptors.length > 0 && descriptors.length <= 1024);
        const openSockets = [];
        for (const descriptor of descriptors.sort()) {
            assert.match(descriptor, /^(0|[1-9][0-9]*)$/);
            const resource = await fs.readlink(directory + '/' + descriptor);
            if (/^socket:\[[1-9][0-9]*\]$/.test(resource)) openSockets.push([descriptor, resource]);
        }
        return { count: openSockets.length, sha256: hash(JSON.stringify(openSockets)) };
    }
    const identity = await lifetime();
    assert.equal(await fs.readlink(proc + '/cwd'), root);
    assert.equal(await fs.readFile(proc + '/cmdline', 'utf8'), argv.join('\0') + '\0');
    const readEntry = async () => {
        const { bytes } = await readStableArtifactFile(root, entryFile, maxScriptBytes, fs);
        assert.equal(hash(bytes), entrySHA256);
    };
    await readEntry();
    const evaluation = await inspector(endpoint, pathToFileURL(entry).href);
    try {
        assert.equal(
            evaluation.compiledSHA256,
            entrySHA256,
            'Compiled Gateway entry differs from staged bytes.',
        );
        assert.deepEqual(await lifetime(), identity);
    } catch (error) {
        try {
            await evaluation.close();
        } catch (cleanup) {
            throw new AggregateError(
                [error, cleanup],
                'Gateway runtime admission and cleanup failed.',
            );
        }
        throw error;
    }
    let inFlight = false,
        closed = false;
    return Object.freeze({
        processIdentity: Object.freeze(identity),
        runtime: Object.freeze({
            executable,
            nodeVersion: process.version,
            inspector: inspectFlag,
            gcMode,
            entrySHA256,
        }),
        owners: evaluation.owners,
        async retainedControl(control, release) {
            assert.ok(
                !inFlight &&
                    !closed &&
                    ['js', 'buffer'].includes(control) &&
                    typeof release === 'boolean',
            );
            assert.deepEqual(await lifetime(), identity);
            const args = JSON.stringify({ control, chunkMiB: 64, release });
            const blocks = await evaluation.read(
                '(' + retainInProduct.toString() + ')(null,' + args + ')',
            );
            assert.deepEqual(await lifetime(), identity);
            return blocks;
        },
        async loader() {
            return verifyShippingModules(
                await evaluation.read('(' + shippingSshModules.toString() + ')()'),
                root,
            );
        },
        async sample() {
            assert.ok(!inFlight && !closed, 'Gateway checkpoint ownership is busy or closed.');
            inFlight = true;
            try {
                assert.deepEqual(await lifetime(), identity);
                if (gcMode === 'forced') await evaluation.collectGarbage();
                const { usedSize, totalSize, embedderHeapUsedSize, backingStorageSize } =
                    await evaluation.heapUsage();
                for (const value of [usedSize, totalSize, embedderHeapUsedSize, backingStorageSize])
                    assert.ok(Number.isSafeInteger(value) && value >= 0);
                assert.ok(usedSize > 0 && usedSize <= totalSize);
                const memory = await evaluation.read('process.memoryUsage()');
                for (const key of ['rss', 'external', 'arrayBuffers', 'heapUsed', 'heapTotal'])
                    assert.ok(Number.isSafeInteger(memory[key]) && memory[key] >= 0);
                const status = await fs.readFile(proc + '/status', 'utf8');
                assert.ok(status.length < 32768);
                const rss = /^VmRSS:\s+([1-9][0-9]*) kB$/m.exec(status);
                assert.ok(rss);
                const rssBytes = Number(rss[1]) * 1024;
                assert.ok(Number.isSafeInteger(rssBytes));
                const socketCensus = await sockets();
                assert.deepEqual(await sockets(), socketCensus, 'Gateway socket snapshot changed.');
                assert.deepEqual(await lifetime(), identity);
                return {
                    monotonicMs: performance.now(),
                    rssBytes,
                    memory,
                    heapUsedBytes: usedSize,
                    heapTotalBytes: totalSize,
                    embedderHeapUsedBytes: embedderHeapUsedSize,
                    backingStorageBytes: backingStorageSize,
                    forcedGcAcknowledged: gcMode === 'forced',
                    socketCensus,
                };
            } finally {
                inFlight = false;
            }
        },
        async close() {
            assert.ok(!inFlight && !closed);
            closed = true;
            const acknowledgement = await evaluation.close();
            assert.ok(acknowledgement);
            await readEntry();
            return acknowledgement;
        },
    });
}
