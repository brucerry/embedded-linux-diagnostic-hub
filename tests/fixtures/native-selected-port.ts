import assert from 'node:assert/strict';

type Caller = Readonly<{owner: object; profile: object; frame: object}>;
type Export = Caller & Readonly<{id: number; format: string; scope: unknown}>;
type Settlement = Caller & Readonly<{
    id: number; router: string; registry: string; ownedReaders: number; ownedWriters: number;
}>;
const captureId = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
function ids(value: unknown) {
    assert.ok(Array.isArray(value) && value.length > 0 && value.length <= 1000);
    const checked = value.map(id => {
        assert.ok(typeof id === 'string' && captureId.test(id));
        return id;
    });
    assert.equal(new Set(checked).size, checked.length);
    return checked.sort();
}

/** Private diagnostic sequencing only. Caller facts must be supplied by native main. */
export function createNativeSelectedExportPort(expected: Caller) {
    const {owner, profile, frame} = expected;
    const seen = new Set<number>();
    let active: {selected: string[]; id: number | null; delivered: boolean} | null = null;
    const match = (caller: Caller) => {
        assert.equal(caller.owner, owner);
        assert.equal(caller.profile, profile);
        assert.equal(caller.frame, frame);
    };
    return Object.freeze({
        arm(selected: readonly string[]) {
            assert.equal(active, null, 'A private export is unresolved.');
            active = {selected: ids(selected), id: null, delivered: false};
        },
        observeRequest(request: Export) {
            match(request);
            assert.ok(active && active.id === null);
            assert.ok(Number.isSafeInteger(request.id) && request.id > 0 && !seen.has(request.id));
            assert.equal(request.format, 'json');
            assert.ok(request.scope && typeof request.scope === 'object' &&
                [Object.prototype, null].includes(Object.getPrototypeOf(request.scope)));
            assert.deepEqual(Reflect.ownKeys(request.scope).sort(), ['ids', 'title']);
            assert.equal((request.scope as {title: unknown}).title,'Selected Serial captures');
            assert.deepEqual(ids((request.scope as {ids: unknown}).ids), active.selected);
            active.id = request.id;
            seen.add(request.id);
        },
        acknowledgeTestDestination(caller: Caller, id: number) {
            match(caller);
            assert.ok(active && active.id === id && !active.delivered);
            active.delivered = true;
        },
        retire(observation: Settlement) {
            match(observation);
            assert.ok(active && active.id === observation.id && active.delivered);
            assert.deepEqual([observation.router, observation.registry,
                observation.ownedReaders, observation.ownedWriters], ['idle', 'idle', 0, 0]);
            active = null;
        },
    });
}
