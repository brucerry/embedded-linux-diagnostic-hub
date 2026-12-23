'use strict';
const assert = require('node:assert/strict');
const { stripTypeScriptTypes } = require('node:module');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { test } = require('node:test');
const { compileFunction } = require('node:vm');
const { terminalCategory, workerEnvironment, witnessBytes, stdoutState, observeStdout,
    classifyStdout, stdoutRefusalCode } = require('./busy-only.cjs');
const finished = {
    late:false, spawnError:false, streamError:false, stderr:false, overflow:false,
    exitCode:0, exitSignal:null, closeCode:0, closeSignal:null,
};
test('worker transport and retirement require actual matching zero/nonsignal custody', () => {
    assert.equal(terminalCategory(finished), null);
    for (const [d, expected] of [
        [{late:true},'deadline'], [{spawnError:true},'launch-event'], [{streamError:true},'stream'],
        [{stderr:true},'stderr'], [{overflow:true},'output-bound'], [{exitCode:undefined},'retirement'],
        [{closeCode:1},'retirement'], [{exitSignal:'SIGTERM'},'retirement'],
        [{closeSignal:'SIGTERM'},'retirement'], [{exitCode:1,closeCode:1},'exit'],
    ]) assert.equal(terminalCategory({...finished,...d}), 'native-busy-worker-' + expected);
    assert.deepEqual(workerEnvironment({WINDIR:'trusted', temp:'owned', ELECTRON_RUN_AS_NODE:'1',
        ELECTRON_NO_ATTACH_CONSOLE:'bad', NODE_OPTIONS:'bad', PATH:'bad'}),
        {WINDIR:'trusted', temp:'owned', ELECTRON_NO_ATTACH_CONSOLE:'1'});
});
const nonce = 'a'.repeat(64), manifest = 'b'.repeat(64), pid = 1234;
const fakeRoot = 'C:\\runner\\hub-busy-worker-profile';
const observerSource = stripTypeScriptTypes(readFileSync(resolve(__dirname,
    '../../electron/windows-busy-observer-only.ts'), 'utf8'))
    .replace(/^import [^\n]+;$/gm, '').replaceAll('export ', '') + '\nreturn observePackagedWin32BusyOnly;';
const compile = compileFunction(observerSource, ['path','physicalFS','assertPlainAncestors',
    'diagnosticWin32BusyControls','HUB_DIAGNOSTIC_NATIVE_BUSY_ONLY','HUB_DIAGNOSTIC_IDENTITY_SHA','process']);
