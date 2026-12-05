import assert from 'node:assert/strict';
import { test } from 'node:test';
import path from 'node:path';
import os from 'node:os';
import { mkdtemp, mkdir, writeFile, symlink, realpath, rm } from 'node:fs/promises';
import { captureRealProfile, admitRealPreservation, PUBLIC_PORTABLE_BYTES } from './portable-real-profile.mjs';
import { PUBLIC_PORTABLE_SHA } from './portable-coexistence.mjs';
async function fixture(t){
    const work=await mkdtemp(path.join(await realpath(os.tmpdir()),'hub-real-profile-fixture-'));
    t.after(()=>rm(work,{recursive:true,force:true}));
    await mkdir(path.join(work,'Default'));
    await writeFile(path.join(work,'Local State'),'{"browser":{"profile":true}}');
    await writeFile(path.join(work,'Preferences'),'{"profile":{"exit_type":"Normal"}}');
    return work;
}
const next=()=>({profileIdentity:'1'.repeat(64),installationPolicy:'dedicated',portableHash:PUBLIC_PORTABLE_SHA,portableBytes:PUBLIC_PORTABLE_BYTES,
    portableLaunchedStandard:true,portableClosed:true,setupLaunchedStandard:true,installedClosed:true,profilesDisjoint:true});
test('legacy naturally shaped profile preserved with separate new profile',async t=>{
    const w=await fixture(t),p=await captureRealProfile(w);
    const a=admitRealPreservation(p,await captureRealProfile(w),next());
    assert.equal(a.oldProfilePreserved,true);assert.equal(a.credentialsMigrated,false);assert.equal(a.setupUpgradeTested,false);
});
test('missing or edited preferences cannot claim preservation',async t=>{
    const w=await fixture(t),p=await captureRealProfile(w),q=path.join(w,'Preferences');
    await writeFile(q,'{"different":true}');
    assert.throws(()=>admitRealPreservation(p,{...p,preferencesSHA256:'0'.repeat(64)},next()));
    assert.notDeepEqual(await captureRealProfile(w),p);
    await rm(q);await assert.rejects(()=>captureRealProfile(w));
});
test('denies a linked preferences file or invented migration',async t=>{
    const w=await fixture(t),p=await captureRealProfile(w),q=path.join(w,'Preferences');
    assert.throws(()=>admitRealPreservation(p,p,{...next(),profileIdentity:p.profileIdentity}));
    assert.throws(()=>admitRealPreservation(p,p,{...next(),portableLaunchedStandard:false}));
    assert.throws(()=>admitRealPreservation(p,p,{...next(),portableBytes:5}));
    const alias=path.join(w,'alias');
    await rm(q);await writeFile(alias,'{"fixture":true}');
    if(process.platform!=='win32'){await symlink(alias,q);await assert.rejects(()=>captureRealProfile(w));}
});
test('canonical owned fixture creation does not weaken alias refusal',async t=>{
    const w=await fixture(t),owned=path.join(w,'owned-parent'),alias=path.join(w,'short-parent');
    await mkdir(owned);
    await symlink(owned,alias,process.platform==='win32'?'junction':'dir');
    const viaAlias=await mkdtemp(path.join(alias,'child-'));
    await writeFile(path.join(viaAlias,'Local State'),'{"ready":true}');
    await writeFile(path.join(viaAlias,'Preferences'),'{"ready":true}');
    await assert.rejects(()=>captureRealProfile(viaAlias));
    const canonical=await realpath(viaAlias);
    const admitted=await captureRealProfile(canonical);
    assert.ok(admitted.preferencesSHA256);
});
