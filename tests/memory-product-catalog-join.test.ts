import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { transformWithEsbuild } from 'vite';
import { createProductCatalogJoin } from './fixtures/memory-product-catalog-join';
import { instrumentProductSource } from './fixtures/memory-product-instrument';

test('catalog waits for the accepted old and fresh promise without modifying either outcome', async () => {
    const witness = createProductCatalogJoin();
    let settle!: () => void;
    const held = new Promise<void>((r) => { settle = r; });
    assert.equal(witness.track('serial', held), held);
    assert.equal(await witness.track('serial', Promise.resolve(42)), 42);
    const joining = witness.join(100);
    settle();
    assert.deepEqual(await joining, { joined: 1 });
    await held;
    assert.deepEqual(await witness.join(100), { joined: 0 });
});
test('an independent hung generation times out, and replacement or product failure is not swallowed', async () => {
    const witness = createProductCatalogJoin();
    let settle!: () => void;
    witness.track('serial', new Promise<void>((r) => { settle = r; }));
    await assert.rejects(witness.join(2), /did not settle/);
    const joining = witness.join(50);
    witness.track('serial', Promise.resolve());
    settle();
    await assert.rejects(joining, /generation changed/);
    let reject!: (e: Error) => void;
    witness.track('serial', new Promise<void>((_r, j) => { reject = j; }));
    const failed = witness.join(50);
    reject(Error('actual catalog fault'));
    await assert.rejects(failed, /actual catalog fault/);
});
test('only pinned actual stored Serial Results preimage admits an exact buildable hook', async () => {
    const path = 'src/features/automation/capture/StoredSerialResults.tsx';
    const source = readFileSync(path, 'utf8');
    const code = instrumentProductSource(source, '/' + path, 'results-tail-search')!.code;
    assert.match(code, /void __trackProductCatalog\(transport, catalogPage/);
    assert.match(code, /return \(\) => controller.abort\(\)/);
    await transformWithEsbuild(code, path, { loader: 'tsx' });
    assert.throws(() => instrumentProductSource(source + '\n', '/' + path, 'results-tail-search'), /preimage changed/);
});
