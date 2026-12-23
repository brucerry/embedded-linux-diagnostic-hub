import assert from 'node:assert/strict';
import { test } from 'node:test';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { compileFunction } from 'node:vm';
import { stripTypeScriptTypes } from 'node:module';
import { parseBusyControls, parseBusyForSetup, setupBusyScope } from './busy-protocol.mjs';

const exe='C:\\Owned\\payload\\Diagnostic Hub.exe';
const target='C:\\Owned\\profile\\Diagnostic Hub.exe';
const foreign='C:\\Foreign\\Diagnostic Hub.exe';
const time='2026-12-23T01:02:03.1234567Z';
const self={pid:10, executable:exe, createdAt:time};
const encode=(s)=>s.split('').map(c=>c.charCodeAt(0).toString(16).padStart(4,'0')).join('');
const row=(pid=10,p=exe,createdAt=time)=>'HUBPI1 LIVE '+pid+' '+createdAt+' '+encode(p);
const packet=(...lines)=>({status:0,stdout:['HUBPB1',...lines,''].join('\r\n')});
const check=(x)=>parseBusyControls(x,self,exe,target);

test('exact local positive with independently unobserved exact negative, no release authority',()=>{
    assert.deepEqual(check(packet(row(),row(20,foreign))),
        {positiveObserved:true,negativeUnseen:true,releaseAcceptance:false});
    assert.equal(check(packet(row(10,exe.toUpperCase()))).positiveObserved,true);
});
test('partial, observed negative, missing or mismatched positive, malformed and unknown refuse',()=>{
    for (const x of [
      packet(), packet(row(20,foreign)), packet(row(),row(20,target)), packet(row(10,foreign)),
      packet(row(10,exe,time.replace('7Z','6Z'))), packet(row(10,exe,'2026-02-30T01:02:03.1234567Z')),
      packet(row(),row()), packet(row(20,foreign),row()),
      packet(row(),row(20,'C:\\Other\\foo.exe')),
      packet(row(),row(20,'C:\\a\\..\\b\\Diagnostic Hub.exe')),
      packet(row(),row(20,'C:\\a.\\Diagnostic Hub.exe')),
      packet(row(),row('020',foreign)), packet(row(),row(0,foreign)),
      {status:2,stdout:packet(row()).stdout}, {status:0,stdout:packet(row()).stdout.slice(0,-1)},
      {status:0,stdout:packet(row()).stdout+'\r\n'},
      packet(...Array.from({length:17},(_,i)=>row(10+i,exe))),
    ]) assert.throws(()=>check(x));
});

test('Setup target decision uses strict fresh packet and pinned original worker identity',()=>{
    assert.equal(parseBusyForSetup(packet(row(),row(20,target)),self,exe,target),true);
    assert.equal(parseBusyForSetup(packet(row(),row(20,foreign)),self,exe,target),false);
    assert.equal(parseBusyForSetup(packet(row(),row(20,target.toUpperCase())),self,exe,target),true);
    for(const x of [
        packet(row(20,target)), packet(row(10,exe,time.replace('7Z','6Z')),row(20,target)),
        packet(row(),row(20,target),row(20,foreign)), packet(row(),row(20,'C:\\..\\malformed')),
        packet(row(),row(20,foreign)+'\r'), {status:2,stdout:packet(row(),row(20,target)).stdout},
    ]) assert.throws(()=>parseBusyForSetup(x,self,exe,target));
    assert.throws(()=>parseBusyForSetup(packet(row()),self,exe,exe));
});

test('only selected canonical root and one latched transaction UUID work pair are allowed',()=>{
    const root='C:\\Users\\Hub\\AppData\\Local\\HubObservedSetup-1001';
    const work='C:\\Users\\Hub\\AppData\\Local\\.DiagnosticHub-maintenance-0123456789abcdef0123';
    const first='12345678-1234-4234-9234-123456789012';
    const second='22345678-1234-4234-9234-123456789012';
    const select=setupBusyScope(root,work);
    assert.equal(select(root),root+'\\Diagnostic Hub.exe');
    assert.equal(select(work+'\\stage-'+first),work+'\\stage-'+first+'\\Diagnostic Hub.exe');
    assert.equal(select(work+'\\previous-'+first),work+'\\previous-'+first+'\\Diagnostic Hub.exe');
    assert.equal(select(root.toLowerCase()),root.toLowerCase()+'\\Diagnostic Hub.exe');
    for(const wrong of [
        root+'\\',root+'\\extra',work,work+'\\stage-'+second,work+'\\previous-'+second,
        work+'\\stage-'+first+'\\nested', work+'\\previous-'+first+'.',work+'\\other-'+first,
        root.replace('1001','1002'),work.replace('0123','9123')+'\\stage-'+first,work+'\\..\\'+root,
    ]) assert.throws(()=>select(wrong));
    for(const args of [['C:\\',work],[root,work+'\\'],[root,work.replace('Users','Foreign')]])
        assert.throws(()=>setupBusyScope(...args));
});