const controllerSource = readFileSync(resolve(__dirname, 'busy-only.cjs'), 'utf8');
function instantiate(fs, realpath) {
    const native = require('node:fs'), module = { exports:{} };
    const scoped = (key) => key === 'node:fs' ? {...native, promises:fs, realpathSync:{ native:realpath }} : require(key);
    compileFunction(controllerSource, ['require','module','__dirname'])(scoped, module, __dirname);
    return module.exports;
}
const missing = () => Object.assign(Error('private'), {code:'ENOENT'});
function dir(ino=5n) {
    return { dev:4n, ino, isDirectory:()=>true, isSymbolicLink:()=>false };
}
function fake(o={}) {
    const phases=[],codes=[]; let packet; let opened=0, closed=0, checked=0, sync=0, postimages=0;
    const phase=(current)=>phases.push(current);
    const argv=['binary','--hub-busy-witness-nonce='+nonce,'--hub-busy-witness-manifest='+manifest];
    if (o.duplicate) argv.push(argv[1]);
    const process={ platform:'win32',arch:'x64',pid,argv,versions:{electron:o.version??'44.5.1'} };
    const app={ isPackaged:true, whenReady:async()=>{}, commandLine:{
        hasSwitch:()=>false, getSwitchValue:(key)=>({'user-data-dir':fakeRoot,
            'hub-busy-witness-nonce':nonce,'hub-busy-witness-manifest':manifest}[key]),
    }};
    const realpath=(p)=>p;
    const workerStat=()=>({dev:4n,ino:6n,nlink:1n,mode:0n,size:BigInt(packet?.length??0),
        mtimeNs:packet?20n:10n,ctimeNs:packet?21n:11n,isFile:()=>true,isSymbolicLink:()=>false});
    let fdReads=0;
    const workerFS={ realpathSync:{native:realpath}, promises:{
        lstat:async (p)=>{
            if (p===fakeRoot) return dir(o.replacedProfile&&checked>0?99n:5n);
            if (p===fakeRoot+'\\hub-native-busy-witness.json'&&opened) {
                const replace=o.replaceBeforeWrite&&!packet||o.replaceAfterSync&&sync||o.replaceAfterClose&&closed;
                return {...workerStat(),ino:replace?19n:6n};
            }
            throw missing();
        },
        open:async (p, flag, mode)=>{
            assert.equal(p, fakeRoot+'\\hub-native-busy-witness.json');
            assert.equal(flag,'wx'); assert.equal(mode,0o600); opened++;
            if (o.already) throw Error('preexisting');
            return { stat:async()=>{ fdReads++; return {...workerStat(),mtimeNs:o.unstableDescriptor&&fdReads===3?30n:workerStat().mtimeNs}; },
                writeFile:async (b)=>{packet=b;}, sync:async()=>{sync++;},
                close:async()=>{closed++; if(o.closeFailure)throw Error('close failure');} };
        },
    }};
    const controls=async (_sha, negative)=>{
        checked++;
        assert.equal(negative, fakeRoot+'\\Diagnostic Hub.exe');
        return {positiveObserved:true,negativeUnseen:!o.badControl,releaseAcceptance:false};
    };
    const worker=compile(require('node:path'),workerFS,async()=>{},controls,true,manifest,process);
    return { process, run:()=>worker(app), inspect:async (change={})=>{
        let given=change.bytes===undefined?packet:change.bytes;
        const stat={dev:4n,ino:6n,mode:0n,nlink:change.link?2n:1n,mtimeNs:10n,ctimeNs:11n,
            size:BigInt(given?.length??0),isFile:()=>true,isSymbolicLink:()=>false};
        const controller=instantiate({
            lstat:async(p)=>p===fakeRoot?dir(change.profile?9n:5n):
                p.endsWith('Diagnostic Hub.exe')?(change.negativePresent?stat:Promise.reject(missing())):
                given?stat:Promise.reject(missing()),
            open:async(_p,flag)=>{assert.equal(flag,'r');return {
                stat:async()=>({...stat,ino:change.swap?9n:stat.ino}),
                read:async(b)=>{given.copy(b);return {bytesRead:given.length};},close:async()=>{},
            };},
        },realpath);
        return controller.verifyOwnedClosure({workerPid:change.pid??pid,stdoutBytes:change.stdout??0,
            stdoutClassification:change.classification},
            fakeRoot,[4n,5n],nonce,manifest,phase,async()=>{
                postimages++;
                if(change.postimage)throw Error('postimage');
            },(code)=>codes.push(code));
    }, data:()=>({packet,phases,codes,opened,closed,checked,sync,postimages}) };
}
test('real worker source and controller source agree on private exclusive proof, followed by postimage',async()=>{
    const f=fake();await f.run();assert.equal(await f.inspect(),'quiet');
    const d=f.data();
    assert.deepEqual(d.packet,witnessBytes(nonce,manifest,pid));
    assert.deepEqual([d.checked,d.opened,d.sync,d.closed,d.postimages],[1,1,1,1,1]);
    assert.equal(f.process.exitCode,undefined);
});
test('worker refuses duplicate arg, missing control, replaced profile, preexisting file or failed close',async()=>{
    for (const changes of [{duplicate:true},{badControl:true},{replacedProfile:true},{already:true},
        {closeFailure:true},{replaceBeforeWrite:true},{replaceAfterSync:true},{replaceAfterClose:true},
        {unstableDescriptor:true},{version:'44.5.2'}]) {
        const f=fake(changes);await f.run();assert.equal(f.process.exitCode,1);
        if (!changes.closeFailure && !changes.replaceAfterSync && !changes.replaceAfterClose &&
            !changes.unstableDescriptor) assert.equal(f.data().packet,undefined);
        if(changes.duplicate||changes.version)assert.equal(f.data().checked,0);
    }
});
test('readback checks exact file, profile, direct pid and strict postimage-before-output order',async()=>{
    for (const changes of [{bytes:null},{bytes:witnessBytes('d'.repeat(64),manifest,pid)},
        {bytes:witnessBytes(nonce,'c'.repeat(64),pid)},{pid:4321},{swap:true},{link:true},{profile:true},{negativePresent:true},
        {bytes:Buffer.concat([witnessBytes(nonce,manifest,pid),Buffer.from('x')])},
        {stdout:1},{stdout:128},{postimage:true},{stdout:1,postimage:true},
        {pid:4321,stdout:1},{negativePresent:true,stdout:1}]) {
        const f=fake();await f.run();await assert.rejects(f.inspect(changes));
        const d=f.data();
        const witnessRejected = changes.pid || changes.negativePresent ||
            changes.bytes !== undefined || changes.swap || changes.link || changes.profile;
        assert.equal(d.phases.at(-1),witnessRejected?'native-busy-witness-file-refused':
            changes.postimage?'native-busy-inventory-after':'native-busy-output-other-stable');
        assert.equal(d.postimages,witnessRejected?0:1);
        if (!witnessRejected && !changes.postimage) {
            assert.deepEqual(d.phases.slice(-2),
                ['native-busy-inventory-after','native-busy-output-other-stable']);
        }
    }
});

