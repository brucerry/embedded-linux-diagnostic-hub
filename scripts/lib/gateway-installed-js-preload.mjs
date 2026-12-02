// Explicit --import for the owned diagnostic child only; never a shipping dependency.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { open, realpath, writeFile } from 'node:fs/promises';
import { Session } from 'node:inspector';
import { fileURLToPath, pathToFileURL } from 'node:url';

const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
async function readChecked(file, expected, maximum) {
    assert.equal(await realpath(file), file);
    const h = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
        const before = await h.stat({ bigint: true });
        assert.ok(before.isFile() && before.nlink === 1n && before.size <= BigInt(maximum));
        if (expected !== null) assert.equal(before.size, BigInt(expected));
        const buffer = Buffer.alloc(Number(before.size) + 1);
        let n = 0;
        while (n < buffer.length) {
            const r = await h.read(buffer, n, buffer.length - n, n);
            if (!r.bytesRead) break;
            n += r.bytesRead;
        }
        assert.equal(n, Number(before.size));
        const after = await h.stat({ bigint: true });
        for (const key of ['dev', 'ino', 'size', 'mtimeNs', 'ctimeNs', 'mode'])
            assert.equal(after[key], before[key]);
        assert.equal(await realpath(file), file);
        return buffer.subarray(0, n);
    } finally {
        await h.close();
    }
}
const { HUB_DIAGNOSTIC_JS_MANIFEST: manifestPath, HUB_DIAGNOSTIC_JS_MANIFEST_SHA256: manifestSHA } =
    process.env;
assert.match(manifestSHA, /^[a-f0-9]{64}$/);
const encoded = await readChecked(manifestPath, null, 1024 ** 2);
assert.equal(hash(encoded), manifestSHA);
const { record, installation, observerSHA256, bootstrap, receipt } = JSON.parse(encoded);
const entry = 'dist-gateway/main.cjs';
const creator = 'node_modules/ssh2/lib/protocol/crypto/poly1305.js';
const creatorHash = '55a579ed6a30022054fd1dd822b1b49e2fc51bfbdfa933bfe441de8b7e4dce40';
const wasmHash = 'e43ac7cd96599ab0d877b65158ebba07f289dcbf3e4eb4592240c4bf27527bd9';
assert.equal(process.argv[1], installation.root + '/' + entry);
assert.equal(process.cwd(), installation.root);
assert.equal(receipt, manifestPath + '.receipt');
assert.ok(Array.isArray(bootstrap) && bootstrap.length === 1);
const preload = fileURLToPath(import.meta.url);
assert.equal(bootstrap[0].path, preload);
assert.equal(bootstrap[0].sha256, observerSHA256);
assert.equal(hash(await readChecked(preload, bootstrap[0].bytes, 1024 ** 2)), observerSHA256);
function unique(rows, path) {
    assert.ok(Array.isArray(rows) && rows.length <= 8192);
    const wanted = rows.filter((row) => row.path === path);
    assert.equal(wanted.length, 1);
    assert.ok(Number.isSafeInteger(wanted[0].bytes) && wanted[0].bytes > 0);
    return wanted[0];
}
const selected = unique(record.payload, entry);
const installedEntry = unique(installation.files, entry);
assert.equal(installedEntry.sha256, selected.sha256);
assert.equal(installedEntry.bytes, selected.bytes);
assert.equal(hash(await readChecked(process.argv[1],selected.bytes,32*1024**2)),selected.sha256);
const installedCreator = unique(installation.files, creator);
assert.equal(installedCreator.sha256, creatorHash);
const source = await readChecked(installation.root + '/' + creator, 22812, 22812);
assert.equal(hash(source), creatorHash);
const literal = [...source.toString('utf8').matchAll(/W="data:application\/octet-stream;base64,([A-Za-z0-9+/=]+)"/g)];
assert.equal(literal.length, 1);
const decoded = Buffer.from(literal[0][1], 'base64');
assert.equal(decoded.toString('base64'), literal[0][1]);
assert.equal(decoded.length, 10006);
assert.equal(hash(decoded), wasmHash);

