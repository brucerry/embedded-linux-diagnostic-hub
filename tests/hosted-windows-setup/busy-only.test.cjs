'use strict';
const assert = require('node:assert/strict');
const { stripTypeScriptTypes } = require('node:module');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { test } = require('node:test');
const { compileFunction } = require('node:vm');
const { terminalCategory, workerEnvironment, witnessBytes } = require('./busy-only.cjs');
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
    const phases=[]; let packet; let opened=0, closed=0, checked=0, sync=0, postimages=0;
    const phase=(current)=>phases.push(current);
    const argv=['binary','--hub-busy-witness-nonce='+nonce,'--hub-busy-witness-manifest='+manifest];
    if (o.duplicate) argv.push(argv[1]);
    const process={ platform:'win32',arch:'x64',pid,argv };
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
        return controller.verifyOwnedClosure({workerPid:change.pid??pid,stdoutBytes:change.stdout??0},
            fakeRoot,[4n,5n],nonce,manifest,phase,async()=>{
                postimages++;
                if(change.postimage)throw Error('postimage');
            });
    }, data:()=>({packet,phases,opened,closed,checked,sync,postimages}) };
}
test('real worker source and controller source agree on private exclusive proof, followed by postimage',async()=>{
    const f=fake();await f.run();await f.inspect();
    const d=f.data();
    assert.deepEqual(d.packet,witnessBytes(nonce,manifest,pid));
    assert.deepEqual([d.checked,d.opened,d.sync,d.closed,d.postimages],[1,1,1,1,1]);
    assert.equal(f.process.exitCode,undefined);
});
test('worker refuses duplicate arg, missing control, replaced profile, preexisting file or failed close',async()=>{
    for (const changes of [{duplicate:true},{badControl:true},{replacedProfile:true},{already:true},
        {closeFailure:true},{replaceBeforeWrite:true},{replaceAfterSync:true},{replaceAfterClose:true},
        {unstableDescriptor:true}]) {
        const f=fake(changes);await f.run();assert.equal(f.process.exitCode,1);
        if (!changes.closeFailure && !changes.replaceAfterSync && !changes.replaceAfterClose &&
            !changes.unstableDescriptor) assert.equal(f.data().packet,undefined);
        if(changes.duplicate)assert.equal(f.data().checked,0);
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
