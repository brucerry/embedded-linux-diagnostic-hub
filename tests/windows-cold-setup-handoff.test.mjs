import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { digest, hashFile } from '../scripts/lib/staged-artifact-gate.mjs';
import { WINDOWS_SETUP_ASSET, createWindowsSetupInfo } from '../scripts/lib/windows-setup-release.mjs';
import { bindWindowsColdSetup } from '../scripts/lib/windows-cold-setup-handoff.mjs';

test('Windows diagnostic is bound to exact Setup, descriptor, payload and captured observation', async (t) => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'hub-cold-handoff-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const paths = Object.fromEntries(['setup', 'descriptor', 'manifest', 'observation']
        .map((key) => [key, path.join(dir, key)]));
    const put = async (key, value) => {
        const raw = JSON.stringify(value);
        await writeFile(paths[key], raw);
        return digest(raw);
    };
    await writeFile(paths.setup, 'setup');
    const setup = await hashFile(paths.setup, WINDOWS_SETUP_ASSET);
    const sourceCommit = 'ab'.repeat(20), version = '0.6.0', appHash = 'cd'.repeat(32);
    const payloadManifestSHA256 = await put('manifest', { sourceCommit, layout: 'windows-nsis',
        files: [{path:'Diagnostic Hub.exe',sha256:appHash}, ...Array.from({length:71}, (_, i) => ({path:String(i)}))] });
    const descriptorSHA256 = await put('descriptor', createWindowsSetupInfo({version, commit:sourceCommit,
        asset:setup.name, sha256:setup.sha256, bytes:setup.bytes, payloadManifestSHA256}));
    const observation = {installObserved:true,finishObserved:true,appLaunched:true,setupStandard:true,
       appStandard:true,cleanAppExit:true,coldDefaultProfile:true,stderrEmpty:true,ownedAccountRemoved:true,
       autoLaunch:false,releaseAcceptance:false,previousCandidateByteMatch:false,setupExit:0,
       launchArgumentCount:0,runtimeOverrideCount:0,payloadFiles:72,source:sourceCommit,
       setupSHA256:setup.sha256,payloadManifestSHA256,installedAppSHA256:appHash};
    const observationSHA256 = await put('observation',observation);
    const selected = {sourceCommit,version,setup,descriptorSHA256,payloadManifestSHA256,observationSHA256};
    assert.equal((await bindWindowsColdSetup(paths, selected)).releaseAcceptance, false);

    await writeFile(paths.setup,'rehub');
    await assert.rejects(bindWindowsColdSetup(paths, selected), /Setup differs/);
    await writeFile(paths.setup,'setup');
    await assert.rejects(bindWindowsColdSetup(paths, {...selected, descriptorSHA256:'aa'.repeat(32)}), /selected digest/);
    await assert.rejects(bindWindowsColdSetup(paths, {...selected, sourceCommit:'fe'.repeat(20)}), /selected release/);
    for (const change of [{ownedAccountRemoved:false},{cleanAppExit:'true'}, {installedAppSHA256:'ef'.repeat(32)},
        {releaseAcceptance:true}, {newField:true}]) {
        const next = await put('observation', {...observation, ...change});
        await assert.rejects(bindWindowsColdSetup(paths, selected), /selected digest/);
        await assert.rejects(bindWindowsColdSetup(paths, {...selected,observationSHA256:next}));
    }
});
