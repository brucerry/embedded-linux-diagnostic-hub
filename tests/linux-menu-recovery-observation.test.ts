import assert from 'node:assert/strict';
import test from 'node:test';
import { observeLinuxMenuRecovery } from '../electron/linux-menu-recovery-observation.ts';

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
