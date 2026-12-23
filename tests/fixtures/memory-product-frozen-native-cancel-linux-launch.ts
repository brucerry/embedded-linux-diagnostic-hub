import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { bindFrozenDirectChildLocalReady } from './memory-product-frozen-native-cancel-direct-ready-channel';
import { consumeFrozenLinuxCancelSeed, type FrozenLinuxCancelSeed } from './memory-product-frozen-native-cancel-linux-seed';
import { readFrozenLinuxEmittedPayload } from './memory-product-frozen-native-cancel-linux-payload';
import { readFrozenLinuxLaunchAdmission } from './memory-product-frozen-native-cancel-linux-launch-admission';

type Pin = Readonly<{ rel:string; sha256:string; size:number }>;
type Socket = Readonly<{ path:string; dev:bigint; ino:bigint }>;
export type FrozenLinuxLaunchAdmission = Readonly<{
    sourceTree:'a39e3c52242ceea837195853e8815a844208ea4a';
    transformedMainSHA256:'22ec8241ab7ae99a3803e2ba76da64e6b5a5a952f662b4d08cb512c3daca552f';
    electronVersion:'44.5.1';
    planSHA256:string;
    appFiles:readonly Pin[];
    runtimeFiles:readonly Pin[];
    display:string;
    sessionBus:Socket;
    accessibilityBus:Socket;
}>;
const spent = new WeakSet<FrozenLinuxCancelSeed>();
const originals = new WeakMap<FrozenLinuxCancelSeed, ReturnType<typeof spawn>>();
const sha = /^[0-9a-f]{64}$/u;
const relRx = /^(?:[A-Za-z0-9_-][A-Za-z0-9_.-]*\/)*[A-Za-z0-9_-][A-Za-z0-9_.-]*$/u;
const fileFlags = () => fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK;
const canonical = (p: string) => path.isAbsolute(p) && path.normalize(p) === p && fs.realpathSync.native(p) === p;
function checkedObject(p: string, kind: 'directory' | 'file' | 'socket') {
    assert.ok(canonical(p));
    const s = fs.lstatSync(p,{bigint:true});
    assert.ok(process.getuid && process.geteuid && process.getuid() > 0 &&
        process.getuid() === process.geteuid() && s.uid === BigInt(process.getuid()) && s.ino > 0n &&
        !s.isSymbolicLink() && (s.mode & 0o7022n) === 0n);
    if (kind === 'directory') assert.ok(s.isDirectory());
    if (kind === 'file') assert.ok(s.isFile() && s.nlink === 1n);
    if (kind === 'socket') assert.ok(s.isSocket());
    return s;
}
function fileStamp(s: fs.BigIntStats) {
    return [s.dev,s.ino,s.mode,s.uid,s.nlink,s.size,s.mtimeNs,s.ctimeNs];
}
function verifyTree(root: string, expected: readonly Pin[], maxBytes: number) {
    checkedObject(root,'directory');
    const pins = new Map<string,Pin>();
    for (const pin of expected) {
        assert.ok(pins.size < 2048 && typeof pin.rel === 'string' && pin.rel.length <= 230 &&
            relRx.test(pin.rel) && sha.test(pin.sha256) && Number.isSafeInteger(pin.size) &&
            pin.size >= 0 && !pins.has(pin.rel));
        pins.set(pin.rel,pin);
    }
    assert.ok(pins.size > 0);
    let bytes = 0, count = 0;
    const seen = new Set<string>();
    const chunk = Buffer.alloc(1024 * 1024);
    const walk = (dir: string, rel: string, depth: number) => {
        assert.ok(depth <= 10 && ++count <= 3000);
        const pre = checkedObject(dir,'directory');
        const cursor = fs.opendirSync(dir);
        try {
            for (let item; (item = cursor.readSync());) {
                assert.ok(++count <= 3000 && relRx.test(item.name) && !item.name.includes('/'));
                const child = rel + item.name, named = path.join(dir,item.name);
                if (item.isDirectory()) {
                    assert.ok([...pins.keys()].some((k) => k.startsWith(child + '/')));
                    walk(named,child + '/',depth + 1);
                    continue;
                }
                const expected = pins.get(child);
                assert.ok(item.isFile() && expected && !seen.has(child));
                const before = checkedObject(named,'file');
                assert.equal(before.size,BigInt(expected.size));
                bytes += expected.size;
                assert.ok(bytes <= maxBytes);
                const fd = fs.openSync(named,fileFlags());
                try {
                    const fixed = fileStamp(before);
                    assert.ok(fd > 2 && fs.realpathSync.native('/proc/self/fd/' + fd) === named);
                    assert.deepEqual(fileStamp(fs.fstatSync(fd,{bigint:true})),fixed);
                    const hash = createHash('sha256');
                    let read = 0, n;
                    while ((n=fs.readSync(fd,chunk,0,chunk.length,null)) > 0) {
                        read += n; assert.ok(read <= expected.size);
                        hash.update(chunk.subarray(0,n));
                    }
                    assert.equal(read,expected.size);
                    assert.equal(hash.digest('hex'),expected.sha256);
                    assert.deepEqual(fileStamp(fs.fstatSync(fd,{bigint:true})),fixed);
                    assert.deepEqual(fileStamp(checkedObject(named,'file')),fixed);
                } finally { fs.closeSync(fd); }
                seen.add(child);
            }
        } finally { cursor.closeSync(); }
        assert.deepEqual(fileStamp(checkedObject(dir,'directory')),fileStamp(pre));
    };
    walk(root,'',0);
    assert.equal(seen.size,pins.size);
}
function validateSocket(root: string, pin: Socket) {
    const p = pin.path;
    assert.ok(p.startsWith(root + '/venue/') && Buffer.byteLength(p) <= 100 &&
        /^\/[A-Za-z0-9_-][A-Za-z0-9_./-]*$/u.test(p));
    const stat = checkedObject(p,'socket');
    assert.equal(stat.dev,pin.dev);
    assert.equal(stat.ino,pin.ino);
}

