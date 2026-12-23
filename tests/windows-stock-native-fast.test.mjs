import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { nativeProbeResult, nativeFailureMarker } from './fixtures/windows-stock-native-fast-result.mjs';
const wf=readFileSync(new URL('../.github/workflows/v060-windows-stock-memory.yml',import.meta.url),'utf8');
const cpp=readFileSync(new URL('./fixtures/windows-stock-memory-native.cc',import.meta.url),'utf8');
const driver=readFileSync(new URL('./fixtures/windows-stock-native-fast.mts',import.meta.url),'utf8');
test('only synthetic canary/native process; exact pinned compiler and image',()=>{
    assert.match(wf,/Hostx64\/x64\/cl\.exe/);
    assert.match(wf,/Hostx64\/x64\/link\.exe/);
    assert.match(wf,/0x8664/);
    assert.match(wf,/HUB_FAST_PROBE_HOST_SHA256/);
    assert.match(wf,/Get-FileHash -LiteralPath \$stagedNode/);
    assert.match(wf,/\[HubHostedTargetToken\]::Observe\(\$child\)/);
    assert.ok(wf.indexOf("StandardChild 'canary' ")<wf.indexOf("StandardChild 'native-fast' "));
    assert.doesNotMatch(wf,/StandardChild 'node-(bootstrap|module|nested-ps|capability)' |package-windows-portable|run verify:package|upload-artifact/);
});
test('native source uses retained process observation, exact standard token and instance guards',()=>{
    for(const api of ['OpenProcessToken','TokenElevationTypeDefault','WinBuiltinAdministratorsSid','TokenIntegrityLevel','QueryFullProcessImageNameW','GetProcessTimes','GetProcessId','WaitForSingleObject','K32GetProcessMemoryInfo','CreateToolhelp32Snapshot','parentPid()']) assert.ok(cpp.includes(api));
    assert.match(cpp,/S-1-16-8192/);
    assert.match(cpp,/created!=want/);
    assert.match(cpp,/birth\(process\.h\)==created/);
    assert.doesNotMatch(cpp,/TerminateProcess|SeDebugPrivilege|TOKEN_ADJUST_PRIVILEGES/);
    assert.match(driver,/setTimeout\(\(\)=>\{deadline=true;\},15000\)/);
    assert.doesNotMatch(driver,/child\.kill\(|execFileSync|powershell\.exe/);
    assert.ok(driver.includes("['dialog-controller',String(process.pid),'0']"));
});
const sample='{"pid":42,"created":"133700000000000001","workingSetBytes":1234,"privateCommitBytes":4321}\r\n';
test('private exact numeric observation and creation remain distinct',()=>{
    assert.deepEqual(nativeProbeResult('sample',sample,42),{pid:42,created:'133700000000000001',workingSetBytes:1234,privateCommitBytes:4321});
    assert.deepEqual(nativeProbeResult('retired','{"state":"different-instance"}\n',42),{state:'different-instance'});
    assert.deepEqual(nativeProbeResult('retired','{"state":"still-running"}\n',42),{state:'still-running'});
});
test('wrong identity, malformed/overflow, extra output and false states refuse',()=>{
    for (const bad of [sample.replace('"pid":42','"pid":43'), sample.replace('1234','9007199254740992'),sample.replace('133700000000000001','9223372036854775808'),sample.replace('1234','0'),sample+'extra',sample.replace('"pid":42','"pid":42,"pid":42')])
        assert.throws(()=>nativeProbeResult('sample',bad,42));
    for (const bad of ['{"state":"pid-absent"}\n','{"state":"different-instance","x":0}\n','not json'])
        assert.throws(()=>nativeProbeResult('retired',bad,42));
});

test('native token scalar size exactly matches retained C# observer without weakening SID/role guards',()=>{
    assert.match(cpp,/TokenElevation,static_cast<DWORD>\(sizeof\(TOKEN_ELEVATION\)\)/);
    assert.match(cpp,/TokenElevationType,static_cast<DWORD>\(sizeof\(TOKEN_ELEVATION_TYPE\)\)/);
    assert.match(cpp,/elevation\.size\(\)==sizeof\(TOKEN_ELEVATION\)/);
    assert.match(cpp,/kind\.size\(\)==sizeof\(TOKEN_ELEVATION_TYPE\)/);
    assert.match(cpp,/require\(safeSid\(data,actual\)\)/);
    assert.match(cpp,/require\(safeSid\(groups,tg->Groups\[i\]\.Sid\)\)/);
    assert.match(cpp,/require\(!EqualSid\(admin,tg->Groups\[i\]\.Sid\)\)/);
    assert.match(cpp,/TokenIsElevated==0/);
    assert.match(cpp,/==TokenElevationTypeDefault/);
    assert.ok(wf.indexOf('[HubHostedTargetToken]::Observe($child)')<wf.indexOf('HUB_WINDOWS_STOCK_NATIVE_PARENT_STANDARD_TOKEN=confirmed'));
});
test('fixed token substage taxonomy cannot expose unknown token data',()=>{
    for (const scope of ['self-token','target-token']) {
        for(const tokenStage of ['open','user-api','user-length','user-expected','user-sid-bounds','user-sid-parse','user-sid-match','elevation-api','elevation-length','elevation-value','elevation-type-api','elevation-type-length','elevation-type-value','integrity-api','integrity-length','integrity-sid-bounds','integrity-sid-parse','integrity-sid-match','groups-api','groups-length','groups-count','admin-sid-build','group-sid-bounds','admin-group-match'])
            assert.deepEqual(nativeFailureMarker('HUB_WINDOWS_NATIVE_PROBE_FAIL='+scope+' TOKEN_STAGE='+tokenStage+'\r\n'),{phase:'native-'+scope,tokenStage});
    }
    for(const bad of ['HUB_WINDOWS_NATIVE_PROBE_FAIL=self-token','HUB_WINDOWS_NATIVE_PROBE_FAIL=self-token TOKEN_STAGE=private-value','HUB_WINDOWS_NATIVE_PROBE_FAIL=target-memory TOKEN_STAGE=user-api','HUB_WINDOWS_NATIVE_PROBE_FAIL=self-token TOKEN_STAGE=user-api\nSID=private','prefix\nHUB_WINDOWS_NATIVE_PROBE_FAIL=self-token TOKEN_STAGE=user-api'])
        assert.deepEqual(nativeFailureMarker(bad),{phase:'native-child-exit',tokenStage:undefined});
    assert.deepEqual(nativeFailureMarker('HUB_WINDOWS_NATIVE_PROBE_FAIL=target-memory\n'),{phase:'native-target-memory',tokenStage:undefined});
});

test('two separate owned synthetic peer processes, one bounded dispatch each, ordinary closure',()=>{
    assert.match(cpp,/phase="dialog-short";runPeer\(false\)/);
    assert.match(cpp,/phase="dialog-long";runPeer\(true\)/);
    const body=cpp.slice(cpp.indexOf('void runPeer('),cpp.indexOf('DWORD parentPid(){'));
    assert.equal((body.match(/BM_CLICK/g)||[]).length,1);
    assert.match(body,/parentOf\(pi\.dwProcessId\)==GetCurrentProcessId\(\)/);
    assert.match(body,/requireStandardToken\(process\.h\)/);
    assert.match(body,/SMTO_BLOCK\|SMTO_ABORTIFHUNG\|SMTO_ERRORONEXIT/);
    assert.match(body,/SetLastError\(ERROR_SUCCESS\)/);
    assert.match(body,/longBudget\?3000:1000/);
    assert.match(body,/WaitForSingleObject\(process\.h,5000\)==WAIT_OBJECT_0/);
    assert.match(body,/GetExitCodeProcess\(process\.h,&code\)&&code==0/);
    assert.match(cpp,/callbackCount==1&&callbackCompleted\?0:1/);
    assert.match(cpp,/Sleep\(1500\)/);
    assert.doesNotMatch(body,/TerminateProcess|PostMessage|WM_CLOSE/);
    assert.match(driver,/separate-returned-ordinary-close/);
    assert.match(wf,/timeout\|zero/);
});
