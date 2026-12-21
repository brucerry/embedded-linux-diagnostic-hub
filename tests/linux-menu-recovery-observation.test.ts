import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { observeLinuxMenuRecovery, observeLinuxMenuRecoveryFromIntent } from '../electron/linux-menu-recovery-observation.ts';

const digest = 'a'.repeat(64);
const good = { original: 'verified-absent', staging: 'exact-owned', intentSHA256: digest } as const;
function fixture() {
    const identity = {root:'/fixture',uid:1000,key:'k',token:'current',
        owner:{pid:2,startTicks:'1',executable:'/fixture/app'}};
    const lease = {identity,handle:{}};
    let token = identity.token;
    const kernel = {current: async () => ({...identity,token})};
    const window = {startedMs:0,deadlineMs:9,now:()=>1};
    return {
        assessIntent: (
            digest: string,
            port: Parameters<typeof observeLinuxMenuRecoveryFromIntent>[5],
        ) => observeLinuxMenuRecoveryFromIntent(kernel, lease, window, 'move-issued', digest, port),
        changed:()=> {token='changed';},
        assess:(observe: Parameters<typeof observeLinuxMenuRecovery>[5]) =>
            observeLinuxMenuRecovery(kernel,lease,window,'move-issued',digest,observe),
    };
}
test('observes two stable slot samples under the exact product reservation', async () => {
    const f=fixture(); let samples=0;
    assert.equal(await f.assess(async()=>{samples++;return good;}),'staged-observed');
    assert.equal(samples,2);
});
test('a changed stored intent stops at the first mismatched sample', async () => {
    const f=fixture(); let samples=0;
    assert.equal(await f.assess(async()=>{samples++;return {...good,intentSHA256:'b'.repeat(64)};}),'retain');
    assert.equal(samples,1);
});
test('a matching snapshot cannot be returned after loss of the live reservation', async () => {
    const f=fixture();
    assert.equal(await f.assess(async()=>{f.changed();return good;}),'retain');
});
test('two observations cannot hide an intervening foreign shortcut', async () => {
    const f=fixture(); let samples=0;
    assert.equal(await f.assess(async()=>++samples===1?good:{...good,original:'foreign'}),'retain');
});

test('recovery compares independently reviewed bytes with a persisted intent', async () => {
    const temp = await mkdtemp(join(tmpdir(), 'hub-menu-intent-'));
    const file = join(temp, 'intent.json');
    const original = Buffer.from('{"action":"remove","version":1}');
    const expected = createHash('sha256').update(original).digest('hex');
    let slots = 0;
    const f = fixture();
    const port = {
        readIntent: () => readFile(file),
        readSlots: async () => {
            slots++;
            return { original: good.original, staging: good.staging };
        },
    };
    try {
        await writeFile(file, original, { mode: 0o600 });
        assert.equal(await f.assessIntent(expected, port), 'staged-observed');
        assert.equal(slots, 2);
        await writeFile(file, Buffer.from('{"action":"remove","version":2}'));
        assert.equal(await f.assessIntent(expected, port), 'retain');
        assert.equal(slots, 2);
        await writeFile(file, original);
        assert.equal(await f.assessIntent(expected, {
            ...port,
            readSlots: async () => {
                await writeFile(file, Buffer.from('{"action":"remove","version":3}'));
                return port.readSlots();
            },
        }), 'retain');
        assert.equal(slots, 3);
    } finally {
        await rm(temp, { recursive: true, force: true });
    }
});

test('missing intent or a read error cannot authorize opening shortcut slots', async () => {
    for (const readIntent of [async () => null, async () => { throw Error('read failed'); }]) {
        let slotReads = 0;
        const result = await fixture().assessIntent(digest, {
            readIntent,
            readSlots: async () => {
                slotReads++;
                return { original: good.original, staging: good.staging };
            },
        });
        assert.equal(result, 'retain');
        assert.equal(slotReads, 0);
    }
});
