import assert from 'node:assert/strict';
import test from 'node:test';
import { parseNativeCaptureExportRequest as parse } from '../shared/native-capture-export-request.ts';
test('precisely decodes start and cancel and deep-copies selected semantic scope', () => {
    const v = {
        op: 'start',
        id: 1,
        format: 'json',
        scope: { filter: { transport: 'serial', query: 'abc' } },
    };
    const d = parse(v);
    assert.deepEqual(d, v);
    assert.notEqual((d as any).scope, v.scope);
    v.scope.filter.query = 'different';
    assert.equal((d as any).scope.filter.query, 'abc');
    assert.deepEqual(parse({ op: 'cancel', id: 2147483647 }), { op: 'cancel', id: 2147483647 });
});
test('refuses path, unknown operation, extras, missing scope and invalid bounded IDs', () => {
    for (const v of [
        { op: 'cancel', id: 1, path: '/tmp/x' },
        { op: 'start', id: 1, format: 'json', scope: { path: '/tmp/x' } },
        { op: 'start', id: 1, format: 'json', scope: { ids: ['x', 'x'] } },
        { op: 'start', id: 1, format: 'bin', scope: {} },
        { op: 'start', id: 1, format: 'json' },
        { op: 'cancel', id: 0 },
        { op: 'cancel', id: 2147483648 },
        { op: 'cancel', id: 1.5 },
        { op: 'cancel', id: '1' },
        { op: 'unknown', id: 1 },
    ])
        assert.throws(() => parse(v));
});
test('refuses nondata top-level requests without invoking accessors', () => {
    let calls = 0;
    assert.throws(() =>
        parse({
            get id() {
                calls++;
                return 1;
            },
            op: 'cancel',
        }),
    );
    assert.equal(calls, 0);
    assert.throws(() =>
        parse(Object.assign(Object.create({ format: 'json' }), { op: 'cancel', id: 1 })),
    );
});
