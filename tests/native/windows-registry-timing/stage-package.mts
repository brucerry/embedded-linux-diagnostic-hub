// Diagnostic-only same-job packaged worker staging. No top-level IO or launch.
// Future reviewed authenticated workflow may call this exact function once after
// the actual stock package:win --dir path and independent archive/tool admission.
import assert from 'node:assert/strict';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, realpath, readdir, mkdir, readFile, copyFile } from 'node:fs/promises';
import { extractFile } from '@electron/asar';
import { inventoryWindowsSetupInput, revalidateWindowsSetupInput, writeSetupPayloadDescriptor } from '../../../scripts/lib/windows-setup-input.mjs';
import { verifyDesktopPackageBundles } from '../../../scripts/lib/desktop-package-bundles.mjs';
import { validateWindowsPayloadPackage } from '../../../scripts/lib/windows-setup-release.mjs';
import { validateInstallationManifest, INSTALLATION_PRODUCT, INSTALLATION_RECORD, INSTALLATION_MANIFEST } from '../../../shared/installation';
import { SETUP_PAYLOAD, SETUP_OWNER, SETUP_UNINSTALLER } from '../../../electron/installation-maintenance';

const reservedNames = [SETUP_PAYLOAD, INSTALLATION_RECORD, INSTALLATION_MANIFEST, SETUP_OWNER, SETUP_UNINSTALLER];
const sha = (raw: Buffer | string) => createHash('sha256').update(raw).digest('hex');
const hex = (s: string, n: number) => s.length === n && /^[a-f0-9]+(?![\s\S])/.test(s);
export async function stageRegistryTimingPackage(selected: Readonly<{
    nonce: string; commit: string; sourceTree: string; providerSHA256: string;
    archiveSHA256: string; archiveBytes: number;
}>) {
    assert.equal(process.platform,'win32');assert.equal(process.arch,'x64');
    assert.ok(hex(selected.nonce,64) && hex(selected.commit,40) && hex(selected.sourceTree,40) && hex(selected.providerSHA256,64));
    // Exact previously authenticated vendor subject bytes, but caller still
    // must prove current same-job archive custody and builder path separately.
    assert.equal(selected.archiveSHA256,'9b382492dcfee91f8f9e92c91f7972550a1b95d2299cac72279dab33a600d7db');
    assert.equal(selected.archiveBytes,157998329);
    const cwd = await realpath(process.cwd());
    assert.equal(cwd,path.resolve(process.cwd()));
    const root = path.join(cwd,'release','win-unpacked');
    const programData = process.env.ProgramData;
    assert.ok(programData && path.isAbsolute(programData) && path.resolve(programData)===programData);
    const stage = path.join(programData,'HubRegistryTiming-'+selected.nonce.slice(0,32));
    const target = path.join(stage,'payload');
    // Caller has independently made this exact fresh protected owner/SYSTEM directory.
    assert.equal(await realpath(stage),stage);
    const stageIdentity=await lstat(stage,{bigint:true});
    assert.ok(stageIdentity.isDirectory()&&!stageIdentity.isSymbolicLink()&&stageIdentity.ino>0n);
    assert.deepEqual(await readdir(stage),[]);
    assert.equal(await realpath(root),root);
    const providerFile=path.join(cwd,'electron','registry-timing-private.ts');
    assert.equal(sha(await readFile(providerFile)),selected.providerSHA256);
    const packageInfo=JSON.parse(await readFile(path.join(cwd,'package.json'),'utf8'));
    assert.equal(packageInfo.version,'0.6.0');
    const asar=path.join(root,'resources','app.asar');
    validateWindowsPayloadPackage(extractFile(asar,'package.json'),packageInfo.version);
    await verifyDesktopPackageBundles({
        readBuild:file=>readFile(path.join(cwd,file)),
        readPackaged:file=>extractFile(asar,file),
    });
    const initial=await inventoryWindowsSetupInput(root,{reservedNames});
    const manifest=validateInstallationManifest({
        schemaVersion:1,product:INSTALLATION_PRODUCT,layout:'windows-nsis',platform:'win32',arch:'x64',
        version:packageInfo.version,sourceCommit:selected.commit,entryPoint:'Diagnostic Hub.exe',files:initial.files,
    });
    const dirs=new Set<string>(['']);
    for(const file of manifest.files){
        const parts=file.path.split('/');
        for(let i=1;i<parts.length;i++)dirs.add(parts.slice(0,i).join('/'));
    }
    // Do not omit empty real package directories to make the holder pass.
    assert.deepEqual([...dirs].sort(),initial.directoryIdentities.map((d:{path:string})=>d.path).sort());
    await mkdir(target);
    for(const d of [...dirs].filter(Boolean).sort((a,b)=>a.split('/').length-b.split('/').length||a.localeCompare(b))){
        await mkdir(path.join(target,...d.split('/')));
    }
    for(const f of manifest.files)await copyFile(path.join(root,...f.path.split('/')),path.join(target,...f.path.split('/')),constants.COPYFILE_EXCL);
    await revalidateWindowsSetupInput(root,initial,{reservedNames});
    const staged=await inventoryWindowsSetupInput(target,{reservedNames});
    assert.deepEqual(staged.files,initial.files);assert.equal(staged.bytes,initial.bytes);
    const descriptor=JSON.stringify(manifest,null,2);
    const owned=await writeSetupPayloadDescriptor(target,SETUP_PAYLOAD,descriptor);
    await revalidateWindowsSetupInput(target,staged,{reservedNames,ownDescriptor:owned});
    await revalidateWindowsSetupInput(root,initial,{reservedNames});
    assert.equal(sha(await readFile(providerFile)),selected.providerSHA256);
    const after=await lstat(stage,{bigint:true});
    assert.ok(after.isDirectory()&&!after.isSymbolicLink()&&after.dev===stageIdentity.dev&&after.ino===stageIdentity.ino);
    assert.deepEqual(await readdir(stage),['payload']);
    return Object.freeze({
        schema:1,commit:selected.commit,sourceTree:selected.sourceTree,providerSHA256:selected.providerSHA256,
        archiveSHA256:selected.archiveSHA256,archiveBytes:selected.archiveBytes,
        stage,package:target,recordPath:path.join(stage,'registry-timing-plan.json'),
        descriptorBytes:Buffer.byteLength(descriptor),descriptorSHA256:sha(descriptor),
        payloadFiles:manifest.files.length,payloadBytes:initial.bytes,
        mainSHA256:sha(extractFile(path.join(target,'resources','app.asar'),'dist-electron/main.cjs')),
        preloadSHA256:sha(extractFile(path.join(target,'resources','app.asar'),'dist-electron/preload.cjs')),
        productRuntime:false,releaseAcceptance:false,
    });
}
