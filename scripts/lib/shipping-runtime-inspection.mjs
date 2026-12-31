import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

// Only execute in a disposable, controller-owned Node/Electron process, never a remote endpoint.
// Do not serialize the module cache or evaluate a getter belonging to an unknown module.
export function shippingSshModules() {
    const cache = process.getBuiltinModule('node:module')._cache;
    const fs = process.getBuiltinModule('node:fs');
    const hash = process.getBuiltinModule('node:crypto').createHash;
    const paths = Object.keys(cache)
        .filter((k) => /[\\/]node_modules[\\/](ssh2|cpu-features)[\\/]/.test(k))
        .sort();
    if (
        !paths.length ||
        paths.length > 512 ||
        paths.some((k) => (!k.endsWith('.js') && !k.endsWith('package.json')) || !cache[k].loaded)
    )
        throw Error('Unexpected SSH module cache.');
    const modules = paths.map((file) => {
        const bytes = fs.readFileSync(file);
        return { file, bytes: bytes.length, sha256: hash('sha256').update(bytes).digest('hex') };
    });
    const crypto = paths.filter((k) =>
        k.replaceAll('\\', '/').endsWith('/ssh2/lib/protocol/crypto.js'),
    );
    if (crypto.length !== 1 || cache[crypto[0]].exports.bindingAvailable !== false)
        throw Error('Missing JS-only SSH binding state.');
    return { modules, optionalNativeAddon: 'absent' };
}

export function verifyShippingModules(
    probe,
    root,
    read = (relative) => readFileSync(path.join(root, relative)),
) {
    assert.ok(path.isAbsolute(root));
    assert.equal(probe.optionalNativeAddon, 'absent');
    const seen = new Set();
    const loaded = probe.modules.map(({ file, bytes, sha256 }) => {
        const relative = path.relative(root, file);
        assert.equal(path.join(root, relative), file);
        const name = relative.split(path.sep).join('/');
        if (name !== 'node_modules/ssh2/package.json')
            assert.match(
                name,
                /^node_modules\/ssh2\/lib\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+\.js$/,
            );
        assert.ok(!seen.has(name));
        seen.add(name);
        const raw = read(relative);
        assert.equal(raw.length, bytes);
        assert.equal(createHash('sha256').update(raw).digest('hex'), sha256);
        return { name, bytes, sha256 };
    });
    for (const entry of ['index.js', 'protocol/crypto.js', 'protocol/crypto/poly1305.js'])
        assert.ok(seen.has('node_modules/ssh2/lib/' + entry), 'Missing loaded SSH module ' + entry);
    return { loaded, optionalNativeAddon: 'absent', bindingAvailable: false };
}

// The observer reads the gateway closed over by this run's exact main() requestClose
// listener. No HTTP inspection route, global GC exposure or patched entry is used.
export async function gatewayOwners(call) {
    const objectGroup = 'hub-shipping-observer';
    const properties = async (objectId) => {
        assert.ok(objectId);
        const reply = await call('Runtime.getProperties', { objectId, ownProperties: true });
        assert.ok(!reply.exceptionDetails);
        return reply;
    };
    try {
        const { result } = await call('Runtime.evaluate', {
            objectGroup,
            expression:
                "process.listeners('SIGTERM').filter(fn=>fn.name==='requestClose').length===1 && process.listeners('SIGTERM').find(fn=>fn.name==='requestClose')",
        });
        assert.equal(result.type, 'function');
        const listener = await properties(result.objectId);
        const scopes = await properties(
            listener.internalProperties.find((p) => p.name === '[[Scopes]]')?.value.objectId,
        );
        const closure = scopes.result.find((p) => p.name === '0')?.value;
        assert.match(closure.description, /^Closure \(main\)$/);
        const scope = await properties(closure.objectId);
        const gateway = scope.result.find((p) => p.name === 'gateway')?.value;
        const read = await call('Runtime.callFunctionOn', {
            objectId: gateway.objectId,
            objectGroup,
            returnByValue: true,
            functionDeclaration: 'function () { return this.ownershipSnapshot; }',
        });
        assert.ok(!read.exceptionDetails && read.result.value?.serverListening === true);
        return read.result.value;
    } finally {
        await call('Runtime.releaseObjectGroup', { objectGroup });
    }
}
