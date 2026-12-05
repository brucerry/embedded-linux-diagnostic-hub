import assert from 'node:assert/strict';
import test from 'node:test';
import os from 'node:os';
import path from 'node:path';
import {mkdtemp,writeFile,link,symlink,rm,realpath} from 'node:fs/promises';
import {admitCoexistence,snapshotOwnedProfile,PUBLIC_PORTABLE_SHA} from './portable-coexistence.mjs';
const h=x=>x.repeat(64);
function fixture() {
    const expected={accountSHA256:h('a'),source:'b'.repeat(40),setupSHA256:h('c'),payloadManifestSHA256:h('d')};
    const bytes={entries:2,bytes:8,sha256:h('e')};
    const trial={...expected,prior:{version:'0.5.2',executableBefore:PUBLIC_PORTABLE_SHA,executableAfter:PUBLIC_PORTABLE_SHA,
        profileIdentity:h('1'),before:{...bytes},after:{...bytes},evidence:'launched-verified-portable',launchedStandard:true,normalExit:true},
        next:{version:'0.6.0',installedAppSHA256:h('2'),profileIdentity:h('3'),installedStandard:true,launchedStandard:true,normalExit:true,profilesDisjoint:true}};
    return {expected,trial};
}
test('valid receipt preserves diagnostic-only scope',()=>{
    const {expected,trial}=fixture();
    const r=admitCoexistence(trial,expected);
    assert.equal(r.oldProfileBytesUnchanged,true);
    assert.equal(r.setupUpgradeTested||r.rollbackTested||r.releaseAcceptance,false);
    trial.prior.evidence='seeded-fixture';
    assert.throws(()=>admitCoexistence(trial,expected));
    trial.prior.launchedStandard=trial.prior.normalExit=false;
    assert.equal(admitCoexistence(trial,expected).priorEvidence,'seeded-fixture');
});
for(const [name,mutate] of [
    ['different old bytes',x=>x.prior.executableAfter=h('a')],
    ['mutated old profile',x=>x.prior.after.sha256=h('d')],
    ['different account',x=>x.accountSHA256=h('f')],
    ['different setup',x=>x.setupSHA256=h('f')],
    ['reused profile',x=>x.next.profileIdentity=x.prior.profileIdentity],
    ['overlapping profile directories',x=>x.next.profilesDisjoint=false],
    ['missing standard token evidence',x=>delete x.next.installedStandard],
    ['no normal exit',x=>x.next.normalExit=false],
    ['private path in receipt',x=>x.prior.path='C:/Profiles/User']
]) test('refuses '+name,()=>{const {expected,trial}=fixture();mutate(trial);assert.throws(()=>admitCoexistence(trial,expected));});
test('real owned fixture snapshots detect mutation, reject aliases and spare unowned files',async()=>{
    // On the Windows runner TEMP may use a DOS 8.3 alias. Canonicalize only the
    // fixture's known parent before making an owned directory, not the files
    // being verified; the production-profile alias checks must stay strict.
    const dir=await mkdtemp(path.join(await realpath(os.tmpdir()),'hub-v060-portable-'));
    try {
        const f=path.join(dir,'settings.json');
        await writeFile(f,'old');
        const one=await snapshotOwnedProfile(dir);
        assert.deepEqual(await snapshotOwnedProfile(dir),one);
        await writeFile(f,'new');
        assert.notDeepEqual(await snapshotOwnedProfile(dir),one);
        const alias=path.join(dir,'alias');
        await link(f,alias);
        await assert.rejects(snapshotOwnedProfile(dir));
        await rm(alias);
        await symlink(f,alias);
        await assert.rejects(snapshotOwnedProfile(dir));
    } finally {await rm(dir,{recursive:true,force:true});}
});
