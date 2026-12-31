import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { portableReadinessExpression } from './windows-portable-inspector';

function ready(globals: Record<string, unknown>) {
    return runInNewContext(portableReadinessExpression, globals, { timeout: 1000 });
}

test('a cold portable inspector waits for the CommonJS entry before touching the module loader', () => {
    let calls = 0;
    const loader = () => {
        calls++;
        throw new TypeError('testEnabled is not a function');
    };
    assert.equal(ready({ require: loader }), false);
    for (const process of [{}, { mainModule: {} }, { mainModule: { loaded: false } }]) {
        assert.equal(ready({ process, require: loader }), false);
    }
    assert.equal(calls, 0);
});

test('a loaded entry still requires positive Electron readiness and propagates runtime failures', () => {
    const process = { mainModule: { loaded: true } };
    assert.equal(ready({ process }), false);
    for (const value of [false, undefined, 1, true]) {
        const require = (name: string) => {
            assert.equal(name, 'electron');
            return { app: { isReady: () => value } };
        };
        assert.equal(ready({ process, require }), value === true);
    }
    const failure = new Error('unexpected runtime failure');
    assert.throws(
        () =>
            ready({
                process,
                require: () => {
                    throw failure;
                },
            }),
        (error) => error === failure,
    );
});
