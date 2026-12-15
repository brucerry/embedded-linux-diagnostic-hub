import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { observeReleaseCaptureOpening } from './memory-product-release-capture-opening';
import { createNativeCaptureOpening } from './memory-product-native-main-state';

const main = readFileSync(new URL('../../electron/main.ts', import.meta.url), 'utf8');
test('only the pinned main bytes may produce an opening replacement', () => {
    const { before, after } = observeReleaseCaptureOpening(main);
    assert.equal(after.replace('__memoryCaptureOpening.run(() => ', '').replace(/\)\)\);$/, '));'), before);
    assert.throws(() => observeReleaseCaptureOpening(main + '\n'), /preimage/);
});

test('exact opening shares in-flight operation, clears rejected cache, and allows retry', async () => {
    const { after } = observeReleaseCaptureOpening(main);
    const tracker = createNativeCaptureOpening();
    const deferred = () => {
        let resolve!: (value: object) => void;
        let reject!: (reason: Error) => void;
        const promise = new Promise<object>((yes, no) => { resolve = yes; reject = no; });
        return { promise, resolve, reject };
    };
    const first = deferred();
    const second = deferred();
    let count = 0;
    const open = new Function('NativeCaptureHost', 'app', '__memoryCaptureOpening',
        'let captureHostPromise; return () => {' + after + '}')(
        { open: () => (++count === 1 ? first.promise : second.promise) },
        { getPath: () => '/synthetic' }, tracker,
    ) as () => Promise<object>;
    const a = open();
    assert.equal(open(), a);
    assert.equal(tracker.pending, 1);
    const failure = new Error('synthetic failure');
    first.reject(failure);
    await assert.rejects(a, error => error === failure);
    assert.equal(tracker.pending, 0);
    assert.equal(tracker.unconfirmed, 1);
    const b = open();
    assert.notEqual(b, a);
    assert.equal(tracker.pending, 1);
    const value = {};
    second.resolve(value);
    assert.equal(await b, value);
    assert.equal(open(), b);
    assert.equal(count, 2);
    assert.equal(tracker.pending, 0);
    assert.equal(tracker.unconfirmed, 1);
});
