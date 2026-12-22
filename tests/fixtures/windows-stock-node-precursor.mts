/** Synthetic standard-token Node module/bootstrap and nested PowerShell boundary. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { stockWindowsRow, stockWindowsExit } from './windows-stock-memory.mjs';
import { nestedFailurePhase } from './windows-stock-node-nested-status.mjs';

let phase: string = 'preflight';
function classify(problem: unknown) {
    const e = problem as { code?: string; status?: number } | null;
    if (e?.code === 'ERR_ASSERTION') return 'assertion';
    if (e?.code === 'ENOENT') return 'not-found';
    if (e?.code === 'EACCES' || e?.code === 'EPERM') return 'access';
    if (e?.code === 'ETIMEDOUT') return 'timeout';
    if (typeof e?.status === 'number') return 'child-exit';
    return 'other';
}
async function main() {
    assert.equal(readFileSync(0,'utf8'),'RUN_HUB_STOCK_MEMORY\r\n');
    assert.equal(process.platform,'win32');
    assert.equal(process.arch,'x64');
    assert.equal(process.env.GITHUB_REPOSITORY,'brucerry/embedded-linux-diagnostic-hub');
    assert.equal(process.env.GITHUB_REF,'refs/heads/ci/v060-windows-stock-node-nested-trace-20261223');
    assert.equal(process.env.GITHUB_RUN_ATTEMPT,'1');
    assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
    const mode = process.argv[2];
    assert.ok(process.argv.length === 3 && (mode === 'module' || mode === 'nested-ps'));
    phase = mode === 'module' ? 'module' : 'nested-node-image';
    const ownImage = process.env.HUB_TEST_NODE_IMAGE;
    const ownSHA = process.env.HUB_TEST_NODE_SHA;
    assert.ok(ownImage && ownSHA && /^[a-f0-9]{64}$/.test(ownSHA));
    assert.equal(realpathSync.native(ownImage).toLowerCase(),realpathSync.native(process.execPath).toLowerCase());
    const digest = createHash('sha256');
    for await (const bytes of createReadStream(process.execPath)) digest.update(bytes);
    assert.equal(digest.digest('hex'),ownSHA);
    // Load the original stock row/exit module, not a replacement shim.
    assert.equal(typeof stockWindowsRow,'function');
    assert.equal(typeof stockWindowsExit,'function');
    if (mode === 'module') {
        console.log('HUB_WINDOWS_STOCK_MEMORY=node-module');
        return;
    }
    phase = 'nested-ps-path';
    const powershell = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
    assert.ok(process.env.HUB_TEST_NODE_PS51);
    assert.equal(realpathSync.native(process.env.HUB_TEST_NODE_PS51).toLowerCase(),realpathSync.native(powershell).toLowerCase());
    const script = fileURLToPath(new URL('./windows-stock-node-precursor.ps1',import.meta.url));
    phase = 'nested-spawn';
    const child = spawn(powershell,['-NoProfile','-NonInteractive','-File',script],{
        windowsHide:true,stdio:['ignore','pipe','pipe'],
    });
    // Asynchronous bounded capture, no kill, no forced exit or automatic retry.
    const chunks: Buffer[][] = [[],[]];
    let bytes = 0, overflow = false, deadlineExpired = false;
    child.stdout.on('data',(chunk: Buffer)=>{
        bytes += chunk.length;
        if (bytes <= 2048) chunks[0].push(chunk); else overflow = true;
    });
    child.stderr.on('data',(chunk: Buffer)=>{
        bytes += chunk.length;
        if (bytes <= 2048) chunks[1].push(chunk); else overflow = true;
    });
    const timer = setTimeout(()=>{ deadlineExpired=true; },15000);
    try {
        const result = await new Promise<{code:number|null;signal:NodeJS.Signals|null}>((resolve,reject)=>{
            child.once('error',reject);
            child.once('close',(code,signal)=>resolve({code,signal}));
        });
        const refusal = nestedFailurePhase({
            deadlineExpired,overflow,code:result.code,signal:result.signal,
            stdout:Buffer.concat(chunks[0]).toString('utf8'),
            stderr:Buffer.concat(chunks[1]).toString('utf8'),
        });
        if (refusal !== null) {
            phase = refusal;
            assert.fail('Bounded nested PowerShell diagnostic refused.');
        }
    } finally { clearTimeout(timer); }
    console.log('HUB_WINDOWS_STOCK_MEMORY=node-nested-ps');
}
void main().catch(problem=>{
    process.exitCode=1;
    console.error('HUB_WINDOWS_STOCK_NODE_PHASE='+phase+' STATUS='+classify(problem));
});
