import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import type { GatewayClient } from '../../src/services/GatewayClient';
import type { productOwnership } from './memory-product-registry';
import { instrumentProductSource } from './memory-product-instrument';

const root = fileURLToPath(new URL('../../', import.meta.url));
const deferred = () => {
    let resolve!: () => void;
    const promise = new Promise<void>(done => { resolve = done; });
    return { promise, resolve };
};

test('candidate gateway reader stays owned while production cancel is held', {timeout: 5000}, async (t) => {
    const out = await build({
        stdin: { contents: 'export {GatewayClient} from "./src/services/GatewayClient"; export {productOwnership} from "./tests/fixtures/memory-product-registry";', resolveDir: root },
        bundle: true, write: false, platform: 'node', format: 'esm',
        plugins: [{ name: 'candidate-gateway-only', setup(b) {
            b.onResolve({filter: /^\/tests\/fixtures\//}, args => ({
                path: path.join(root, args.path.slice(1) + '.ts'),
            }));
            b.onLoad({filter: /\/src\/services\/GatewayClient\.ts$/}, async args => ({
                contents: instrumentProductSource(await readFile(args.path, 'utf8'), args.path, 'release-1eacd58')!.code,
                loader: 'ts',
            }));
        }}],
    });
    const api = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].contents).toString('base64')) as {
        GatewayClient: typeof GatewayClient; productOwnership: typeof productOwnership,
    };
    const restore: (() => void)[] = [];
    function replace(key: string, value: unknown) {
        const before = Object.getOwnPropertyDescriptor(globalThis, key);
        Object.defineProperty(globalThis, key, { configurable: true, value });
        restore.push(() => before ? Object.defineProperty(globalThis, key, before) : Reflect.deleteProperty(globalThis, key));
    }
    const cancelling = deferred(), allowCancel = deferred();
    const id = 'terminal-reader-held-001';
    const stream = new ReadableStream<Uint8Array>({
        start(c) {
            c.enqueue(new TextEncoder().encode(
                [{id, type:'state', state:'open'}, {id, type:'state', state:'closed'}]
                    .map(v => JSON.stringify(v) + '\n').join(''),
            ));
        },
        cancel() { cancelling.resolve(); return allowCancel.promise; },
    });
    const json = (v: unknown) => new Response(JSON.stringify(v));
    replace('window', new EventTarget());
    replace('location', { protocol: 'http:' });
    replace('fetch', async (url: string, init?: RequestInit) => {
        const route = new URL(url).pathname;
        if (route === '/api/health') return json({connectionCancellation: true});
        if (route === '/api/sessions' && init?.method === 'POST') return json({sessionId: 'a'.repeat(32)});
        if (route.endsWith('/terminal')) return new Response(stream, {headers: {'Content-Type':'application/x-ndjson'}});
        if (init?.method === 'DELETE') return json({disconnected:true});
        throw Error('Unexpected synthetic route ' + route);
    });
    const client = new api.GatewayClient({url:'http://localhost:1',token:'synthetic-test-only-token-'.repeat(2)});
    t.after(async () => {
        allowCancel.resolve();
        try { await client.disconnect(); } finally { restore.reverse().forEach(fn => fn()); }
    });
    await client.connect({host:'fixture',port:22,username:'fixture',auth:'password'}, '1'.repeat(32));
    await client.openTerminal({id,cols:80,rows:24});
    await cancelling.promise;
    assert.equal(api.productOwnership().owners.httpReader, 1);
    assert.equal(stream.locked, true);
    await client.disconnect();
    assert.equal(api.productOwnership().owners.channel, 0);
    assert.equal(api.productOwnership().owners.httpReader, 1, 'cleared session is not a joined reader');
    allowCancel.resolve();
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(stream.locked, false);
    const final = api.productOwnership();
    assert.equal(final.owners.httpReader, 0);
    assert.equal(final.owners.cleanup, 0);
    assert.equal(final.retained.find(x=>x.kind==='gateway')?.details.joined, true);
});
