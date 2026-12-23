'use strict';
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { setTimeout: sleep } = require('node:timers/promises');
const stage = __dirname;
const name = 'Diagnostic-Hub-Windows-x64-Setup.exe';
const entry = 'Diagnostic Hub.exe';
const descriptor = 'diagnostic-hub-setup-payload.json';
const manifest = '.diagnostic-hub-release.json';
const record = '.diagnostic-hub-installation.json';
const ownerFile = '.diagnostic-hub-ownership.json';
const removal = 'Uninstall Diagnostic Hub.exe';
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const safeName = /^[^<>:"|?*\\\x00-\x1f\x7f]+$/;
const hashPattern = /^[a-f0-9]{64}$/;
const samePath = (a, b) => typeof a === 'string' && a.toLowerCase() === b.toLowerCase();
function plain(name, directory = false) {
    const stat = fs.lstatSync(name, { bigint: true });
    assert.ok(!stat.isSymbolicLink() && (directory ? stat.isDirectory() : stat.isFile() && stat.nlink === 1n));
    assert.ok(samePath(fs.realpathSync.native(name), name));
    return stat;
}
function identity(file, max = 2147483648, retain = false) {
    const before = plain(file);
    const stamp = s => [s.dev,s.ino,s.mode,s.nlink,s.size,s.mtimeNs,s.ctimeNs];
    assert.ok(before.size >= 0 && before.size <= BigInt(max));
    const fd = fs.openSync(file, 'r');
    try {
        const after = fs.fstatSync(fd, { bigint: true });
        assert.deepEqual(stamp(after),stamp(before));
        const h = createHash('sha256'), block = Buffer.allocUnsafe(65536), result = [];
        let sum = 0;
        for (;;) {
            const count = fs.readSync(fd, block, 0, block.length, null);
            if (!count) break;
            sum += count;
            assert.ok(sum <= max && BigInt(sum) <= before.size);
            const chunk = block.subarray(0, count);
            h.update(chunk);
            if (retain) result.push(Buffer.from(chunk));
        }
        assert.equal(BigInt(sum), before.size);
        assert.deepEqual(stamp(fs.fstatSync(fd, { bigint:true })),stamp(before));
        assert.deepEqual(stamp(plain(file)),stamp(before));
        return { bytes: sum, sha256: h.digest('hex'), ...(retain ? { body: Buffer.concat(result) } : {}) };
    } finally { fs.closeSync(fd); }
}
const json = (file, max = 16384) => {
    const data = identity(file, max, true);
    return { value: JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data.body)), ...data };
};
function isMissing(file) {
    try { fs.lstatSync(file); return false; }
    catch (e) { if (e.code === 'ENOENT') return true; throw e; }
}
function inventory(root, expected, metadata) {
    const seen = new Set(), queue = [''], prefixes = new Set();
    for (const rel of [...expected.keys(), ...metadata])
        for (let i = rel.indexOf('/'); i >= 0; i = rel.indexOf('/', i + 1)) prefixes.add(rel.slice(0, i));
    for (const current of queue) {
        assert.ok(queue.length < 20000 && seen.size < 20000);
        const dir = path.join(root, current); plain(dir, true);
        for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
            const rel = current ? current + '/' + item.name : item.name, abs = path.join(root, rel);
            if (prefixes.has(rel)) { plain(abs, true); queue.push(rel); }
            else {
                assert.ok(!seen.has(rel)); seen.add(rel);
                const exp = expected.get(rel);
                if (exp) assert.deepEqual(identity(abs, exp.bytes), { bytes: exp.bytes, sha256: exp.sha256 });
                else { assert.ok(metadata.includes(rel)); plain(abs); }
            }
        }
    }
    assert.deepEqual([...seen].sort(), [...expected.keys(), ...metadata].sort());
}
function files(rows) {
    assert.ok(Array.isArray(rows) && rows.length > 0 && rows.length < 20000);
    const by = new Map(), insensitive = new Set();
    for (const x of rows) {
        assert.equal(x.kind, 'file');
        assert.ok(typeof x.path === 'string' && x.path.length <= 1024 && x.path.split('/').every(s =>
            safeName.test(s) && s !== '.' && s !== '..' && !s.endsWith('.') && !s.endsWith(' ') && !/^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\..*)?$/i.test(s)));
        assert.ok(!insensitive.has(x.path.toLowerCase()));
        insensitive.add(x.path.toLowerCase());
        assert.ok(Number.isSafeInteger(x.bytes) && x.bytes >= 0 && x.bytes <= 2147483648);
        assert.match(x.sha256, hashPattern);
        by.set(x.path, x);
    }
    /* A bounded complete package comparison, never only EXE/ASAR. */
    assert.ok(by.has(entry) && by.has('resources/app.asar'));
    return by;
}
// Classic IDD_VERIFY has only IDC_STR. The pinned modern resource has
// exactly IDC_STR (1030), a nontext SS_ICON (-1), and loading static (76).
// These labels describe observation only, never control activation.
function startupProgress(visible){
    const labels=['nsis-verifying','nsis-unpacking'];
    const progress=visible.filter(x=>x.className==='static'&&x.controlId===1030&&labels.includes(x.label));
    if(progress.length!==1)return null;
    if(visible.length===1)return progress[0].label;
    if(visible.length!==3)return null;
    const icon=visible.filter(x=>x.className==='static'&&x.controlId===-1&&x.label==='nsis-verify-icon');
    const loading=visible.filter(x=>x.className==='static'&&x.controlId===76&&x.label==='nsis-loading-label');
    return icon.length===1&&loading.length===1?progress[0].label:null;
}
function passiveFault(problem){
    const allowed=new Set(['SETUP_CREATED_PROCESS_REQUIRED','SETUP_CAPABILITY_REQUIRED','SETUP_CONTROL_STORAGE_REQUIRED','SETUP_WINDOW_ENUMERATION_LIMIT',
        'SETUP_DIALOG_CHANGED','SETUP_CLASS_UNCONFIRMED','SETUP_CALLBACK_UNCONFIRMED','SETUP_CONTROL_CHANGED','SETUP_CONTROL_LIMIT',
        'SETUP_CONTROL_PROCESS_CHANGED','SETUP_CONTROL_REPEATED','SETUP_CONTROL_ID_BOUND','SETUP_CONTROL_STYLE_UNCONFIRMED',
        'SETUP_CONTROL_TEXT_UNCONFIRMED','SETUP_CONTROL_TEXT_BOUND','SETUP_DIALOG_ENUMERATION_UNCONFIRMED',
        'SETUP_ROOT_ENDED_DURING_SAMPLE','SETUP_CONTROL_SAMPLE_LIMIT','CANCELLED_RETAINED','ERR_ASSERTION']);
    return [problem?.code,problem?.message].find(x=>allowed.has(x))??'OTHER';
}
// Failure-only observations cannot return to the install workflow. Every native
// operation here is read-only and uses the already retained process owner.
async function passiveLateStartup(invoke, bound, root, wait=sleep, now=()=>performance.now(), emit=console.log) {
    const started=now(), seen=new Set();
    let stop='deadline',op='sample-process';
    const record=category=>{
        if(seen.has(category))return;
        seen.add(category);
        const bin=Math.max(2,Math.min(30,Math.ceil((now()-started)/2000)*2));
        emit('HUB_ASSISTED_SETUP_PASSIVE category='+category+' bin='+bin);
    };
    // Stop issuing read operations at 28 seconds, reserving time for a final
    // bounded observation to return. The original host's 115s cap is unchanged.
    const boundedRead=async(op)=>{
        const remaining=30000-(now()-started);
        if(remaining<=0)throw Error('PASSIVE_DEADLINE');
        let timer;
        try{return await Promise.race([invoke(op),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('PASSIVE_DEADLINE')),remaining);})]);}
        finally{clearTimeout(timer);}
    };
    for(let i=0;i<14&&now()-started<28000;i++){
        await wait(2000);
        if(now()-started>=30000)break;
        try {
            op='sample-process';const process=await boundedRead('sampleSetupProcess');
            try{bound(process,!process.processExitObserved);}catch{record('identity-mismatch');stop='identity-mismatch';break;}
            if(process.processExitObserved){record('root-exited');stop='root-exited';break;}
            op='observe-controls';const s=await boundedRead('observeSetupControls');
            try{bound(s.root);}catch{record('identity-mismatch');stop='identity-mismatch';break;}
            if(s.reason==='no-root-dialog'){record('absent');continue;}
            if(s.reason==='ambiguous-root-dialog'){record('ambiguous');continue;}
            if(s.reason!=='sampled'||s.association!=='owned-root-dialog'||s.rootWindow?.pid!==root.pid||
                !/^[1-9][0-9]{0,19}$/.test(s.rootWindow.handle)||!Array.isArray(s.controls)){
                record('identity-mismatch');stop='identity-mismatch';break;
            }
            const visible=s.controls.filter(x=>x.visible);
            const nextId=visible.filter(x=>x.controlId===1);
            const next=nextId.filter(x=>x.enabled&&x.className==='button'&&x.label==='next');
            const caption=visible.filter(x=>x.className==='static'&&x.label==='welcome-body');
            const readonly=visible.filter(x=>x.className==='static'&&
                ['stock-refused-architecture','stock-refused-windows-version','stock-refused-allusers','nsis-temp-error'].includes(x.label));
            const category=nextId.length===1&&next.length===1&&caption.length===1?'welcome':
                startupProgress(visible)??(readonly.length===1?readonly[0].label:'owned-unclassified');
            record(category);
            if(category==='welcome'){stop='late-welcome';break;}
        }catch(problem){
            if(problem?.message==='PASSIVE_DEADLINE')stop='deadline';
            else{record('sampling-failure');emit('HUB_ASSISTED_SETUP_PASSIVE op='+op+' fault='+passiveFault(problem));stop='sampling-failure';}
            break;
        }
    }
    emit('HUB_ASSISTED_SETUP_PASSIVE stop='+stop+' acceptance=nonpass');
}
let phase;
function enter(value) {
    phase = value;
    console.log('HUB_ASSISTED_SETUP_NODE_PHASE ' + value);
}
enter('preflight');
async function main() {
    const [commit, tree, run, sid, setupSha, setupBytes, addonSha, expectedVersion] = process.argv.slice(2);
    assert.equal(process.platform, 'win32'); assert.equal(process.arch, 'x64');
    for (const hex of [commit, tree]) assert.match(hex, /^[a-f0-9]{40}$/);
    for (const hex of [setupSha, addonSha]) assert.match(hex, hashPattern);
    assert.match(run, /^[1-9][0-9]{0,20}$/);
    assert.match(sid, /^S-1-5-21-[0-9-]+$/);
    assert.match(expectedVersion, /^\d+\.\d+\.\d+(?:-[a-z0-9.-]+)?$/i);
    const home = fs.realpathSync.native(process.env.USERPROFILE);
    const local = fs.realpathSync.native(process.env.LOCALAPPDATA);
    const roaming = fs.realpathSync.native(process.env.APPDATA);
    const temp = fs.realpathSync.native(process.env.TEMP);
    for (const dir of [home, local, roaming, temp, stage]) plain(dir, true);
    assert.ok(samePath(local, path.join(home, 'AppData', 'Local')) &&
      samePath(roaming, path.join(home, 'AppData', 'Roaming')) &&
      samePath(temp, path.join(local, 'Temp')));
    const target = path.join(local, 'HubObservedSetup-' + run);
    assert.ok(target.length <= 220 && isMissing(target));
    const archive = path.join(stage,name), addonPath = path.join(stage,'windows_installer_authority.node');
    assert.deepEqual(identity(archive), { bytes: Number(setupBytes), sha256: setupSha });
    assert.equal(identity(addonPath, 16777216).sha256, addonSha);
    const info = json(archive + '.info.json').value;
    assert.deepEqual(Object.keys(info).sort(), ['schemaVersion','product','platform','arch','version','commit','asset','bytes','sha256','payloadManifestSHA256'].sort());
    for (const [k,v] of Object.entries({schemaVersion:1,product:'dev.diagnostichub.desktop',platform:'win32',arch:'x64',
        version:expectedVersion,commit,asset:name,bytes:Number(setupBytes),sha256:setupSha})) assert.equal(info[k],v);
    assert.match(info.payloadManifestSHA256, hashPattern);
    const native = require(addonPath);
    const cap = native.prepareSetupInstall({ root: stage, bytes: info.bytes, sha256: setupSha, expectedInstallRoot: target });
    const invoke = async op => { const raw = await native[op](cap); return typeof raw === 'string' ? JSON.parse(raw) : raw; };
    enter('native-pin');
    await invoke('pinSetup'); await invoke('acquireSetupLifetime');
    enter('native-launch');
    let root;
    try {
        root = await invoke('launchSetupProcess');
        assert.ok(root.createdByThisOwner && root.processHandleRetained && !root.processExitObserved);
        assert.match(root.creationTime100ns, /^[1-9]\d+$/);
        assert.ok(Number.isSafeInteger(root.pid) && root.pid > 0);
    } catch (problem) {
        const stage = /^(?:precheck|environment|token|stdio|win32-create|handle-adoption|root-sample)$/.test(problem?.setupLaunchPhase)
            ? problem.setupLaunchPhase : 'unknown';
        const system = [0,2,3,5,6,50,87,123,126,193,206,267,577,740,1314,1326,1385,1450,1816].includes(problem?.setupSystemError)
            ? problem.setupSystemError : 'OTHER';
        console.error('HUB_ASSISTED_SETUP_LAUNCH_NATIVE stage='+stage+' win32='+system);
        let custody='unverified';
        try {
            const terminal = await invoke('sampleSetupProcess');
            if (terminal.unconfirmedHandleOutput || (terminal.creationAttempted && !terminal.creationReturned))
                custody='creation-unknown';
            else if (!terminal.createdByThisOwner && terminal.pid === null && !terminal.processHandleRetained && !terminal.threadHandleRetained) {
                custody='not-created';
                // Native release independently verifies terminal authority and never closes a live process.
                const released = await invoke('releaseSetupHandles');
                if (released.ownedHandlesClosed && !released.retainedUnknown) custody='never-created-observer-released';
            } else if (terminal.processExitObserved) {
                custody='early-exit';
                const observed = await invoke('observeSetupCallbacks');
                if (observed.stdoutEOF && observed.stderrEOF) {
                    const released = await invoke('releaseSetupHandles');
                    if (released.ownedHandlesClosed && !released.retainedUnknown) custody='early-exit-observer-released';
                }
            } else if (terminal.createdByThisOwner) custody='live-retained';
        } catch {
            // No force, fallback, close retry, or unknown lifecycle claim.
        }
        console.error('HUB_ASSISTED_SETUP_LAUNCH_CUSTODY '+custody);
        throw problem;
    }
    const bound = (candidate, live = true) => {
        assert.equal(candidate.pid, root.pid); assert.equal(candidate.creationTime100ns, root.creationTime100ns);
        assert.ok(candidate.createdByThisOwner && candidate.processHandleRetained);
        assert.equal(candidate.processExitObserved, !live);
    };
    let samples = 0;
    async function observePage(marker, button) {
        for (let attempt = 0; attempt < 5 && samples < 25; attempt++) {
            await sleep(600); samples++;
            let s;
            try { s = await invoke('observeSetupControls'); }
            catch (problem) {
                if (marker === 'welcome-body') console.log('HUB_ASSISTED_SETUP_WELCOME sample='+String(attempt+1)+' dialog=sampling-failure nextId=0 nextMatch=0 captionMatch=0');
                throw problem;
            }
            try { bound(s.root); }
            catch (problem) {
                if (marker === 'welcome-body') console.log('HUB_ASSISTED_SETUP_WELCOME sample='+String(attempt+1)+' dialog=identity-mismatch nextId=0 nextMatch=0 captionMatch=0');
                throw problem;
            }
            if (marker === 'welcome-body') {
                const dialog = s.reason === 'no-root-dialog' ? 'absent' :
                    s.reason === 'ambiguous-root-dialog' ? 'ambiguous' :
                    s.reason === 'sampled' && s.association === 'owned-root-dialog' &&
                        s.rootWindow?.pid === root.pid && /^[1-9][0-9]{0,19}$/.test(s.rootWindow.handle)
                        ? 'owned-32770' : 'identity-mismatch';
                const rows = dialog === 'owned-32770' && Array.isArray(s.controls) ? s.controls : [];
                const nextId = rows.filter(x => x.visible && x.controlId === 1);
                const next = nextId.filter(x => x.enabled && x.className === 'button' && x.label === 'next');
                const caption = rows.filter(x => x.visible && x.className === 'static' && x.label === 'welcome-body');
                const visible = rows.filter(x => x.visible);
                const readonly = visible.filter(x => x.className === 'static' &&
                    ['stock-refused-architecture','stock-refused-windows-version','stock-refused-allusers','nsis-temp-error'].includes(x.label));
                const startup = startupProgress(visible) ?? (readonly.length===1?readonly[0].label:'unclassified');
                const count = a => a.length === 0 ? '0' : a.length === 1 ? '1' : '2plus';
                console.log('HUB_ASSISTED_SETUP_WELCOME sample='+String(attempt+1)+' dialog='+dialog+
                    ' nextId='+count(nextId)+' nextMatch='+count(next)+' captionMatch='+count(caption)+' startup='+startup);
            }
            if (s.reason === 'no-root-dialog') continue;
            assert.equal(s.association,'owned-root-dialog'); assert.equal(s.rootWindow.pid,root.pid);
            const b = s.controls.filter(x=>x.visible && x.controlId === 1);
            assert.ok(b.length <= 1);
            const captions = s.controls.filter(x=>x.visible && x.className === 'static' && x.label === marker);
            assert.ok(captions.length <= 1);
            if (b.length === 1 && b[0].enabled && b[0].label === button && b[0].className === 'button' &&
                (!marker || captions.length === 1)) return;
        }
        throw Error(marker === 'welcome-body' ? 'SETUP_WELCOME_NOT_OBSERVED' : 'Owned expected page not observed');
    }
    for (const [i, marker] of ['welcome-body','application-location','options-maintenance'].entries()) {
        enter(marker);
        try { await observePage(marker,'next'); }
        catch(problem) {
            if(marker==='welcome-body'&&problem?.message==='SETUP_WELCOME_NOT_OBSERVED'){
                console.log('HUB_ASSISTED_SETUP_PASSIVE failure-latched=SETUP_WELCOME_NOT_OBSERVED');
                try{await passiveLateStartup(invoke,bound,root);}catch{/* original nonpass preserved */}
            }
            throw problem; // irreversible: no Next, Review, Finish or postimage after failure
        }
        assert.ok(isMissing(target));
        const x = await invoke('requestSetupNext'); bound(x.root);
        assert.deepEqual([x.action,x.phase,x.messageReturned],['next',i,true]);
    }
    enter('review'); await observePage('review','install'); assert.ok(isMissing(target));
    const install = await invoke('requestSetupReviewApply'); bound(install.root);
    assert.equal(install.action,'review-install'); assert.equal(install.messageReturned,true);
    enter('finish');
    // Worker copying may legitimately need much longer than a page transition.
    await sleep(30000);
    await observePage(null,'finish');
    const mid = await invoke('observeSetupCallbacks'); bound(mid.root);
    assert.ok(mid.reviewMessageReturned && mid.reviewLeaveReported && mid.installWorkerOkReported && !mid.finishLeaveReported);
    const finish = await invoke('requestSetupFinish'); bound(finish.root,!finish.root.processExitObserved);
    assert.equal(finish.action,'finish'); assert.equal(finish.messageReturned,true);
    enter('normal-exit');
    let closed;
    for (let i = 0; i < 20; i++) {
        await sleep(300);
        const result = await invoke('sampleSetupProcess');
        if (result.processExitObserved) { closed = result; break; }
        bound(result);
    }
    assert.ok(closed); bound(closed,false); assert.equal(closed.exitCode,0);
    enter('callback-retirement');
    const final = await invoke('observeSetupCallbacks'); bound(final.root,false);
    assert.ok(final.finishMessageReturned && final.finishLeaveReported && final.reviewLeaveReported && final.installWorkerOkReported);
    assert.deepEqual(final.reportedFrames.map(x=>x.event), ['review-leave','install-worker-ok','finish-leave']);
    enter('handle-release');
    await invoke('releaseSetupHandles');
    enter('postimage');
    const candidate = json(path.join(target, descriptor), 4194304), installed = json(path.join(target, manifest), 4194304);
    assert.equal(candidate.sha256, info.payloadManifestSHA256);
    const { files: sourceFiles, ...sourceMeta } = candidate.value, {files: installedFiles, ...installedMeta} = installed.value;
    assert.deepEqual(sourceMeta, {schemaVersion:1,product:'dev.diagnostichub.desktop',layout:'windows-nsis',platform:'win32',arch:'x64',version:info.version,sourceCommit:commit,entryPoint:entry});
    assert.deepEqual(installedMeta,sourceMeta);
    const source = files(sourceFiles), actual = files(installedFiles);
    assert.equal(actual.size,source.size + 2);
    assert.ok(!source.has(descriptor) && !source.has(removal) && !source.has(ownerFile) && !source.has(manifest) && !source.has(record));
    for (const [k,v] of source) assert.deepEqual(actual.get(k),v);
    assert.deepEqual(actual.get(descriptor),{kind:'file',path:descriptor,bytes:candidate.bytes,sha256:candidate.sha256});
    assert.ok(actual.has(removal));
    inventory(target,actual,[manifest,ownerFile,record]);
    const observedRecord=json(path.join(target, record)), observedOwner=json(path.join(target, ownerFile));
    const r=observedRecord.value, o=observedOwner.value, id=r.installationId;
    assert.match(id,/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/);
    assert.deepEqual(r,{schemaVersion:1,product:sourceMeta.product,installationId:id,manifestSHA256:installed.sha256,profile:'dedicated'});
    assert.equal(o.schemaVersion,1); assert.equal(o.product,r.product); assert.equal(o.installationId,id);
    assert.equal(o.root,target); assert.deepEqual(o.options,{startMenu:true,desktop:false,launch:false});
    assert.ok(Array.isArray(o.integrations) && o.integrations.length===2);
    const label='Diagnostic Hub ('+id.slice(0,8)+').lnk';
    const menu=path.join(roaming,'Microsoft','Windows','Start Menu','Programs','Diagnostic Hub',label);
    enter('integrations');
    const shell = path.join(process.env.WINDIR,'System32','WindowsPowerShell','v1.0','powershell.exe');
    const observe = spawnSync(shell,['-NoProfile','-NonInteractive','-File',path.join(stage,'integrations.ps1'),'-ExpectedSid',sid,'-InstallId',id,'-Menu',menu],{encoding:'utf8',timeout:12000,maxBuffer:8192,windowsHide:true});
    assert.equal(observe.status,0); assert.equal(observe.stderr,'');
    const live=JSON.parse(observe.stdout);
    assert.deepEqual(live.shortcut,{target:path.join(target,entry),cwd:target});
    const values={DisplayName:'Diagnostic Hub '+info.version+' ('+id.slice(0,8)+')',DisplayVersion:info.version,
        Publisher:'Diagnostic Hub contributors',InstallLocation:target,DisplayIcon:path.join(target,entry),
        UninstallString:'"'+path.join(target,removal)+'" /ROOT="'+target+'"',NoModify:'1',NoRepair:'1'};
    assert.deepEqual(live.values,values);
    assert.deepEqual(o.integrations,[{kind:'shortcut',path:menu,sha256:identity(menu,1048576).sha256},{kind:'registry',path:live.key,values}]);
    assert.deepEqual(identity(archive), {bytes:info.bytes,sha256:setupSha});
    console.log('HUB_ASSISTED_SETUP_DIAGNOSTIC '+JSON.stringify({commit,tree,run,version:info.version,setupSha,payloadManifestSha:candidate.sha256,
       installedManifestSha:installed.sha256,payloadMembers:actual.size,reviewObserved:true,normalSetupExit:true,startMenuVerified:true,hkcuVerified:true,dedicatedProfileDeclared:true,applicationLaunched:false,releaseAcceptance:false}));
}
main().catch((problem)=>{
    // Only existing finite native reason codes; never print the Error message or values.
    const nativeCode = /^(?:WINDOWS_NATIVE_)?(?:CAP|SETUP|NATIVE|HOST|CREATE|CREATED|STDIO|HANDLE|CANCELLED|ASYNC|TOKEN|PIPE|DRIVE|LAUNCH|PROCESS|VOLUME|ATTR|WAIT)_[A-Z0-9_]{1,80}$/;
    const code = [problem?.code,problem?.message].find(value => typeof value === 'string' && nativeCode.test(value))
        ?? (problem?.code === 'ERR_ASSERTION' ? 'ERR_ASSERTION' : 'OTHER');
    console.error('HUB_ASSISTED_SETUP_FAILURE phase='+phase+' code='+code);
    process.exitCode=1;
});