// Finite stream comparison uses ephemeral synthetic chunks only. Delivery
// means controller event ordering, not when a process produced the bytes.
test('only exact pre-exit startup CRLF can pass; all other bounded nonempty stdout refuses',async()=>{
    const positive='HUB_PACKAGED_WIN32_BUSY_OBSERVER positive=owned negative=unseen releaseAcceptance=false';
    const refused='HUB_PACKAGED_WIN32_BUSY_OBSERVER_REFUSED releaseAcceptance=false';
    const classify=(chunks)=>{
        const state=stdoutState();let seen=0;
        for (const [chunk,exitObserved] of chunks) {
            observeStdout(state,chunk,seen,exitObserved);seen+=chunk.length;
            assert(seen<=128);
        }
        return {seen,classification:classifyStdout(state,seen)};
    };
    assert.deepEqual(classify([[Buffer.alloc(0),false]]),{seen:0,classification:null});
    const cases=[];
    for(const [line,kind] of [[positive,'LEGACY_POSITIVE'],[refused,'LEGACY_REFUSED']])
        for(const ending of ['\n','\r\n']){
            const raw=Buffer.from(line+ending,'ascii');
            for(const split of [1,raw.length-1])
                cases.push([[[raw.subarray(0,split),false],[raw.subarray(split),true]],kind,'BOTH']);
            cases.push([[[raw,true]],kind,'POST_EXIT']);
        }
    cases.push(
        [[[Buffer.from([13,10]),false]],'EXACT_CRLF','PRE_EXIT'],
        [[[Buffer.from([13]),false],[Buffer.from([10]),false]],'EXACT_CRLF','PRE_EXIT'],
        [[[Buffer.from([13]),false],[Buffer.from([10]),true]],'EXACT_CRLF','BOTH'],
        [[[Buffer.from([13,10]),true]],'EXACT_CRLF','POST_EXIT'],
        [[[Buffer.from([10]),false]],'WHITESPACE','PRE_EXIT'],
        [[[Buffer.from([13,10,13,10]),false]],'WHITESPACE','PRE_EXIT'],
        [[[Buffer.from([13,10,32]),false]],'WHITESPACE','PRE_EXIT'],
        [[[Buffer.from(' \r\n\t'),false]],'WHITESPACE','PRE_EXIT'],
        [[[Buffer.from(' '),false],[Buffer.from('\r\n'),true]],'WHITESPACE','BOTH'],
        [[[Buffer.from([0]),true]],'CONTROL','POST_EXIT'],
        [[[Buffer.from([127]),false]],'CONTROL','PRE_EXIT'],
        [[[Buffer.from('arbitrary'),false]],'OTHER','PRE_EXIT'],
        [[[Buffer.from([0xff]),true]],'OTHER','POST_EXIT'],
        [[[Buffer.from(positive),false]],'OTHER','PRE_EXIT'],
        [[[Buffer.from(positive+'\nextra'),false]],'OTHER','PRE_EXIT'],
        [[[Buffer.from(refused+'\r\n'),false],[Buffer.from(' '),true]],'OTHER','BOTH']);
    for(const [chunks,kind,delivery] of cases){
        const result=classify(chunks),expected='OUT_'+kind+'_'+delivery;
        assert.deepEqual(result.classification,{kind,delivery});
        assert.equal(stdoutRefusalCode(result.classification),expected);
        const f=fake();await f.run();
        const check=f.inspect({stdout:result.seen,classification:result.classification});
        if(kind==='EXACT_CRLF'&&delivery==='PRE_EXIT') {
            assert.equal(await check,'exact-startup-newline');
            assert.deepEqual(f.data().codes,[]);
        } else {
            await assert.rejects(check);
            assert.deepEqual(f.data().codes,[expected]);
        }
        assert.equal(f.data().postimages,1);
    }
    for(const classification of [null,{}, {kind:'OTHER',delivery:'private'}, {kind:'private',delivery:'PRE_EXIT'}])
        assert.equal(stdoutRefusalCode(classification),'OTHER');
    for(const bytes of [1,3,128]) {
        const f=fake();await f.run();
        await assert.rejects(f.inspect({stdout:bytes,classification:{kind:'EXACT_CRLF',delivery:'PRE_EXIT'}}));
    }
    for(const change of [{postimage:true},{pid:4321},{negativePresent:true}]){
        const f=fake();await f.run();await assert.rejects(f.inspect({...change,stdout:2,classification:{kind:'EXACT_CRLF',delivery:'PRE_EXIT'}}));
        assert.deepEqual(f.data().codes,[]);
    }
});
