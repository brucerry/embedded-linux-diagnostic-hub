'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {setTimeout:delay}=require('node:timers/promises');
function checked(file, hash, size) {
    assert.equal(fs.realpathSync.native(file),file);
    const stat=fs.lstatSync(file);
    assert.ok(stat.isFile() && stat.nlink===1 && stat.size>0 && stat.size<=16777216);
    if(size) assert.equal(stat.size,size);
    assert.equal(createHash('sha256').update(fs.readFileSync(file)).digest('hex'),hash);
}
async function main() {
    const [commit,tree,run,sid,exeHash,bytes,addonHash,version]=process.argv.slice(2);
    assert.equal(process.platform,'win32');assert.equal(process.arch,'x64');
    for(const h of [commit,tree]) assert.match(h,/^[a-f0-9]{40}$/);
    for(const h of [exeHash,addonHash])assert.match(h,/^[a-f0-9]{64}$/);
    assert.match(run,/^[1-9][0-9]{0,20}$/);
    assert.match(sid,/^S-1-5-21-[0-9-]+$/);
    assert.equal(version,'0.6.0');
    const root=fs.realpathSync.native(__dirname),exe=path.join(root,'where.exe'), addon=path.join(root,'windows_installer_authority.node');
    assert.equal(root,__dirname);
    assert.match(path.basename(root),/^HubAssistedSetupCI-[a-f0-9]{32}$/);
    assert.ok(!fs.existsSync(path.join(root,'Diagnostic-Hub-Windows-x64-Setup.exe')));
    const target=path.join(fs.realpathSync.native(process.env.LOCALAPPDATA),'HubObservedSetup-'+run);
    assert.ok(!fs.existsSync(target));
    checked(exe,exeHash,Number(bytes)); checked(addon,addonHash);
    const native=require(addon), outputs=[];
    for(const variant of [1,2,3,4]){
        console.log('HUB_ASSISTED_SETUP_PATH_CANARY_PHASE variant='+variant);
        const owner=native.prepareSetupCreatePathCanary({root,bytes:Number(bytes),sha256:exeHash,expectedInstallRoot:target,variant});
        const invoke=async key=>{const result=await native[key](owner);return typeof result==='string'?JSON.parse(result):result};
        const pinned=await invoke('pinSetup');
        assert.deepEqual([pinned.name,pinned.sha256,pinned.bytes],['where.exe',exeHash,Number(bytes)]);
        await invoke('acquireSetupLifetime');
        let launched;
        try { launched=await invoke('launchSetupProcess'); }
        catch(e){
            const system=e?.setupSystemError;
            assert.match(e?.message??'',/^WINDOWS_NATIVE_CREATE_PROCESS_FAILED_RETAINED$/);
            assert.equal(e?.setupLaunchPhase,'win32-create');
            assert.ok([2,3,5,6,50,87,123,126,193,206,267,577,740,1314,1326,1385,1450,1816].includes(system));
            const terminal=await invoke('sampleSetupProcess');
            assert.deepEqual([terminal.creationAttempted,terminal.creationReturned,terminal.createdByThisOwner,terminal.unconfirmedHandleOutput,terminal.pid],[true,true,false,false,null]);
            const retired=await invoke('releaseSetupHandles');
            assert.equal(retired.ownedHandlesClosed,true);assert.equal(retired.retainedUnknown,false);
            outputs.push({variant,created:false,system});
            console.log('HUB_ASSISTED_SETUP_PATH_CANARY variant='+variant+' created=0 win32='+system);
            continue;
        }
        assert.ok(launched.createdByThisOwner && launched.processHandleRetained && launched.threadHandleRetained);
        assert.match(launched.creationTime100ns,/^[1-9]\d+$/);
        let retired;
        for(let n=0;n<50;n++){
            const sample=await invoke('sampleSetupProcess');
            assert.equal(sample.creationTime100ns,launched.creationTime100ns); assert.equal(sample.pid,launched.pid);
            const streams=await invoke('drainSetupStdio');
            if(sample.processExitObserved && streams.stdout.eof && streams.stderr.eof && !streams.stdout.overflow && !streams.stderr.overflow) {
                assert.ok(Number.isInteger(sample.exitCode));
                retired=await invoke('releaseSetupHandles'); break;
            }
            await delay(100);
        }
        assert.ok(retired?.ownedHandlesClosed && !retired.retainedUnknown);
        outputs.push({variant,created:true,system:0});
        console.log('HUB_ASSISTED_SETUP_PATH_CANARY variant='+variant+' created=1 win32=0');
    }
    assert.equal(outputs.length,4);assert.ok(!fs.existsSync(target));
    console.log('HUB_ASSISTED_SETUP_PATH_CANARY_COMPLETE_NO_INSTALLER');
    // A complete matrix is a real pass only if every requested creation and retirement passed.
    if (outputs.some(row => !row.created)) process.exitCode=1;
}
main().catch(()=>{console.error('HUB_ASSISTED_SETUP_PATH_CANARY_NONPASS');process.exitCode=1;});
