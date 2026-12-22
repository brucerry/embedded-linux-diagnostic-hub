import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
const workflow=readFileSync(new URL('../.github/workflows/v060-windows-stock-memory.yml',import.meta.url),'utf8');
const driver=readFileSync(new URL('./native-windows-stock-memory.diagnostic.mts',import.meta.url),'utf8');
const precursor=readFileSync(new URL('./fixtures/windows-stock-node-precursor.mts',import.meta.url),'utf8');
const ps=readFileSync(new URL('./fixtures/windows-stock-node-precursor.ps1',import.meta.url),'utf8');
test('fixed boundaries sequential and build-free',()=>{
    const cases=['canary','node-bootstrap','node-module','node-nested-ps','node-capability'];
    let index=-1;
    for (const stage of cases) {
        const next=workflow.indexOf("StandardChild '"+stage+"' ");
        assert.ok(next>index);
        index=next;
    }
    assert.doesNotMatch(workflow,/npmCli|package-windows-portable|run verify:package|upload-artifact/);
});
test('direct Node role uses retained owner/session/image and closes stdin before finite wait',()=>{
    assert.match(workflow,/\$expectedImage=if \(\$direct\) \{ \$stagedNode \} else \{ \$ps51 \}/);
    assert.match(workflow,/\$start\.UserName=\$name; \$start\.Domain=\$env:COMPUTERNAME; \$start\.Password=\$password; \$start\.LoadUserProfile=\$true/);
    assert.ok(workflow.indexOf('[HubHostedTargetToken]::Observe($child)')<workflow.indexOf("$child.StandardInput.WriteLine('RUN_HUB_STOCK_MEMORY')"));
    assert.match(workflow,/\$observed\.image -ine \$expectedImage/);
    assert.match(workflow,/\$observed\.token\.integrityRid -ne 8192/);
    assert.match(workflow,/130000-\$watch\.ElapsedMilliseconds/);
    assert.doesNotMatch(workflow,/\.Kill\(|Stop-Process|taskkill|ExecutionPolicy/);
});
test('module and original Node probes wait for controller and use exact image hash',()=>{
    for (const code of [driver,precursor]) {
        assert.match(code,/readFileSync\(0, ?'utf8'\)/);
        assert.match(code,/HUB_TEST_NODE_SHA/);
        assert.match(code,/realpathSync\.native\(process\.execPath\)/);
    }
    assert.match(precursor,/\['-NoProfile','-NonInteractive','-File',script\]/);
    assert.match(precursor,/child\.once\('close'/);
    assert.doesNotMatch(precursor,/child\.kill\(|\.terminate\(|execFileSync/);
    assert.match(ps,/\$current\.MainModule\.FileName -ine \$env:HUB_TEST_NODE_PS51/);
    assert.match(ps,/\$id\.User\.Value -cne \$env:HUB_TEST_NODE_STANDARD_SID/);
});
test('diagnostic stderr is fixed allowlist and never raw',()=>{
    assert.match(workflow,/HUB_WINDOWS_STOCK_NODE_PHASE=\(preflight\|sample-self\|created-retained\|reused-identity-refused\|module\|nested-ps\)/);
    assert.match(workflow,/\$finite\.Count -eq 1/);
    assert.doesNotMatch(workflow,/Write-Output \$texts\[|Write-Output \$child\.StandardError/);
});