test('actual worker callback selects native on every marked slot, never falls back, and preserves unmarked CIM',async()=>{
    const source=readFileSync(new URL('../../../electron/setup-worker.ts',import.meta.url),'utf8');
    const anchor='            busy: async (root) => {';
    const end='\n            ownerAlive:';
    const offset=source.indexOf(anchor);
    assert.ok(offset>=0&&offset===source.lastIndexOf(anchor));
    const stop=source.indexOf(end,offset);
    const fragment=source.slice(offset,stop);
    assert.ok(fragment.endsWith('},'));
    const callback=stripTypeScriptTypes('const callback=({\n'+fragment+'\n}).busy;');
    const compiled=compileFunction(callback+'\nreturn callback;',[
        'useNativeBusy','busyScope','diagnosticNativeSelf','diagnosticNativeSelfVerified','diagnosticNativePin',
        'diagnosticWin32SetupBusy','request','ps','quote','same','path','recheckBusyStage','completedNativeRootBusy',
        'completedNativeStageBusy','completedNativePreviousBusy',
    ]);
    const root='C:\\Users\\Hub\\AppData\\Local\\HubObservedSetup-10001';
    const work='C:\\Users\\Hub\\AppData\\Local\\.DiagnosticHub-maintenance-0123456789abcdef0123';
    const uuid='12345678-1234-4234-9234-123456789012';
    const slots=[root,root,work+'\\stage-'+uuid,work+'\\previous-'+uuid,work+'\\stage-'+uuid];
    let native=0,cim=0;
    const make=(marked, options={})=>compiled(
        marked,setupBusyScope(root,work),options.missing?undefined:self,!options.missing,'a'.repeat(64),
        async (pin,identity,file,mark)=>{
            native++;
            assert.equal(pin,'a'.repeat(64));assert.equal(identity,self);
            assert.equal(file,path.win32.join(slots[(native-1)%slots.length],'Diagnostic Hub.exe'));
            mark('identity-shape');
            if(options.fail) throw Error('Synthetic native refusal.');
            return false;
        },
        marked?{diagnosticAttempt:'1',root}:{},
        ()=>{cim++;return '[]';}, x=>x,
        (a,b)=>a.toLowerCase()===b.toLowerCase(),path.win32,undefined,0,false,false,
    );
    const active=make(true);
    for(const slot of slots) assert.equal(await active(slot),false);
    assert.deepEqual([native,cim],[5,0]);
    await assert.rejects(make(true,{missing:true})(root));
    await assert.rejects(make(true,{fail:true})(root),/Synthetic native refusal/);
    assert.deepEqual([native,cim],[6,0]);
    assert.equal(await make(false)(root),false);
    assert.deepEqual([native,cim],[6,1]);
    const fenceStart=source.indexOf('        if (useNativeBusy && (completedNativeRootBusy');
    const fenceEnd=source.indexOf('        diagnosticStage = diagnosticNativeSelfVerified',fenceStart);
    assert.ok(fenceStart>=0&&fenceEnd>fenceStart);
    const fence=compileFunction(source.slice(fenceStart,fenceEnd),[
        'useNativeBusy','completedNativeRootBusy','completedNativeStageBusy','completedNativePreviousBusy',
        'diagnosticNativeSelfVerified',
    ]);
    assert.doesNotThrow(()=>fence(true,2,true,true,true));
    assert.doesNotThrow(()=>fence(false,0,false,false,false));
    for(const args of [[true,1,true,true,true],[true,2,false,true,true],
        [true,2,true,false,true],[true,2,true,true,false]]) assert.throws(()=>fence(...args));
});
