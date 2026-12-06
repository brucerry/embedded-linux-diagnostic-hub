import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { transformSync } from 'esbuild';
import * as candidate from './fixtures/memory-product-results-observer';
import * as earlier from './fixtures/memory-product-current-observer';
import { instrumentProductSource, productProbePins } from './fixtures/memory-product-instrument';

const root = path.resolve(import.meta.dirname, '..');
test('isolated Results build accepts its explicit observer inputs and parses the transforms', async () => {
    const native = await candidate.verifyProductHostSources(root, 'native');
    const gateway = await candidate.verifyProductHostSources(root, 'gateway');
    assert.equal(native.production, candidate.resultsObserverSource.commit);
    assert.equal(gateway.sourceTree, candidate.resultsObserverSource.tree);
    await candidate.verifyNativeMainSources(root);
    for (const file of Object.keys(candidate.nativeMainSourcePins)) {
        const source = await fs.readFile(path.join(root, file), 'utf8');
        transformSync(candidate.transformNativeOwnedSource(source, file, native).code, {
            loader: 'ts',
            sourcefile: file,
        });
    }
    for (const file of [
        ...productProbePins('results-tail-search').map((p) => p[0]),
        'src/features/automation/AutomationPage.tsx',
        'src/features/automation/capture/browser-export.ts',
    ]) {
        const full = path.join(root, file);
        const transformed = instrumentProductSource(
            await fs.readFile(full, 'utf8'),
            full,
            'results-tail-search',
        );
        assert.ok(transformed);
        transformSync(transformed.code, {
            loader: file.endsWith('.tsx') ? 'tsx' : 'ts',
            sourcefile: file,
        });
    }
});
test('continues to refuse wrong source, stale observer preimages and cross-realm receipts', async () => {
    const native = await candidate.verifyProductHostSources(root, 'native');
    const gateway = await candidate.verifyProductHostSources(root, 'gateway');
    assert.throws(() => earlier.validateHostBinding(native, 'native'), /Unbound/);
    assert.throws(() => candidate.validateHostBinding(gateway, 'native'), /Unbound/);
    assert.throws(
        () =>
            candidate.validateHostBinding(
                { ...native, production: earlier.currentObserverSource.commit },
                'native',
            ),
        /Unbound/,
    );
    assert.throws(
        () =>
            candidate.validateHostBinding(
                {
                    ...native,
                    pins: { ...native.pins, 'backend/ssh/stream-host.ts': '0'.repeat(64) },
                },
                'native',
            ),
        /preimage/,
    );
    const read = (file: string) =>
        fs
            .readFile(file, 'utf8')
            .then((value) => (file.endsWith('electron/main.ts') ? value + '\n' : value));
    await assert.rejects(
        candidate.verifyNativeMainSources(root, read),
        /preimage changed: electron\/main.ts/,
    );
});
