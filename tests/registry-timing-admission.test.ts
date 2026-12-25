// Pure syntax/shape controls only. No Windows native process or registry operation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTimingAdmission, parseTimingGrant, registryTimingSelection } from '../electron/registry-timing-private';
import { renderRegistryTimingRecord } from './native/registry-timing-host-record';
import { createHash } from 'node:crypto';
import { validateInstallationManifest } from '../shared/installation';

const nonce = 'a'.repeat(64), digest = 'b'.repeat(64);
const grant = Buffer.from('HUB_REG_GRANT '+nonce+' '+digest+'\n','ascii');
function row() {
    return {
        schema:1, nonce, pid:123,
        requestPath:'C:\\Fixture\\channel\\setup-request.ini',
        responsePath:'C:\\Fixture\\channel\\setup-response.ini',
        root:'C:\\Users\\hubrtest\\destination\\Hub',
        parent:'C:\\Users\\hubrtest\\destination',
        parentDev:'4294967295', parentIno:'18446744073709551615',
        home:'C:\\Users\\hubrtest',
        appData:'C:\\Users\\hubrtest\\AppData\\Roaming',
        executable:'C:\\Fixture\\payload\\Diagnostic Hub.exe',
        sourceRoot:'C:\\Fixture\\payload',
        payloadSHA256:digest,payloadBytes:1234,probeToken:'c'.repeat(64),
        id:'01234567-89ab-4def-8abc-0123456789ab',
    };
}
const encode = (v: unknown) => Buffer.from(JSON.stringify(v),'utf8');
test('exact private fixed grant and dormant provider',async () => {
    assert.equal(grant.length,144);
    assert.equal(parseTimingGrant(grant,nonce),digest);
    assert.equal(await registryTimingSelection(),undefined);
    const broken = [
        Buffer.concat([grant,Buffer.from('x')]), grant.subarray(0,-1),
        Buffer.from(grant.toString().replace('\n','\r\n')),
        Buffer.from(grant.toString().replace(digest,'B'.repeat(64))),
        Buffer.from(grant.toString().replace(nonce,'d'.repeat(64))),
        Buffer.concat([Buffer.from([0xc8]),grant.subarray(1)]),
    ];
    for(const b of broken) assert.throws(() => parseTimingGrant(b,nonce));
    assert.throws(() => parseTimingGrant(grant,nonce+'\n'));
});
test('private exact canonical metadata and full precision identities', () => {
    const p = parseTimingAdmission(encode(row()),nonce,123);
    assert.equal(p.parentDev,'4294967295');assert.equal(p.parentIno,'18446744073709551615');
    assert.equal(p.payloadSHA256,digest);assert(Object.isFrozen(p));
    const failures = [
        {...row(),schema:true},{...row(),nonce:'b'.repeat(64)},{...row(),pid:'123'},
        {...row(),pid:124},{...row(),parentDev:4294967295},{...row(),parentDev:'4294967296'},
        {...row(),parentIno:'0'},{...row(),parentIno:'18446744073709551616'},
        {...row(),parentIno:'01'},{...row(),parentIno:'1\n'},
        {...row(),root:'C:\\Users\\hubrtest\\destination\\..\\Hub'},
        {...row(),root:'C:\\Users\\hubrtest\\destination\\NUL'},
        {...row(),root:'C:\\Users\\hubrtest\\destination\\Hub.'},
        {...row(),root:'C:\\Users\\hubrtest\\destination\\Hub:stream'},
        {...row(),root:'C:\\Users\\hubrtest\\destination\\Hub\\'},
        {...row(),root:'C:\\Other\\Hub'},{...row(),responsePath:'C:\\Other\\setup-response.ini'},
        {...row(),requestPath:'C:\\Fixture\\channel\\request.ini'},
        {...row(),sourceRoot:'C:\\Other'},{...row(),payloadBytes:0},
        {...row(),payloadBytes:1.5},{...row(),payloadSHA256:digest+'\n'},
        {...row(),probeToken:'c'.repeat(64)+'\n'},{...row(),id:row().id+'\n'},
        {...row(),other:true},
    ];
    for(const v of failures) assert.throws(() => parseTimingAdmission(encode(v),nonce,123));
    const exact = encode(row()).toString();
    for(const text of [' '+exact,exact+'\n',exact.replace('"schema":1','"schema":1,"schema":1'),
        exact.replace('"schema":1,"nonce":','"nonce":').replace(/^\{/,'{"schema":1,').replace(/}$/,',"irrelevant":1}'),
        exact.replace('"payloadBytes":1234','"payloadBytes":1234.0')])
        assert.throws(() => parseTimingAdmission(Buffer.from(text),nonce,123));
    assert.throws(() => parseTimingAdmission(encode(row()),nonce,124));
    assert.throws(() => parseTimingAdmission(Buffer.alloc(8193,0x20),nonce,123));
});

test('host-after-build renderer independently derives new-state token from exact raw payload', () => {
    const manifest = {
        schemaVersion:1,product:'dev.diagnostichub.desktop',layout:'windows-nsis',
        platform:'win32',arch:'x64',version:'0.6.0',sourceCommit:'d'.repeat(40),
        entryPoint:'Diagnostic Hub.exe',files:[{kind:'file',path:'Diagnostic Hub.exe',bytes:1,sha256:digest}],
    };
    const descriptor = encode(manifest);
    const p = row();
    const selected = {nonce,pid:123,sourceCommit:manifest.sourceCommit,version:manifest.version,
        selection:{requestPath:p.requestPath,responsePath:p.responsePath,root:p.root,parent:p.parent,
        parentDev:p.parentDev,parentIno:p.parentIno,home:p.home,appData:p.appData,
        executable:p.executable,sourceRoot:p.sourceRoot,id:p.id}};
    const record = renderRegistryTimingRecord(descriptor,selected);
    const expected = createHash('sha256').update(JSON.stringify({
        root:p.root,digest:null,id:null,
        candidate:createHash('sha256').update(JSON.stringify(validateInstallationManifest(manifest))).digest('hex'),
        journal:null,
    })).digest('hex');
    assert.equal(record.probeToken,expected);
    assert.equal(parseTimingAdmission(record.raw,nonce,123).probeToken,expected);
    assert.equal(parseTimingGrant(record.grant,nonce),record.recordSHA256);
    assert.throws(() => renderRegistryTimingRecord(descriptor,{...selected,sourceCommit:'e'.repeat(40)}));
    assert.throws(() => renderRegistryTimingRecord(descriptor,{...selected,version:'0.6.1'}));
    assert.throws(() => renderRegistryTimingRecord(encode({...manifest,files:[...manifest.files,
        {kind:'file',path:'diagnostic-hub-setup-payload.json',bytes:1,sha256:digest}]}),selected));
});
