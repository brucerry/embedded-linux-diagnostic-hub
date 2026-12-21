import assert from 'node:assert/strict';
import test from 'node:test';
import { bindMenuRecoveryReadLease } from '../electron/linux-menu-recovery-read-lease.ts';

function fixture() {
    const identity = { root: '/fixture', uid: 1000, key: 'a', token: 'b',
        owner: { pid: 2, startTicks: '1', executable: '/fixture/app' } };
    const handle = {};
    let live = structuredClone(identity), clock = 0;
    const read = bindMenuRecoveryReadLease(
        { current: async observed => { assert.equal(observed, handle); return live; } },
        { identity, handle },
        { startedMs: 0, deadlineMs: 5, now: () => clock },
    );
    return { read, changeToken: () => { live = {...live, token: 'different'}; },
        changeClock: (value: number) => { clock = value; } };
}
test('read-only observation preserves value only while the same lease is current', async () => {
    const f = fixture();
    assert.deepEqual(await f.read(async () => 42), {status:'observed', value:42});
});
test('changed identity before observation does not run its callback', async () => {
    const f = fixture();
    f.changeToken();
    let called = false;
    assert.deepEqual(await f.read(async () => {called=true;}), {status:'retain'});
    assert.equal(called, false);
});
test('post-read lease change or deadline suppresses all values and later reads', async () => {
    for (const mutate of [(f: ReturnType<typeof fixture>) => f.changeToken(),
        (f: ReturnType<typeof fixture>) => f.changeClock(5)]) {
        const f = fixture();
        assert.deepEqual(await f.read(async () => {mutate(f); return 42;}), {status:'retain'});
        let called = false;
        assert.deepEqual(await f.read(async () => {called=true;}), {status:'retain'});
        assert.equal(called, false);
    }
});
