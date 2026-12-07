import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, symlink, realpath } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { test } from 'node:test';
import { verifyExpanded } from './verify-expanded.mjs';
import { inventoryMacPayload, macPayloadIdentity, sampleMacArchive } from './macos-payload-identity.mjs';

const classes = {zipQuarantine:'browser-marked',bundleQuarantine:'browser-event-matches'};
async function fixture(t) {
    const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'expanded-fixture-')));
    t.after(()=>rm(root,{force:true,recursive:true}));
    const archive=path.join(root,'Diagnostic-Hub-macos-arm64.zip');
    const app=path.join(root,'Diagnostic Hub.app');
    const asar=path.join(app,'Contents','Resources','app.asar');
    await mkdir(path.dirname(asar),{recursive:true});
    await mkdir(path.join(app,'Contents','MacOS'),{recursive:true});
    await writeFile(path.join(app,'Contents','Info.plist'),'inert info');
    await writeFile(asar,'inert payload');
    await writeFile(path.join(app,'Contents','MacOS','Diagnostic Hub'),'inert binary',{mode:0o700});
    await writeFile(archive,'inert archive identity fixture');
    const expected = await sampleMacArchive(archive);
    return {root, app, archive, asar, expected:{sha256:expected.sha256,size:expected.bytes,payloadIdentity:macPayloadIdentity(await inventoryMacPayload(app))}};
}
test('exact archive and expanded contents are locally bound, no launch credit',async(t)=>{
    const f=await fixture(t), x=await verifyExpanded(f.root,f.expected,classes);
    assert.equal(x.payloadIdentity.inventorySHA256,f.expected.payloadIdentity.inventorySHA256);
    assert.equal(x.bundleQuarantine,'browser-event-matches');
    for(const k of ['appLaunched','gatekeeperQualified','releaseAcceptance']) assert.equal(x[k],false);
});
test('missing marker stays absent; nonmatching marker stays distinct',async(t)=>{
    const f=await fixture(t);
    for(const c of ['absent','present-other'])
        assert.equal((await verifyExpanded(f.root,f.expected,{...classes,bundleQuarantine:c})).bundleQuarantine,c);
});
test('wrong ZIP, including same-size replacement, is refused',async(t)=>{
    const f=await fixture(t);
    await writeFile(f.archive,Buffer.alloc(f.expected.size,58));
    await assert.rejects(verifyExpanded(f.root,f.expected,classes));
});
test('changed payload and injected extra are refused',async(t)=>{
    const f=await fixture(t);
    await writeFile(f.asar,'inert flip!!!');
    await assert.rejects(verifyExpanded(f.root,f.expected,classes));
    await writeFile(f.asar,'inert payload');
    await writeFile(path.join(f.app,'extra'),'drift');
    await assert.rejects(verifyExpanded(f.root,f.expected,classes));
});
test('symlink substituted for expanded bundle is refused',async(t)=>{
    const f=await fixture(t);
    await rm(f.app,{force:true,recursive:true});
    await symlink('.',f.app);
    await assert.rejects(verifyExpanded(f.root,f.expected,classes));
});
test('missing browser marker and fabricated class labels are refused',async(t)=>{
    const f=await fixture(t);
    await assert.rejects(verifyExpanded(f.root,f.expected,{...classes,zipQuarantine:'absent'}));
    await assert.rejects(verifyExpanded(f.root,f.expected,{...classes,bundleQuarantine:'approved'}));
});