const url = pathToFileURL(installation.root + '/' + creator).href;
const session = new Session();
let armed = false, count = 0, order = 0, breakpoint, failed = false;
const creatorRows = [], pauseRows = [], wasmRows = [], operations = [];
const rpc = (method, params = {}) => new Promise((resolve, reject) =>
    session.post(method, params, (error, value) => error ? reject(error) : resolve(value)),
);
const track = (operation) => {
    operations.push(operation.catch(() => { failed = true; }));
};
session.on('Debugger.scriptParsed', ({ params: p }) => {
    if (!armed) return;
    if (++count > 4096) { failed = true; return; }
    const isCreator = p.url === url;
    const isWasm = p.scriptLanguage === 'WebAssembly' && p.url.startsWith('wasm://');
    if (!isCreator && !isWasm) return;
    const rows = isCreator ? creatorRows : wasmRows;
    if (rows.length) { failed = true; return; }
    const row = { script: p.scriptId, context: p.executionContextId, order: ++order };
    rows.push(row);
    track(rpc('Debugger.getScriptSource', { scriptId: p.scriptId }).then((result) => {
        if (isCreator) {
            assert.equal(result.scriptSource, source.toString('utf8'));
        } else {
            assert.equal(result.scriptSource, '');
            assert.equal(result.bytecode, literal[0][1]);
        }
    }));
});
session.on('Debugger.paused', ({ params: p }) => {
    try {
        const location = p.callFrames?.[0]?.location;
        assert.ok(armed && pauseRows.length === 0 && p.hitBreakpoints?.includes(breakpoint));
        assert.equal(location?.lineNumber, 25);
        assert.equal(location?.columnNumber, 299);
        pauseRows.push({ script: location.scriptId, order: ++order });
    } catch {
        failed = true;
    } finally {
        session.post('Debugger.resume', {}, (error) => { if (error) failed = true; });
    }
});
session.connect();
try {
    await rpc('Debugger.enable');
    await rpc('Debugger.setAsyncCallStackDepth', { maxDepth: 8 });
    ({ breakpointId: breakpoint } = await rpc('Debugger.setBreakpointByUrl', {
        url, lineNumber: 25, columnNumber: 287,
    }));
    armed = true;
} catch (error) {
    session.disconnect();
    throw error;
}
process.once('beforeExit', () => {
    void (async () => {
        try {
            armed = false;
            await Promise.all(operations);
            assert.ok(!failed);
            assert.equal(creatorRows.length, 1);
            assert.equal(pauseRows.length, 1);
            assert.equal(wasmRows.length, 1);
            const [c, p, w] = [creatorRows[0], pauseRows[0], wasmRows[0]];
            assert.equal(p.script, c.script);
            assert.ok(c.order < p.order && p.order < w.order);
            assert.ok(Number.isSafeInteger(c.context) && c.context > 0);
            assert.equal(c.context, w.context);
        } finally {
            try {
                await rpc('Debugger.removeBreakpoint', { breakpointId: breakpoint });
                await rpc('Debugger.disable');
            } finally {
                session.disconnect();
            }
        }
        assert.equal(process.exitCode || 0, 0);
        await writeFile(receipt, JSON.stringify({
            schemaVersion: 1,
            kind: 'gateway-ssh2-wasm-startup-diagnostic',
            manifestSHA256: manifestSHA,
            creatorSHA256: creatorHash,
            bytecodeSHA256: wasmHash,
            bytecodeBytes: decoded.length,
            sameContext: true,
            observerRetired: true,
            releaseAcceptance: false,
        }) + '\n', { flag: 'wx', mode: 0o600 });
    })().catch(() => {
        process.exitCode = 1;
        process.stderr.write('Gateway diagnostic SSH2 WASM call-site check failed.\n');
    });
});
