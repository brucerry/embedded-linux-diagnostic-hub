import assert from 'node:assert/strict';
import { expect } from '@playwright/test';
import { spawn } from 'node:child_process';
import { realpath } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';

type EndpointKind = 'inspector' | 'browser';
const host = '127.0.0.1';

export function ownedDebuggerURL(value: unknown, port: number, kind: EndpointKind) {
    assert.ok(typeof value === 'string' && value.length <= 512);
    const url = new URL(value);
    assert.equal(url.origin, 'ws://' + host + ':' + port, 'Unexpected debugger origin.');
    assert.ok(!url.username && !url.password && !url.search && !url.hash);
    const uuid = '[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}';
    const prefix = kind === 'inspector' ? '/' : '/devtools/browser/';
    assert.match(url.pathname, new RegExp('^' + prefix + uuid + '$', 'i'));
    return url.toString();
}

export async function reservePortableDebugPort() {
    const held = http.createServer((_, response) => response.writeHead(404).end());
    await new Promise<void>((resolve, reject) => {
        held.once('error', reject);
        held.listen(0, host, () => {
            held.off('error', reject);
            resolve();
        });
    });
    const address = held.address();
    assert.ok(address && typeof address !== 'string');
    let releasing: Promise<void> | undefined;
    return {
        port: address.port,
        release: () =>
            (releasing ??= new Promise<void>((resolve, reject) => {
                held.closeAllConnections();
                held.close((error) => (error ? reject(error) : resolve()));
            })),
    };
}

async function query(port: number, kind: EndpointKind) {
    const path = kind === 'inspector' ? '/json/list' : '/json/version';
    const response = await fetch('http://' + host + ':' + port + path, {
        signal: AbortSignal.timeout(800),
        redirect: 'error',
    });
    assert.ok(response.ok && response.body);
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let received = 0;
    try {
        while (true) {
            const chunk = await reader.read();
            if (chunk.done) break;
            received += chunk.value.byteLength;
            assert.ok(received <= 16384);
            chunks.push(chunk.value);
        }
    } finally {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
    }
    const metadata = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (kind === 'inspector') {
        assert.ok(Array.isArray(metadata) && metadata.length === 1);
        assert.equal(metadata[0].type, 'node');
        return ownedDebuggerURL(metadata[0].webSocketDebuggerUrl, port, kind);
    }
    return ownedDebuggerURL(metadata.webSocketDebuggerUrl, port, kind);
}

export async function waitPortableDebugger(
    phase: string,
    port: number,
    kind: EndpointKind,
    prematureExit: () => boolean = () => false,
) {
    const deadline = performance.now() + 30000;
    while (performance.now() < deadline) {
        assert.ok(
            !prematureExit(),
            'Windows portable ' + phase + ': wrapper exited before endpoint.',
        );
        try {
            return await query(port, kind);
        } catch {
            await new Promise((resolve) => setTimeout(resolve, 100));
        }
    }
    throw Error('Windows portable ' + phase + ': no valid loopback ' + kind + ' endpoint.');
}

/** One bounded request to an already validated Node inspector URL. No stderr dependence. */
export async function portableInspectorEvaluate<T>(
    url: string,
    expression: string,
    maxResponseBytes = 16384,
): Promise<T> {
    const connection = new WebSocket(url);
    return await new Promise<T>((resolve, reject) => {
        let finished = false;
        const settle = (failure: Error | null, result?: T) => {
            if (finished) return;
            finished = true;
            clearTimeout(timer);
            connection.close();
            if (failure) reject(failure);
            else resolve(result as T);
        };
        const timer = setTimeout(
            () => settle(Error('Windows portable inspector evaluation timed out.')),
            8000,
        );
        connection.addEventListener(
            'open',
            () => {
                connection.send(
                    JSON.stringify({
                        id: 1,
                        method: 'Runtime.evaluate',
                        params: {
                            expression,
                            returnByValue: true,
                            includeCommandLineAPI: true,
                            awaitPromise: true,
                        },
                    }),
                );
            },
            { once: true },
        );
        connection.addEventListener('message', (event) => {
            let stage = 'size or wire type';
            try {
                assert.ok(
                    typeof event.data === 'string' &&
                        Buffer.byteLength(event.data) <= maxResponseBytes,
                );
                stage = 'response encoding';
                const value = JSON.parse(event.data);
                if (value.id !== 1) return;
                stage = 'protocol response';
                assert.ok(value.result && !value.error);
                if (value.result.exceptionDetails) {
                    // Report a fixed diagnostic only. Inspector responses can include
                    // source, runtime paths and application data.
                    const reason = value.result.exceptionDetails.exception?.description;
                    stage =
                        typeof reason === 'string' &&
                        reason.startsWith('Error: Real native capture host has not settled.')
                            ? 'capture store readiness'
                            : typeof reason === 'string' &&
                                reason.startsWith('ReferenceError: require is not defined')
                              ? 'module initialization'
                              : typeof reason === 'string' &&
                                  reason.startsWith('Error: Native observer failed:')
                                ? 'native observer'
                                : 'runtime exception';
                    throw Error();
                }
                stage = 'result shape';
                assert.ok(
                    value.result.result &&
                        (value.result.result.type === 'undefined' ||
                            Object.hasOwn(value.result.result, 'value')),
                );
                settle(null, value.result.result.value as T);
            } catch {
                settle(
                    Error(
                        'Windows portable inspector rejected the bounded evaluation at ' +
                            stage +
                            '.',
                    ),
                );
            }
        });
        connection.addEventListener(
            'error',
            () => {
                settle(Error('Windows portable inspector WebSocket failed.'));
            },
            { once: true },
        );
        connection.addEventListener(
            'close',
            () => {
                settle(Error('Windows portable inspector closed before returning the result.'));
            },
            { once: true },
        );
    });
}

export interface PortableIdentity {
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
export const normalQuitExpression =
    '(() => { const { app } = require("electron"); setTimeout(() => app.quit(), 50); return true; })()';

// The Node inspector can accept commands while Electron is still initializing
// its module loader. Calling require at that point can throw inside Node itself.
// Both portable versions use a CommonJS main entry. Wait for it to finish first.
export const portableReadinessExpression =
    'typeof process === "object" && process?.mainModule?.loaded === true && ' +
    'typeof require === "function" && require("electron")?.app?.isReady() === true';

export async function portableIdentity(
    url: string,
    version: string,
    wrapper: string,
    parent?: number,
) {
    // Before Electron applies package.json, getVersion can expose the four-part PE resource.
    // Wait for initialization, then require the exact selected application version.
    await expect
        .poll(() => portableInspectorEvaluate<boolean>(url, portableReadinessExpression), {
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
export async function armWindowsExitObserver(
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
