import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export function fixture(source) {
    const matches = [...source.matchAll(/^Function \$\{PREFIX\}CallWorker\r?\n([\s\S]*?)^  System::Call /gm)];
    assert.equal(matches.length,1,'Exact stock serializer not found.');
    const body = matches[0][1].trimEnd().replaceAll('\r\n','\n');
    const directives = body.split('\n');
    assert.equal(directives.length,11);
    assert.match(directives[0],/^  FileOpen \$0 "\$HubRequest" w$/);
    assert.match(directives[1],/^  FileWriteUTF16LE \/BOM /);
    assert.equal(directives[2],'  FileClose $0');
    assert.deepEqual(directives.slice(3).map(row => {
        const field = /^  WriteINIStr "\$HubRequest" setup (\w+) "[^"]+"$/.exec(row);
        assert.ok(field,'Unsupported serializer directive.');
        return field[1];
    }),['operation','root','token','consent','startMenu','desktop','launch','uninstaller']);
    return [
        'Unicode true','RequestExecutionLevel user','SilentInstall silent','OutFile "request-fixture.exe"',
        ...['HubRequest','HubOperation','HubToken','HubConsent','HubStartMenu','HubDesktop','HubLaunch'].map(v=>'Var '+v),
        'Section','  InitPluginsDir','  StrCpy $HubRequest "$PLUGINSDIR\\setup-request.ini"',
        '  StrCpy $INSTDIR "$EXEDIR\\destination"','  StrCpy $HubOperation "probe"',
        '  StrCpy $HubToken ""','  StrCpy $HubConsent 0','  StrCpy $HubStartMenu 1',
        '  StrCpy $HubDesktop 0','  StrCpy $HubLaunch 0',body,
        '  ClearErrors','  CopyFiles /SILENT "$HubRequest" "$EXEDIR\\capture"',
        '  IfErrors 0 +3','  SetErrorLevel 1','  Quit','  SetErrorLevel 0','SectionEnd','',
    ].join('\n');
}

export function summarize(bytes, root) {
    assert.ok(bytes.length >= 2 && bytes.length < 16384);
    assert.equal(bytes[0],255); assert.equal(bytes[1],254);
    const rows=bytes.toString('utf16le').slice(1).trimEnd().split(/\r?\n/);
    assert.equal(rows.shift(),'[setup]');
    const keys=new Map();
    for(const row of rows) {
        const match=/^([A-Za-z]+)=(.*)$/.exec(row);
        assert.ok(match && !keys.has(match[1]),'Unexpected request syntax.');
        keys.set(match[1],match[2]);
    }
    for(const [k,v] of Object.entries({operation:'probe',root,token:'',consent:'0',startMenu:'1',desktop:'0',launch:'0'}))
        assert.ok(keys.has(k) && keys.get(k)===v,'Unexpected serialized request field.');
    assert.equal(keys.size,8);
    assert.ok(path.win32.isAbsolute(keys.get('uninstaller')) &&
        path.win32.basename(keys.get('uninstaller'))==='Uninstall Diagnostic Hub.exe','Uninstaller path binding failed.');
    return {encoding:'utf16le-bom',fieldCount:keys.size,stockProbeFields:true};
}

async function main() {
    assert.equal(process.platform,'win32');
    assert.equal(process.arch,'x64');
    assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
    assert.equal(process.env.GITHUB_ACTIONS,'true');
    assert.equal(process.env.HUB_PRODUCT_SHA,'d883ccc7af6c95bd2510eda1b1bbe9ab91bee330');
    const require=createRequire(path.resolve('package.json'));
    const tooling=require('app-builder-lib/out/toolsets/windows');
    const compiler=await tooling.getMakeNsisPath();
    const dir=mkdtempSync(path.join(process.env.RUNNER_TEMP,'hub-nsis-channel-'));
    const dest=path.join(dir,'destination');
    const capture=path.join(dir,'capture');
    mkdirSync(capture);
    writeFileSync(path.join(dir,'probe.nsi'),fixture(readFileSync('build/windows-setup.nsi','utf8')),{flag:'wx'});
    const built=spawnSync(compiler.path,['/V3','/WX','probe.nsi'],
        {cwd:dir,env:{...process.env,...compiler.env},timeout:35000,maxBuffer:65536,windowsHide:true});
    assert.ok(built.status===0 && !built.error && !built.signal,'Fixture compile failed.');
    const run=spawnSync(path.join(dir,'request-fixture.exe'),[],
        {cwd:dir,timeout:25000,maxBuffer:16384,windowsHide:true});
    assert.ok(run.status===0 && !run.error && !run.signal,'Fixture did not write its request.');
    const file=path.join(capture,'setup-request.ini');
    const ent=lstatSync(file);
    assert.ok(ent.isFile() && !ent.isSymbolicLink() && ent.nlink===1 && ent.size<16384);
    const result=summarize(readFileSync(file),dest);
    assert.equal(lstatSync(dest,{throwIfNoEntry:false}),undefined);
    console.log('::notice title=Windows NSIS serializer diagnostic::'+JSON.stringify({
        ...result,source:process.env.HUB_PRODUCT_SHA,workerExecuted:false,installerExecuted:false,releaseAcceptance:false,
    }));
}
if(process.argv[1] && import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href) await main();
