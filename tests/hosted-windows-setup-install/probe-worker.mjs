import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const fixedErrors = [
    ['Use the verified setup front door.', 'channel-arguments'],
    ['Setup channel directory identity differs.', 'channel-directory-identity'],
    ['Setup channel directory aliases are refused.', 'channel-directory-alias'],
    ['Setup channel requires a bounded regular file.', 'channel-file-type'],
    ['Setup channel file identity changed.', 'channel-file-identity'],
    ['Malformed setup request.', 'request-format'],
    ['Unknown setup request field.', 'unknown-request-field'],
    ['Invalid setup choice.', 'request-choice'],
    ['Choose a valid setup operation and location.', 'request-operation'],
];

export function interpret(run, bytes) {
    if (run.error || run.signal || !Number.isInteger(run.status)) {
        if (run.error?.code === 'ETIMEDOUT') return 'process-timeout';
        if (run.error?.code === 'ENOBUFS') return 'output-limit';
        return 'process-failed';
    }
    if (bytes !== null) {
        if (!Buffer.isBuffer(bytes) || bytes.length > 65536 || bytes[0] !== 255 || bytes[1] !== 254)
            return 'invalid-response';
        const rows = bytes.toString('utf16le').slice(1).split('\r\n');
        if (rows[0] !== '[setup]' || rows[1] !== 'product=DiagnosticHub') return 'invalid-response';
        const result = rows.filter((s) => s.startsWith('ok='));
        const messages = rows.filter((s) => s.startsWith('message='));
        if (result.length !== 1 || messages.length !== 1) return 'invalid-response';
        if (run.status === 0 && result[0] === 'ok=1') return 'probe-response';
        if (run.status === 1 && result[0] === 'ok=0') {
            return messages[0] === 'message=Run setup as your ordinary user, without administrator elevation.'
                ? 'elevation-refusal' : 'worker-response-refused';
        }
        return 'exit-response-mismatch';
    }
    const err = String(run.stderr ?? '');
    if (run.status === 1 && err.includes('Setup worker refused:')) {
        return fixedErrors.find(([message]) => err.includes(message))?.[1] ?? 'early-worker-refusal';
    }
    return 'no-usable-response';
}

function regular(file, max) {
    const s = lstatSync(file);
    assert.ok(s.isFile() && !s.isSymbolicLink() && s.nlink === 1 && s.size > 0 && s.size <= max);
    const bytes = readFileSync(file);
    assert.equal(bytes.length, s.size);
    return bytes;
}
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const ini = (text) => Buffer.concat([Buffer.from([255,254]), Buffer.from(text,'utf16le')]);

function main() {
    assert.equal(process.platform, 'win32');
    assert.equal(process.arch, 'x64');
    assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
    assert.equal(process.env.GITHUB_ACTIONS, 'true');
    const source = process.env.HUB_PRODUCT_SHA;
    assert.equal(source,'d883ccc7af6c95bd2510eda1b1bbe9ab91bee330');
    const root = path.resolve('release','win-unpacked');
    const manifest = regular(path.join(root,'diagnostic-hub-setup-payload.json'),131072);
    assert.equal(sha(manifest),'57edc2954a96c2d61de4b2dcad240597f6018f34e1683bc7ef50e796535f248e');
    const m = JSON.parse(manifest);
    assert.equal(m.sourceCommit,source);
    assert.equal(m.layout,'windows-nsis');
    const [entry] = m.files.filter((f) => f.path === 'Diagnostic Hub.exe');
    const executable = path.join(root,'Diagnostic Hub.exe');
    const payload = regular(executable,268435456);
    const exeHash = sha(payload);
    assert.equal(payload.length,entry.bytes);
    assert.equal(exeHash,entry.sha256);
    const tmp = process.env.RUNNER_TEMP;
    assert.ok(path.isAbsolute(tmp));
    const cases = [];
    for (const label of ['wrong-channel', 'valid-probe']) {
        const scratch = mkdtempSync(path.join(tmp,'hub-worker-probe-'));
        const request = path.join(scratch, label === 'valid-probe' ? 'setup-request.ini' : 'wrong-request.ini');
        const response = path.join(scratch,'setup-response.ini');
        const target = path.join(process.env.USERPROFILE,'Hub-CI-probe-'+path.basename(scratch));
        assert.match(target,/^[A-Za-z]:\\[A-Za-z0-9_.\\-]+$/);
        assert.equal(lstatSync(target,{throwIfNoEntry:false}),undefined);
        const input = ini('[setup]\r\noperation=probe\r\nroot='+target+
            '\r\ntoken=\r\nconsent=0\r\nstartMenu=1\r\ndesktop=0\r\nlaunch=0\r\n');
        writeFileSync(request,input,{flag:'wx'});
        const env = {...process.env};
        for (const k of Object.keys(env)) if (k.toUpperCase()==='ELECTRON_RUN_AS_NODE') delete env[k];
        const r = spawnSync(executable,['--diagnostic-hub-setup-worker','--request='+request,
            '--response='+response,'--user-data-dir='+path.join(scratch,'profile')],{
            cwd:scratch,encoding:'utf8',timeout:40000,maxBuffer:32768,windowsHide:true,env,
        });
        const exists = lstatSync(response,{throwIfNoEntry:false});
        const responseBytes = exists ? regular(response,65536) : null;
        assert.deepEqual(regular(request,16384),input);
        assert.equal(lstatSync(target,{throwIfNoEntry:false}),undefined);
        cases.push({label,exit:r.status,result:interpret(r,responseBytes)});
    }
    console.log('::notice title=Windows worker probe diagnostic::'+JSON.stringify({
        source,exeHash,cases,installerExecuted:false,releaseAcceptance:false,
    }));
    assert.equal(cases[0].result,'channel-arguments','Worker did not prove its negative channel control.');
    assert.ok(['probe-response','elevation-refusal'].includes(cases[1].result),
        'Worker did not reach a usable response for the valid probe.');
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main();