/**
 * One direct ordinary Linux Electron launch; dormant until the exact admitted
 * build-local source provider is independently implemented. No shell, fallback,
 * user filesystem, runtime options from caller, or fixture control messages.
 */
export function launchFrozenLinuxCancelOnce(seed: FrozenLinuxCancelSeed) {
    assert.ok(process.platform === 'linux' && process.arch === 'x64' && !spent.has(seed));
    const admitted = readFrozenLinuxLaunchAdmission(seed);
    assert.ok(admitted && Object.isFrozen(admitted) &&
        admitted.sourceTree === 'a39e3c52242ceea837195853e8815a844208ea4a' &&
        admitted.transformedMainSHA256 === '22ec8241ab7ae99a3803e2ba76da64e6b5a5a952f662b4d08cb512c3daca552f' &&
        admitted.electronVersion === '44.5.1' && sha.test(admitted.planSHA256) &&
        /^:[0-9]{1,4}$/u.test(admitted.display));
    const actualPayload=readFrozenLinuxEmittedPayload(seed);
    assert.ok(actualPayload && actualPayload.sourceTree===admitted.sourceTree &&
        actualPayload.transformedMainSHA256===admitted.transformedMainSHA256 &&
        actualPayload.planSHA256===admitted.planSHA256 && actualPayload.appFiles===admitted.appFiles);
    spent.add(seed);
    const selected = consumeFrozenLinuxCancelSeed(seed,admitted.planSHA256);
    const dir = (suffix: string) => {
        const p = path.join(selected.root,suffix);
        assert.equal(checkedObject(p,'directory').mode & 0o7777n,0o700n);
        return p;
    };
    const runtime=dir('runtime'), app=dir('app'), venue=dir('venue');
    const home=dir('home'), config=dir('config'), cache=dir('cache'), data=dir('data'),
        temporary=dir('tmp');
    const auth=path.join(venue,'Xauthority');
    const authStat=checkedObject(auth,'file');
    assert.ok((authStat.mode & 0o7777n) === 0o600n && authStat.size > 0n && authStat.size <= 16384n);
    validateSocket(selected.root,admitted.sessionBus);
    validateSocket(selected.root,admitted.accessibilityBus);
    assert.notDeepEqual([admitted.sessionBus.dev,admitted.sessionBus.ino],
        [admitted.accessibilityBus.dev,admitted.accessibilityBus.ino]);
    assert.ok(['package.json','dist-electron/main.cjs','dist-electron/preload.cjs','dist/index.html']
        .every((file) => admitted.appFiles.some((row) => row.rel === file)));
    const localRuntime = admitted.appFiles.filter((row) => row.rel.startsWith('node_modules/'));
    assert.ok(localRuntime.length===38 && localRuntime.every((row)=>
        /^(?:node_modules\/(?:asn1|bcrypt-pbkdf|cpu-features|safer-buffer|ssh2|tweetnacl)\/)[A-Za-z0-9_./-]+\.(?:js|json)$/.test(row.rel)) &&
        ["asn1","bcrypt-pbkdf","cpu-features","safer-buffer","ssh2","tweetnacl"].every((name)=>localRuntime.some((row)=>row.rel==='node_modules/'+name+'/package.json')));
    assert.ok(admitted.runtimeFiles.some((pin) => pin.rel === 'electron'));
    verifyTree(app,admitted.appFiles,96 * 1024 * 1024);
    verifyTree(runtime,admitted.runtimeFiles,512 * 1024 * 1024);
    const executable=path.join(runtime,'electron');
    const image=checkedObject(executable,'file');
    assert.ok((image.mode & 0o100n) !== 0n);
    selected.recheck();
    assert.equal(readFrozenLinuxEmittedPayload(seed),actualPayload);
    validateSocket(selected.root,admitted.sessionBus);
    validateSocket(selected.root,admitted.accessibilityBus);
    assert.deepEqual(fileStamp(checkedObject(auth,'file')),fileStamp(authStat));
    assert.equal(readFrozenLinuxEmittedPayload(seed),actualPayload);
    // Exact requests only; role/authorization independent broker evidence is a hard prerequisite.
    const child=spawn(executable,[app,'--user-data-dir='+selected.profile], {
        cwd:app,shell:false,detached:false,serialization:'json',
        stdio:['ignore','pipe','pipe','ipc'],
        env:{PATH:'/usr/bin:/bin',LANG:'C.UTF-8',LC_ALL:'C.UTF-8',TZ:'UTC',
            HOME:home,XDG_CONFIG_HOME:config,XDG_CACHE_HOME:cache,XDG_DATA_HOME:data,
            XDG_RUNTIME_DIR:venue,TMPDIR:temporary,DISPLAY:admitted.display,XAUTHORITY:auth,
            DBUS_SESSION_BUS_ADDRESS:'unix:path='+admitted.sessionBus.path},
    });
    originals.set(seed,child);
    let failed=false,bytes=0,spawned=false,exited=false;
    const refuse=()=>{ failed=true; };
    // This is the original launch owner, not a passive observer of another owner's errors.
    child.on('error',refuse);
    child.once('spawn',()=>{spawned=true;});
    child.once('exit',()=>{exited=true;});
    let aClosed=false,bClosed=false;
    const bounded=(stream: NodeJS.ReadableStream | null, close: () => void) => {
        assert.ok(stream);
        stream.on('data',(chunk: Buffer) => {
            if (!Buffer.isBuffer(chunk) || chunk.length > 256 * 1024 - bytes) refuse();
            else bytes += chunk.length;
        });
        stream.on('error',refuse);
        stream.once('close',close);
    };
    bounded(child.stdout,()=>{aClosed=true;});
    bounded(child.stderr,()=>{bClosed=true;});
    const ready=bindFrozenDirectChildLocalReady(child,'stock-cancel-phases');
    return Object.freeze({
        // PID is private broker binding input only, never emit or send it.
        originalPid:() => !failed && spawned && !exited && child.pid ? child.pid : undefined,
        casePhase:() => failed ? 'refused' as const : ready.casePhase(),
        terminal:() => {
            const observed=ready.state();
            if(readFrozenLinuxEmittedPayload(seed)!==actualPayload) refuse();
            return failed || observed === 'refused' ? 'refused' as const
                : aClosed && bClosed ? observed : 'pending' as const;
        },
    });
}
