import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync,mkdtempSync,rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseStockLine,stockOwnedRow,assertStockEOF, ownedEndpointLine } from './fixtures/windows-stock-native-owned-protocol.mjs';
const bound='{"kind":"bound","main":{"pid":12,"created":"123","imageVerified":true},"renderer":{"pid":14,"created":"124","imageVerified":true}}';
const sample='{"kind":"sample","main":{"pid":12,"created":"123","imageVerified":true,"workingSetBytes":100,"privateCommitBytes":120},"renderer":{"pid":14,"created":"124","imageVerified":true,"workingSetBytes":200,"privateCommitBytes":210}}';
const ids={main:12,renderer:14,mainCreated:'123',rendererCreated:'124'};
test('exact two actor identities, counters and managed families',()=>{
    const b=parseStockLine(bound,'bound',ids);
    assert.equal(b.main.created,'123');
    const s=parseStockLine(sample,'sample',ids);
    const m=stockOwnedRow(s.main,{probe:'electron-main-process-memoryUsage',usedSize:10,totalSize:20,externalBytes:3,arrayBuffersBytes:2},'main');
    const r=stockOwnedRow(s.renderer,{probe:'renderer-CDP-Runtime.getHeapUsage',usedSize:10,totalSize:20},'window-renderer');
    assert.equal(m.rssBytes,100);assert.equal(m.privateCommitBytes,120);assert.equal(r.externalBytes,null);assert.equal(r.arrayBuffersBytes,null);
    assert.doesNotThrow(()=>parseStockLine('{"kind":"wrong-instance"}','wrong-instance',ids));
    assert.doesNotThrow(()=>parseStockLine('{"kind":"retired","main":"exited-instance","renderer":"exited-instance"}','retired',ids));
});
test('wrong pid, creation, unverified image, overflow, malformed/extra fields refuse',()=>{
    for(const bad of [sample.replace('"pid":12','"pid":999'),sample.replace('"created":"124"','"created":"125"'),sample.replace('true','false'),sample.replace('100','9007199254740992'),sample.replace('120','0'),sample+'extra',sample.replace('"pid":12','"pid":12,"pid":12')])
        assert.throws(()=>parseStockLine(bad,'sample',ids));
    assert.throws(()=>parseStockLine(bound.replace('"created":"124"','"created":"122"'),'bound',ids));
    assert.throws(()=>parseStockLine('{"kind":"retired","main":"different-instance","renderer":"exited-instance"}','retired',ids));
});
test('retained native handles, parent before open, no forced cleanup',()=>{
    const cpp=readFileSync(new URL('./fixtures/windows-stock-memory-native.cc',import.meta.url),'utf8');
    const driver=readFileSync(new URL('./native-windows-stock-held-observer.diagnostic.mts',import.meta.url),'utf8');
    assert.ok(cpp.indexOf('require(parentPid(mainPid)==owner && parentPid(rendererPid)==mainPid)')<cpp.indexOf('Actor main(mainPid),renderer(rendererPid)'));
    assert.match(cpp,/ownBirth<main\.created && main\.created<renderer\.created/);
    assert.match(cpp,/requireRoleToken\(renderer\.h\.h,true\)/);
    assert.match(cpp,/IsTokenRestricted\(token\.h\)/);
    assert.match(cpp,/S-1-16-4096/);
    assert.match(cpp,/S-1-16-0/);
    assert.match(cpp,/WaitForMultipleObjects\(2,retiredHandles,TRUE,14000\)/);
    assert.match(cpp,/requireRetired\(main\);requireRetired\(renderer\)/);
    assert.doesNotMatch(cpp,/TerminateProcess|SeDebugPrivilege|TOKEN_ADJUST_PRIVILEGES/);
    assert.match(driver,/spawn\(executable,\['--inspect=127\.0\.0\.1:0','--remote-debugging-address=127\.0\.0\.1','--remote-debugging-port=0'/);
    assert.match(driver,/shell:false/);
    assert.match(driver,/x\.type==='Tab'&&x\.sandboxed===true/);
    assert.match(driver,/ownerVerified&&nativeBound&&!quitSubmitted/);
    assert.match(driver,/Promise\.all\(\[helperClosed,port\.finish\(\)\]\),15000\)/);
    assert.doesNotMatch(driver,/child\.kill\(|app\.close\(|\.terminate\(/);
});

test('hosted candidate exact parent, shipping pins and private receipt only',()=>{
    const w=readFileSync(new URL('../.github/workflows/v060-windows-stock-memory.yml',import.meta.url),'utf8');
    for(const pin of ['137f88ed20c0c1eac1c79676329566ae4361db8d','f9a60d0100b077cea45ade31b00f1c934ed7e238','3cb5b163c1d690979713bc72eda6d73c2c5b6da3','1bcbb04834eb3b49a2f8b78112e5a4e2c69313cd','fdd0228ec17d7bba656e184cd2ed753f4e582077','e8a6c0df246d79144fd7a6a8be97a87ee36efccc'])
        assert.ok(w.includes(pin));
    assert.ok(w.indexOf('[HubHostedTargetToken]::Observe($child)')<w.indexOf("WriteLine('RUN_HUB_STOCK_MEMORY '+$observed.createdFileTime)"));
    assert.match(w,/release\/win-unpacked/);
    assert.match(w,/package-windows-portable\.mjs/);
    assert.match(w,/run verify:package/);
    assert.match(w,/stock-win-unpacked-EXE-ASAR-diagnostic/);
    assert.doesNotMatch(w,/upload-artifact|Stop-Process|\.Kill\(/);
});

test('retired response requires actual stream EOF, not only current empty buffer',()=>{
    assert.doesNotThrow(()=>assertStockEOF('',{done:true,value:undefined}));
    assert.throws(()=>assertStockEOF('unexpected',{done:true,value:undefined}));
    assert.throws(()=>assertStockEOF('',{done:false,value:Buffer.from('unexpected trailing bytes')}));
    assert.throws(()=>assertStockEOF('',{done:false,value:Buffer.alloc(0)}));
});

test('private phase witness is failure-only and passive closure cannot qualify',()=>{
    const w=readFileSync(new URL('../.github/workflows/v060-windows-stock-memory.yml',import.meta.url),'utf8');
    const driver=readFileSync(new URL('./native-windows-stock-held-observer.diagnostic.mts',import.meta.url),'utf8');
    for(const tag of ['passive-deadline-child-running','passive-deadline-stream-eof','stream-output-cap','exact-result','HUB_WINDOWS_STOCK_WRAPPER_CLOSURE=nonpass'])assert.ok(w.includes(tag));
    assert.match(w,/ElapsedMilliseconds -lt 130000/);
    assert.match(w,/\$f\.Attributes -band \[IO.FileAttributes\]::ReparsePoint/);
    assert.match(w,/\$n -gt 1024/);
    assert.match(w,/\$line -cnotmatch \$pattern/);
    assert.match(w,/catch \{\s+if\(\$mode -ceq 'held-stock'\)\{\s+Write-Output \('HUB_WINDOWS_STOCK_WRAPPER_FAILURE='/);
    assert.match(w,/throw 'Owned child ordinary closure unavailable\.'/);
    assert.match(driver,/failureWitness\('failure-'\+original\)/);
    assert.match(driver,/failureWitness\('cleanup-app'\)/);
    assert.match(driver,/failureWitness\('cleanup-native'\)/);
    assert.match(driver,/releaseAcceptance:false/);
    assert.doesNotMatch(w,/Stop-Process|\.Kill\(/);
});

test('direct diagnostic uses owned loopback endpoints and no shell launcher',()=>{
  const driver=readFileSync(new URL('./native-windows-stock-held-observer.diagnostic.mts',import.meta.url),'utf8');
  assert.match(driver,/child\.stderr\.on\('data'/);
  assert.match(driver,/child\.stdout\.on\('data',\(\)=>\{\}\)/);
  assert.match(driver,/ownedEndpointLine\(line\)/);
  assert.match(driver,/new URL\(main\)\.port===new URL\(browser\)\.port/);
  assert.match(driver,/verify:\(\)=>assert\.ok\(!invalid\)/);
  assert.match(driver,/includeCommandLineAPI:true/);
  assert.match(driver,/assert\.equal\(launch\.pid,child\.pid\)/);
  assert.match(driver,/nativeBound=true/);
  assert.doesNotMatch(driver,/electron\.launch|shell:true|app\.close\(/);
});

test('owned endpoint line grammar accepts only exact loopback protocol identities',()=>{
    const id='01234567-89ab-cdef-0123-456789abcdef';
    assert.deepEqual(ownedEndpointLine('Debugger listening on ws://127.0.0.1:1234/'+id),{kind:'main',url:'ws://127.0.0.1:1234/'+id});
    assert.deepEqual(ownedEndpointLine('DevTools listening on ws://127.0.0.1:65535/devtools/browser/'+id),{kind:'browser',url:'ws://127.0.0.1:65535/devtools/browser/'+id});
    for(const x of ['ws://0.0.0.0:1234/'+id,'ws://localhost:1234/'+id,'ws://127.0.0.1:65536/'+id,'ws://127.0.0.1:1/'+id+'?token=x','ws://127.0.0.1:1234/'+'-'.repeat(36)])
        assert.throws(()=>ownedEndpointLine('Debugger listening on '+x));
    assert.equal(ownedEndpointLine('unrelated diagnostic'),null);
});

test('actual Node strip-only entry reaches controlled refusal before any stock launch',()=>{
    const driver=fileURLToPath(new URL('./native-windows-stock-held-observer.diagnostic.mts',import.meta.url));
    const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>['SYSTEMROOT','WINDIR','SYSTEMDRIVE'].includes(key.toUpperCase())));
    const scratch=mkdtempSync(path.join(os.tmpdir(),'hub-node-entry-fixture-'));
    try{
        env.HUB_STAGED_IDENTITY=path.join(scratch,'stock-held-memory.json');
        env.HUB_TEST_STOCK_PHASE_FILE=path.join(scratch,'stock-held-phase.txt');
        const child=spawnSync(process.execPath,[driver],{env,input:'RUN_HUB_STOCK_MEMORY 1\r\n',encoding:'utf8',timeout:5000,windowsHide:true});
        assert.equal(child.error,undefined);assert.equal(child.signal,null);assert.equal(child.status,1);
        assert.equal(child.stdout,'');
        assert.equal(child.stderr.replace(/\r\n/g,'\n'),'HUB_WINDOWS_STOCK_HELD_PHASE=inputs STATUS=nonpass\n');
        assert.equal(readFileSync(env.HUB_TEST_STOCK_PHASE_FILE,'ascii'),'inputs\nfailed-inputs\n');
    }finally{rmSync(scratch,{recursive:true,force:true});}
});
