import assert from 'node:assert/strict';
import http from 'node:http';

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
export async function portableInspectorEvaluate<T>(url: string, expression: string): Promise<T> {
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
                        },
                    }),
                );
            },
            { once: true },
        );
        connection.addEventListener('message', (event) => {
            try {
                assert.ok(typeof event.data === 'string' && event.data.length <= 16384);
                const value = JSON.parse(event.data);
                if (value.id !== 1) return;
                assert.ok(value.result && !value.error && !value.result.exceptionDetails);
                settle(null, value.result.result.value as T);
            } catch {
                settle(Error('Windows portable inspector rejected the bounded evaluation.'));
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
