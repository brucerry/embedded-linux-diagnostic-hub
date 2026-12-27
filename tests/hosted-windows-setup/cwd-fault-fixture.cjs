'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const cp = require('node:child_process');
const OWNER = true;
const LIMIT = 45000;
const SAFE = /^[A-Za-z]:\\[A-Za-z0-9_.\\ -]{1,190}$/;
const HEX = /^[0-9a-f]{64}$/;
const NODE_SHA = 'ba93f9a70bd86fce3ebbb39ec758501458453467aa92a34a0a3602d1e3fc2b9c';
const same = (a, b) => a === b;
const need = b => { if (!b) throw new Error('REFUSE'); };
const owners=[];
function issue(kind) { const o={kind,pending:true,value:null}; owners.push(o); return o; }
function retired(o) { o.pending=false; o.value=null; }
function parkPending() {
    if (owners.some(o=>o.pending)) {
        // Keep exact owner records strongly reachable; outer hosted deadline tears down the isolated runner.
        process.exitCode=1;
        setInterval(()=>{ void owners.length; },1000);
    }
}
function canonical(p) {
    need(typeof p === 'string' && SAFE.test(p) && path.isAbsolute(p));
    need(path.normalize(p) === p && !p.endsWith('\\'));
    need(p.slice(3).split('\\').every(x => x !== '.' && x !== '..' && !/[. ]$/.test(x)));
    return p;
}
function absent(p) {
    try { fs.lstatSync(p, { bigint: true }); } catch (e) {
        if (e?.code === 'ENOENT') return true;
        throw e;
    }
    return false;
}
function directory(p) {
    canonical(p);
    const s = fs.lstatSync(p, { bigint: true });
    need(s.isDirectory() && !s.isSymbolicLink() && s.dev >= 0n && s.ino > 0n);
    need(same(fs.realpathSync.native(p), p));
    return { dev: s.dev.toString(), ino: s.ino.toString() };
}
function id(a, b) { need(a.dev === b.dev && a.ino === b.ino); }
function roster(p, expected) {
    const before=directory(p);
    const owner=issue('directory-stream');
    owner.value=fs.opendirSync(p,{bufferSize:1});
    const actual=[];
    try {
        for(let i=0;i<=expected.length;i++) {
            const entry=owner.value.readSync();
            if(entry===null) break;
            need(i<expected.length && entry.isDirectory() && !entry.isSymbolicLink());
            actual.push(entry.name);
        }
        actual.sort(); const want=[...expected].sort();
        need(actual.length===want.length && actual.every((v,i)=>v===want[i]));
    } finally { owner.value.closeSync(); retired(owner); }
    id(before,directory(p));
}
function empty(p) { roster(p,[]); }
function stageExact(root,rootId,stage,facts,dest) {
    id(rootId,directory(root)); roster(root,['stage']);
    id(facts,directory(stage)); empty(stage); need(absent(dest));
    id(rootId,directory(root)); id(facts,directory(stage));
}
function destExact(root,rootId,stage,dest,facts) {
    id(rootId,directory(root)); roster(root,['destination']);
    need(absent(stage)); id(facts,directory(dest)); empty(dest);
    id(rootId,directory(root)); id(facts,directory(dest));
}
function shaFile(p, cap) {
    canonical(p);
    const before = fs.lstatSync(p, { bigint:true });
    need(before.isFile() && !before.isSymbolicLink() && before.nlink === 1n && fs.realpathSync.native(p) === p);
    const owner=issue('file-read');
    owner.value=fs.openSync(p,'r');
    const fd=owner.value;
    let digest;
    try {
        const s = fs.fstatSync(fd, { bigint: true });
        need(s.dev===before.dev && s.ino===before.ino && s.size===before.size && s.mtimeNs===before.mtimeNs && s.ctimeNs===before.ctimeNs);
        need(s.isFile() && s.nlink === 1n && s.size > 0n && s.size <= BigInt(cap));
        const h = crypto.createHash('sha256'), buf = Buffer.alloc(65536);
        let total = 0;
        for (;;) {
            const length=Math.min(buf.length,Number(s.size)-total+1);
            need(length>=1);
            const n = fs.readSync(fd, buf, 0, length, null);
            if (!n) break;
            total += n;
            need(BigInt(total) <= s.size);
            h.update(buf.subarray(0, n));
        }
        const t = fs.fstatSync(fd, { bigint: true });
        need(BigInt(total) === s.size && s.dev === t.dev && s.ino === t.ino &&
             s.size === t.size && s.mtimeNs === t.mtimeNs && s.ctimeNs === t.ctimeNs);
        digest=h.digest('hex');
        const named=fs.lstatSync(p,{bigint:true});
        need(named.isFile() && !named.isSymbolicLink() && named.nlink===1n && named.dev===s.dev && named.ino===s.ino && named.size===s.size && named.mtimeNs===s.mtimeNs && named.ctimeNs===s.ctimeNs && fs.realpathSync.native(p)===p);
    } finally { fs.closeSync(fd); retired(owner); }
    const after=fs.lstatSync(p,{bigint:true});
    need(after.isFile() && !after.isSymbolicLink() && after.nlink===1n && after.dev===before.dev && after.ino===before.ino && after.size===before.size && after.mtimeNs===before.mtimeNs && after.ctimeNs===before.ctimeNs && fs.realpathSync.native(p)===p);
    return digest;
}
function host() {
    need(OWNER === true && process.platform === 'win32' && process.arch === 'x64' && process.version === 'v24.22.0');
    for (const k of ['NODE_OPTIONS', 'NODE_PATH', 'ELECTRON_RUN_AS_NODE'])
        need(!(k in process.env));
}
function line(value) {
    process.stdout.write(JSON.stringify(value) + '\n');
}
function childMode() {
    host();
    need(process.argv.length === 4);
    const stage = canonical(process.argv[3]);
    let nonce = null;
    let received = Buffer.alloc(0), ready = false, at = null;
    process.stdin.on('data', chunk => {
        try {
            need(!ready && Buffer.isBuffer(chunk) && received.length + chunk.length <= 68);
            received = Buffer.concat([received, chunk]);
            if (received.length < 68) return;
            const grant = received.toString('ascii');
            need(Buffer.from(grant,'ascii').equals(received) && /^GO [0-9a-f]{64}\n$/.test(grant));
            nonce=grant.slice(3,67);
            process.chdir(stage);
            need(same(process.cwd(), stage));
            at = directory(stage);
            const s = fs.lstatSync('.', { bigint: true });
            need(s.isDirectory() && !s.isSymbolicLink());
            id(at, {dev:s.dev.toString(), ino:s.ino.toString()});
            empty(stage);
            ready = true;
            line({phase:'ready',nonce,pid:process.pid,cwd:stage,...at});
        } catch { process.stdin.pause(); process.exitCode = 1; parkPending(); }
    });
    process.stdin.on('end', () => {
        try {
            need(ready && process.exitCode !== 1 && same(process.cwd(),stage));
            id(at, directory(stage)); empty(stage);
            line({phase:'retired',nonce,pid:process.pid,cwd:stage,...at});
        } catch { process.exitCode = 1; parkPending(); }
    });
    process.stdin.on('error', () => { process.exitCode = 1; });
    process.stdin.resume();
}
function expectRecord(raw, phase, nonce, pid, stage, facts) {
    const expected = {phase,nonce,pid,cwd:stage,...facts};
    need(raw.equals(Buffer.from(JSON.stringify(expected) + '\n','utf8')));
}
function locked(op) {
    try { op(); } catch (e) {
        need(['EPERM', 'EACCES', 'EBUSY'].includes(e?.code));
        return true;
    }
    return false;
}
async function parentMode() {
    host();
    need(process.argv.length === 5);
    const root = canonical(process.argv[3]), sourceSHA = process.argv[4];
    need(HEX.test(sourceSHA));
    const script = canonical(process.argv[1]), node = canonical(process.execPath);
    need(shaFile(script, 65536) === sourceSHA && shaFile(node, 268435456) === NODE_SHA);
    const end = performance.now() + LIMIT;
    const rootId = directory(root);
    empty(root);
    const stage = path.join(root,'stage'), dest = path.join(root,'destination');
    need(absent(stage) && absent(dest));
    id(rootId,directory(root)); roster(root,[]); need(absent(stage)&&absent(dest));
    const stageOwner=issue('stage-create');
    fs.mkdirSync(stage,{recursive:false});
    const facts=directory(stage);
    stageOwner.value={stage,facts};
    stageExact(root,rootId,stage,facts,dest);
    retired(stageOwner);
    const nonce = crypto.randomBytes(32).toString('hex');
    let child = null, spawned = false, boundPID = null, closed = false, output = Buffer.alloc(0), stderr = 0, failure = false;
    let closeCode = null, closeSignal = null, inputEnded = false;
    let stdoutEOF = false, stderrEOF = false;
    let phase = 'launch';
    const remaining = () => { const n = end - performance.now(); need(n > 0); return n; };
    async function waitFor(fn) {
        for (;;) {
            if (fn()) return;
            need(!failure && !closed && remaining() > 0);
            await new Promise(resolve => setTimeout(resolve, 10));
        }
    }
    const childOwner=issue('direct-child');
    try {
        child = cp.spawn(node,['--no-global-search-paths',script,'child',stage],{
            cwd:root, shell:false, windowsHide:true, stdio:['pipe','pipe','pipe'],
            env:{ SystemRoot:process.env.SystemRoot, WINDIR:process.env.WINDIR },
        });
        childOwner.value=child;
        child.on('spawn',()=>{spawned=true;});
        child.on('error',()=>{failure=true;});
        child.stdout.on('error',()=>{failure=true;});
        child.stderr.on('error',()=>{failure=true;});
        child.stdin.on('error',()=>{failure=true;});
        child.stdout.on('data',b=>{
            if (output.length+b.length>2048) { failure=true; return; }
            output=Buffer.concat([output,b]);
        });
        child.stdout.on('end',()=>{stdoutEOF=true;});
        child.stderr.on('data',b=>{stderr+=b.length; if (stderr>0) failure=true;});
        child.stderr.on('end',()=>{stderrEOF=true;});
        child.on('close',(code,signal)=>{closed=true;closeCode=code;closeSignal=signal;});
        await waitFor(()=>spawned);
        need(!failure && !closed && Number.isSafeInteger(child.pid) && child.pid > 0);
        boundPID=child.pid;
        child.stdin.write('GO ' + nonce + '\n','ascii');
        phase='ready';
        await waitFor(()=>output.includes(10));
        need(!failure && !closed && remaining()>0);
        const firstEnd=output.indexOf(10)+1;
        need(firstEnd===output.length);
        expectRecord(output,'ready',nonce,child.pid,stage,facts);
        stageExact(root,rootId,stage,facts,dest);
        phase='locked-rename';
        stageExact(root,rootId,stage,facts,dest);
        const renameAttempt=issue('locked-rename'); renameAttempt.value={stage,dest,facts};
        need(locked(()=>fs.renameSync(stage,dest)));
        need(!failure && !closed && remaining()>0);
        stageExact(root,rootId,stage,facts,dest);
        retired(renameAttempt);
        phase='locked-rmdir';
        stageExact(root,rootId,stage,facts,dest);
        const removeAttempt=issue('locked-rmdir'); removeAttempt.value={stage,facts};
        need(locked(()=>fs.rmdirSync(stage)));
        need(!failure && !closed && remaining()>0);
        stageExact(root,rootId,stage,facts,dest);
        retired(removeAttempt);
        phase='retire';
        inputEnded=true; child.stdin.end();
        while(!closed) { need(!failure && remaining()>0); await new Promise(r=>setTimeout(r,10)); }
        need(closeCode!==null && typeof closeCode==='number' && closeSignal===null && stdoutEOF && stderrEOF);
        retired(childOwner);
        need(!failure && closeCode===0 && stderr===0);
        expectRecord(output.subarray(firstEnd),'retired',nonce,child.pid,stage,facts);
        need(remaining()>0); stageExact(root,rootId,stage,facts,dest);
        phase='unlocked-rename';
        stageExact(root,rootId,stage,facts,dest);
        const renameOwner=issue('stage-rename'); renameOwner.value={stage,dest,facts};
        fs.renameSync(stage,dest); destExact(root,rootId,stage,dest,facts); retired(renameOwner);
        phase='unlocked-rmdir';
        destExact(root,rootId,stage,dest,facts);
        const removeOwner=issue('destination-rmdir'); removeOwner.value={dest,facts};
        fs.rmdirSync(dest); need(absent(dest)); need(absent(stage)); id(rootId,directory(root)); empty(root); retired(removeOwner);
        need(remaining()>0);
        console.log('HUB_WINDOWS_CWD_FIXTURE_COMPLETE ready=true sameBigInt=true renameRefused=true rmdirRefused=true knownClosed=true renameAfter=true rmdirAfter=true ownEmpty=true installer=false registry=false ordinary=false recovery=false release=false');
    } catch {
        // One graceful EOF request at most, only to the exact positively created direct child.
        if(childOwner.pending && spawned && boundPID!==null && child.pid===boundPID && !closed && !inputEnded) {
            try { inputEnded=true; child.stdin.end(); } catch { /* keep owner */ }
        }
        const closeLimit=end+5000;
        while(childOwner.pending && spawned && !closed && performance.now()<closeLimit)
            await new Promise(r=>setTimeout(r,10));
        if(childOwner.pending && spawned && closed && typeof closeCode==='number' && closeSignal===null && stdoutEOF && stderrEOF)
            retired(childOwner);
        const parked=owners.some(o=>o.pending);
        console.log('HUB_WINDOWS_CWD_FIXTURE_REFUSED phase='+phase+' parked='+parked+' installer=false registry=false ordinary=false recovery=false release=false');
        process.exitCode=1; parkPending();
    }
}
if (process.argv[2] === 'child') childMode();
else if (process.argv[2] === 'parent') parentMode().catch(()=>{console.log('HUB_WINDOWS_CWD_FIXTURE_REFUSED phase=preflight parked='+owners.some(o=>o.pending)+' installer=false registry=false ordinary=false recovery=false release=false');process.exitCode=1;parkPending();});
else process.exitCode=1;
