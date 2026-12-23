import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import type { Plugin as EsbuildPlugin } from 'esbuild';
import type { Plugin as VitePlugin } from 'vite';
import { borrowFrozenLinuxCancelSeedBuild, type FrozenLinuxCancelSeed } from './memory-product-frozen-native-cancel-linux-seed';
import { readFrozenLinuxPayloadAdmission } from './memory-product-frozen-native-cancel-linux-payload-admission';
import { frozenNativeCancelInventory, frozenNativeCancelAnchors } from './memory-product-frozen-native-cancel-pins';
import { checkFrozenNativeCancelSupplement, frozenNativeCancelSupplementInventory } from './memory-product-frozen-native-cancel-supplement';
import { prepareFrozenNativeCancelMainTransform } from './memory-product-frozen-native-cancel-main-transform';
import { prepareFrozenCancelTapTransform } from './memory-product-frozen-native-cancel-tap-transform';

const selectedTree = 'a39e3c52242ceea837195853e8815a844208ea4a' as const;
const mainSourceSHA = '22ec8241ab7ae99a3803e2ba76da64e6b5a5a952f662b4d08cb512c3daca552f' as const;
const oldPlanSHA = '06952ecddcfccd2dafa17d89c58b99844aa8a485d62e73f37e6f42feceb680c7';
const profile = 'frozen-v060-25940ec-results-cancel' as const;
const main = 'electron/main.ts', host = 'electron/capture-host.ts';
const worker = 'tests/fixtures/memory-product-worker-faults.ts';
const planName = 'tests/fixtures/memory-product-frozen-native-cancel-local-plan.ts';
const limit = 96 * 1024 * 1024;
const fileRx = /^(?:[A-Za-z0-9_-][A-Za-z0-9_.-]*\/)*[A-Za-z0-9_-][A-Za-z0-9_.-]*$/u;
const sha = (s: Uint8Array | string) => createHash('sha256').update(s).digest('hex');
type Pin = Readonly<{ rel:string; sha256:string; size:number }>;
type ArchivedSshMember=Readonly<{rel:string;size:number;sha256:string;body:Uint8Array}>;
export type FrozenArchivedSshRuntime=Readonly<{
    readerGit:'7984e80331d70a2bee690098229f35fdb154e274';
    frozenLockSHA256:'8ef39b7f12d0b127c48dd4cc5b4dba45d485faa7e6067f0f38343b9430210c6d';
    rows:readonly ArchivedSshMember[];
}>;
const sshFiles=Object.freeze(["node_modules/asn1/lib/ber/errors.js","node_modules/asn1/lib/ber/index.js","node_modules/asn1/lib/ber/reader.js","node_modules/asn1/lib/ber/types.js","node_modules/asn1/lib/ber/writer.js","node_modules/asn1/lib/index.js","node_modules/asn1/package.json","node_modules/bcrypt-pbkdf/index.js","node_modules/bcrypt-pbkdf/package.json","node_modules/cpu-features/lib/index.js","node_modules/cpu-features/package.json","node_modules/safer-buffer/dangerous.js","node_modules/safer-buffer/package.json","node_modules/safer-buffer/safer.js","node_modules/ssh2/lib/Channel.js","node_modules/ssh2/lib/agent.js","node_modules/ssh2/lib/client.js","node_modules/ssh2/lib/http-agents.js","node_modules/ssh2/lib/index.js","node_modules/ssh2/lib/keygen.js","node_modules/ssh2/lib/protocol/Protocol.js","node_modules/ssh2/lib/protocol/SFTP.js","node_modules/ssh2/lib/protocol/constants.js","node_modules/ssh2/lib/protocol/crypto.js","node_modules/ssh2/lib/protocol/crypto/poly1305.js","node_modules/ssh2/lib/protocol/handlers.js","node_modules/ssh2/lib/protocol/handlers.misc.js","node_modules/ssh2/lib/protocol/kex.js","node_modules/ssh2/lib/protocol/keyParser.js","node_modules/ssh2/lib/protocol/node-fs-compat.js","node_modules/ssh2/lib/protocol/utils.js","node_modules/ssh2/lib/protocol/zlib.js","node_modules/ssh2/lib/server.js","node_modules/ssh2/lib/utils.js","node_modules/ssh2/package.json","node_modules/tweetnacl/nacl-fast.js","node_modules/tweetnacl/nacl.js","node_modules/tweetnacl/package.json"]);
function checkedRuntimeClosure(closure: FrozenArchivedSshRuntime) {
    assert.ok(closure && closure.readerGit==='7984e80331d70a2bee690098229f35fdb154e274' &&
        closure.frozenLockSHA256==='8ef39b7f12d0b127c48dd4cc5b4dba45d485faa7e6067f0f38343b9430210c6d' &&
        Array.isArray(closure.rows) && closure.rows.length===sshFiles.length);
    let total=0;
    return closure.rows.map((row,i)=>{
        assert.ok(row && row.rel===sshFiles[i] && row.body instanceof Uint8Array &&
            Number.isSafeInteger(row.size) && row.size>0 && row.size<=4*1024*1024 &&
            row.body.byteLength===row.size);
        total+=row.size;assert.ok(total<=8*1024*1024);
        const body=Buffer.from(row.body);
        assert.equal(sha(body),row.sha256);
        return {rel:row.rel,body};
    });
}
type Evidence = Readonly<{
    sourceTree:typeof selectedTree;
    transformedMainSHA256:typeof mainSourceSHA;
    planSHA256:string;
    payloadSHA256:string;
    appFiles:readonly Pin[];
}>;
export type FrozenLinuxPayloadSourceAdmission = Readonly<{
    sourceTree:typeof selectedTree;
    sourceRoot:string;
    toolRoot:string;
    /** The future sealed provider must recheck exact source tree and actual locked tool bytes together. */
    recheckReadOnlySourceAndCompiler(): void;
    /** Exact independently verified byte rows from the stock locked archive reader, no package loading. */
    readAppLocalSshRuntime(): FrozenArchivedSshRuntime;
}>;

const attempts = new WeakSet<FrozenLinuxCancelSeed>();
const evidence = new WeakMap<FrozenLinuxCancelSeed,Evidence>();
type AppDirectoryLease = { fd:number; named:string; identity?: {dev:bigint; ino:bigint; uid:bigint; mode:bigint} };
const held = new WeakMap<FrozenLinuxCancelSeed, AppDirectoryLease>();
const invalid = new WeakSet<FrozenLinuxCancelSeed>();
const canonical = (p:string) => path.isAbsolute(p) && path.normalize(p)===p && fs.realpathSync.native(p)===p;
const flags = () => fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK;
function safeRel(p:string) { return p.length<=230 && p.split('/').length<=12 && fileRx.test(p); }
function regular(file:string, max:number) {
    assert.ok(canonical(file));
    const pre=fs.lstatSync(file,{bigint:true});
    assert.ok(pre.isFile() && !pre.isSymbolicLink() && pre.nlink===1n && pre.size>=0n &&
        pre.size<=BigInt(max));
    const fd=fs.openSync(file,flags());
    const signature=(r:fs.BigIntStats)=>[r.dev,r.ino,r.mode,r.uid,r.nlink,r.size,r.mtimeNs,r.ctimeNs];
    try {
        assert.ok(fd>2 && fs.realpathSync.native('/proc/self/fd/'+fd)===file);
        assert.deepEqual(signature(fs.fstatSync(fd,{bigint:true})),signature(pre));
        const buf=Buffer.alloc(Number(pre.size));
        let offset=0;
        while(offset<buf.length) {
            const n=fs.readSync(fd,buf,offset,buf.length-offset,offset);
            assert.ok(n>0);offset+=n;
        }
        assert.equal(fs.readSync(fd,Buffer.alloc(1),0,1,offset),0);
        assert.deepEqual(signature(fs.fstatSync(fd,{bigint:true})),signature(pre));
        assert.deepEqual(signature(fs.lstatSync(file,{bigint:true})),signature(pre));
        return buf;
    } finally { fs.closeSync(fd); }
}
function normalTree(root:string, add:(file:string,rel:string)=>void, allowDir: (rel:string)=>boolean = () => true) {
    let n=0;
    const visit=(prefix:string)=>{
        const here=path.resolve(root,prefix);
        assert.ok(canonical(here) && ++n<=3000);
        const dir=fs.opendirSync(here);
        try {
            for(let row;(row=dir.readSync());) {
                const rel=prefix+row.name;
                assert.ok(safeRel(rel) && ++n<=3000);
                if(row.isDirectory()) { assert.ok(allowDir(rel+'/')); visit(rel+'/'); }
                else {assert.ok(row.isFile() && !row.isSymbolicLink()); add(path.join(root,rel),rel);}
            }
        } finally { dir.closeSync(); }
    };
    visit('');
}
function exactPhysical(file:string, root:string, modules:string) {
    const p=path.isAbsolute(file)?path.resolve(file):path.resolve(root,file);
    assert.ok((p.startsWith(root+'/')||p.startsWith(modules+'/')) && canonical(p) && fs.statSync(p).isFile());
}
function assertLoadedToolBindings(modules:string, cssRequired=false) {
    const items=(process.report.getReport() as {sharedObjects?:string[]}).sharedObjects;
    assert.ok(Array.isArray(items));
    const selected=items.filter((name)=>/rolldown/i.test(name)&&name.endsWith('.node'));
    assert.deepEqual(selected,[path.join(modules,'@rolldown/binding-linux-x64-gnu/rolldown-binding.linux-x64-gnu.node')]);
    const css=items.filter((name)=>/lightningcss/i.test(name)&&name.endsWith('.node'));
    assert.ok(css.length<=1 && (!css.length?!cssRequired:
        css[0]===path.join(modules,'lightningcss-linux-x64-gnu/lightningcss.linux-x64-gnu.node')));
}

function verifyHeldApp(seed: FrozenLinuxCancelSeed) {
    assert.ok(!invalid.has(seed));
    const lease=held.get(seed);assert.ok(lease && lease.fd>2 && lease.identity);
    const identity=lease.identity;
    const descriptor='/proc/self/fd/'+lease.fd;
    const visible=fs.lstatSync(lease.named,{bigint:true});
    const file=fs.fstatSync(lease.fd,{bigint:true});
    const same=(v:fs.BigIntStats)=>v.isDirectory()&&!v.isSymbolicLink()&&v.dev===identity.dev&&
        v.ino===identity.ino&&v.uid===identity.uid&&v.mode===identity.mode;
    assert.ok(canonical(lease.named) && fs.realpathSync.native(descriptor)===lease.named &&
        same(visible)&&same(file)&&same(fs.statSync(descriptor,{bigint:true})));
}
function materializePrivateApp(
    seed: FrozenLinuxCancelSeed, app: string, assets: ReadonlyMap<string,Buffer>, recheck: () => void,
): readonly Pin[] {
    assert.ok(!held.has(seed) && !invalid.has(seed) && assets.size>0 && assets.size<=1500);
    let expected=0;
    for (const [rel,data] of assets) {
        assert.ok(safeRel(rel)&&Buffer.isBuffer(data));
        expected+=data.length;assert.ok(expected<=limit);
    }
    fs.mkdirSync(app,{mode:0o700});
    assert.ok(canonical(app) && fs.constants.O_DIRECTORY>0 && fs.constants.O_NOFOLLOW>0);
    const fd=fs.openSync(app,flags()|fs.constants.O_DIRECTORY);
    const locator='/proc/self/fd/'+fd;
    const provisional:AppDirectoryLease={fd,named:app};
    held.set(seed,provisional);
    try {
        const state=fs.fstatSync(fd,{bigint:true});
        assert.ok(fd>2 && state.isDirectory() && (state.mode&0o7777n)===0o700n && process.getuid &&
            process.geteuid && process.getuid()>0 && process.getuid()===process.geteuid() &&
            state.uid===BigInt(process.getuid()));
        provisional.identity={dev:state.dev,ino:state.ino,uid:state.uid,mode:state.mode};
    } catch(error) {
        invalid.add(seed);
        throw error;
    }
    const verifyApp=()=>verifyHeldApp(seed);
    verifyApp();
    const dirs=new Set<string>();
    const pins:Pin[]=[];
    for(const [rel,data] of [...assets].sort(([a],[b])=>a<b?-1:1)){
        verifyApp();
        const pieces=rel.split('/');
        let prefix='';
        for(const part of pieces.slice(0,-1)){
            prefix+=part+'/';
            const dir=path.join(locator,prefix);
            if(!dirs.has(prefix)){fs.mkdirSync(dir,{mode:0o700});dirs.add(prefix);}
            assert.ok(canonical(path.join(app,prefix.slice(0,-1)))&&fs.lstatSync(dir).isDirectory());
        }
        const file=path.join(locator,rel);
        const leaf=fs.openSync(file,fs.constants.O_WRONLY|fs.constants.O_NOFOLLOW|fs.constants.O_CREAT|fs.constants.O_EXCL,0o600);
        try {assert.ok(leaf>2&&fs.realpathSync.native('/proc/self/fd/'+leaf)===path.join(app,rel));
            fs.writeFileSync(leaf,data);fs.fsyncSync(leaf);}
        finally{fs.closeSync(leaf);}
        pins.push(Object.freeze({rel,size:data.length,sha256:sha(data)}));
    }
    const scanned=new Set<string>();
    normalTree(app,(file,rel)=>{
        const intended=assets.get(rel);
        assert.ok(intended&&!scanned.has(rel));
        const actual=regular(file,intended.length);
        assert.ok(actual.equals(intended));
        scanned.add(rel);
    },(dir)=>dirs.has(dir));
    verifyApp();assert.equal(scanned.size,assets.size);
    recheck();
    return Object.freeze(pins);
}

/**
 * Dormant one-job fresh compiler/emitter. Not called by the compile-only job.
 * A future trusted exact source+tool provider, opaque owned seed and narrow file
 * permission are all needed. Returns data-only payload receipt, not launch permission.
 */
export async function emitFrozenLinuxCancelPayload(seed: FrozenLinuxCancelSeed) {
    assert.ok(!attempts.has(seed) && process.platform==='linux' && process.arch==='x64');
    const admission=readFrozenLinuxPayloadAdmission(seed);
    assert.ok(admission && Object.isFrozen(admission) && admission.sourceTree===selectedTree);
    const seedBuild=borrowFrozenLinuxCancelSeedBuild(seed);
    attempts.add(seed);
    const root=admission.sourceRoot, toolRoot=admission.toolRoot, modules=path.join(toolRoot,'node_modules');
    const job=seedBuild.root, app=path.join(job,'app');
    const separate=(a:string,b:string)=>a!==b && !a.startsWith(b+'/') && !b.startsWith(a+'/');
    assert.ok(canonical(root) && canonical(toolRoot) && canonical(job) && canonical(modules) &&
        separate(job,root) && separate(job,toolRoot) && process.cwd()===root &&
        process.permission.has('fs.write',job) && !process.permission.has('fs.write',root) &&
        !process.permission.has('fs.write',toolRoot));
    assert.equal(process.version,'v24.22.0');
    const marker=path.join(toolRoot,'pnpm-workspace.yaml');
    const readBoundary=()=>assert.equal(regular(marker,13).toString('utf8'),'packages: []\n');
    const recheck=()=>{ admission.recheckReadOnlySourceAndCompiler(); seedBuild.recheck(); readBoundary(); };
    recheck();
    const ssh=checkedRuntimeClosure(admission.readAppLocalSshRuntime());
    const resolve=createRequire(import.meta.url).resolve;
    assert.equal(fileURLToPath(import.meta.resolve('esbuild')),path.join(modules,'esbuild/lib/main.js'));
    assert.equal(fileURLToPath(import.meta.resolve('vite')),path.join(modules,'vite/dist/node/index.js'));
    assert.equal(resolve('@esbuild/linux-x64/bin/esbuild'),path.join(modules,'@esbuild/linux-x64/bin/esbuild'));
    assert.equal(resolve('@rolldown/binding-linux-x64-gnu'),path.join(modules,'@rolldown/binding-linux-x64-gnu/rolldown-binding.linux-x64-gnu.node'));
    assert.equal(resolve('lightningcss-linux-x64-gnu'),path.join(modules,'lightningcss-linux-x64-gnu/lightningcss.linux-x64-gnu.node'));
    const esbuild=await import('esbuild'), vite=await import('vite');
    assert.equal(esbuild.version,'0.28.2');assert.equal(vite.version,'8.3.2');
    assert.equal(vite.searchForWorkspaceRoot(root),toolRoot);
    assertLoadedToolBindings(modules);
    const read=(rel:string)=>{assert.ok(safeRel(rel));return regular(path.join(root,rel),1024*1024);};
    const {sourceCommit,sourceTree,files}=JSON.parse(frozenNativeCancelInventory);
    const base={sourceCommit,sourceTree,realm:'source-only' as const,
        inventory:Buffer.from(frozenNativeCancelInventory),anchors:Buffer.from(frozenNativeCancelAnchors),
        files:files.map((r:{path:string;mode:'100644'})=>({path:r.path,mode:r.mode,bytes:read(r.path)})),
    };
    const extra={base,sourceCommit,sourceTree,realm:'source-only' as const,
        inventory:Buffer.from(frozenNativeCancelSupplementInventory),
        files:JSON.parse(frozenNativeCancelSupplementInventory).map((r:{path:string;mode:'100644';layer:'runtime-add'|'typecheck-only-add'})=>
            ({path:r.path,mode:r.mode,layer:r.layer,bytes:read(r.path),readback:read(r.path)})),
    };
    checkFrozenNativeCancelSupplement(profile,base,extra);
    const transformMain=prepareFrozenNativeCancelMainTransform(profile,base);
    const transformTap=prepareFrozenCancelTapTransform(profile,base);
    assert.equal(sha(read(planName)),oldPlanSHA);
    assert.equal(sha(seedBuild.plan.text),seedBuild.plan.sha256);
    const overlays=new Map([
        [main,transformMain(main,read(main))],[host,transformTap(host,read(host))],
        [worker,transformTap(worker,read(worker))],[planName,seedBuild.plan.text],
    ]);
    assert.equal(sha(overlays.get(main)!),mainSourceSHA);
    assert.equal(sha(overlays.get(host)!),'73f6ec7bd09b1c84cbd4dbb042bef1cea9fba5abcf86beb28c890cfbe4e3bc5c');
    assert.equal(sha(overlays.get(worker)!),'99b29531e92f667e695cab375322cc635a3e46d435e42a4aafb0f1b583fffd97');
    const loaded=new Set<string>();
    let setup=false;
    const taps:EsbuildPlugin={name:'private-frozen-linux-seeded-main',setup(build){
        assert.equal(setup,false);setup=true;
        build.onLoad({namespace:'file',filter:/(?:\/electron\/(?:main|capture-host)|\/tests\/fixtures\/memory-product-(?:worker-faults|frozen-native-cancel-local-plan))\.ts$/},
            ({path:selected})=>{
                assert.ok(selected.startsWith(root+'/'));
                const key=selected.slice(root.length+1), contents=overlays.get(key);
                assert.ok(contents!==undefined && !loaded.has(key));
                loaded.add(key);
                return {contents,loader:'ts',resolveDir:path.dirname(selected)};
            });
    }};
    const assets=new Map<string,Buffer>();
    let total=0;
    const add=(rel:string,data:Uint8Array|string)=>{
        assert.ok(safeRel(rel)&&!assets.has(rel)&&assets.size<1500);
        const b=typeof data==='string'?Buffer.from(data,'utf8'):Buffer.from(data);
        total+=b.length;
        assert.ok(total<=limit);
        assets.set(rel,b);
    };
    for (const kind of ['main','preload'] as const) {
        const rel='dist-electron/'+kind+'.cjs', outfile=path.join(app,rel);
        const result=await esbuild.build({absWorkingDir:root,entryPoints:['electron/'+kind+'.ts'],bundle:true,
            platform:'node',format:'cjs',outfile,external:['electron','ssh2'],metafile:true,write:false,
            logLevel:'silent',plugins:kind==='main'?[taps]:[]});
        assert.ok(result.warnings.length===0 && result.outputFiles?.length===1 &&
            result.outputFiles[0].path===outfile && result.outputFiles[0].contents.length>0 && result.metafile);
        const keys=Object.keys(result.metafile.inputs);
        assert.ok(keys.length>0 && keys.length<=2048 && keys.includes('electron/'+kind+'.ts'));
        for (const key of keys) exactPhysical(key,root,modules);
        if(kind==='main') assert.ok(setup && loaded.size===4 && keys.includes(planName));
        if(kind==='preload') assert.ok(!keys.includes(planName));
        add(rel,result.outputFiles[0].contents);
    }
    let graphObserved=false;
    const graph:VitePlugin={name:'private-seeded-renderer-observe',generateBundle(){
        assert.equal(graphObserved,false);graphObserved=true;
        const ids=[...this.getModuleIds()];
        assert.ok(ids.length>0&&ids.length<=4096&&ids.includes(path.join(root,'src/main.tsx')));
        for(const m of ids) {
            if(m.startsWith('\0')) assert.ok(m.length<=4096&&!/[\r\n]/.test(m));
            else exactPhysical(m.split('?')[0],root,modules);
        }
        assert.ok(!ids.some((p)=>p.includes('frozen-native-cancel-local-plan')));
    }};
    const built=await vite.build({root,mode:'production',configLoader:'runner',configFile:path.join(root,'vite.config.mts'),
        logLevel:'silent',build:{write:false},plugins:[graph]});
    assert.ok(graphObserved&&vite.searchForWorkspaceRoot(root)===toolRoot);
    assertLoadedToolBindings(modules,true);
    const results=Array.isArray(built)?built:[built];
    assert.ok(results.length>0&&results.length<=16);
    let html=0, entries=0;
    for(const r of results){
        assert.ok('output' in r);
        for(const item of r.output){
            assert.ok(++entries<=256);
            if(item.type==='asset'&&item.fileName==='index.html')html++;
            add('dist/'+item.fileName,item.type==='asset'?item.source:item.code);
        }
    }
    assert.equal(html,1);
    normalTree(path.join(root,'public'),(file,rel)=>add('dist/'+rel,regular(file,16*1024*1024)));
    for(const row of ssh)add(row.rel,row.body);
    assert.ok(assets.has('dist/app-icon.png'));
    const meta=JSON.parse(read('package.json').toString('utf8'));
    assert.ok(typeof meta.name==='string'&&typeof meta.productName==='string'&&meta.version==='0.6.0');
    add('package.json',JSON.stringify({name:meta.name,productName:meta.productName,version:meta.version,main:'dist-electron/main.cjs'}));
    recheck();
    const pins=materializePrivateApp(seed,app,assets,recheck);
    const receipt=Object.freeze({sourceTree:selectedTree,transformedMainSHA256:mainSourceSHA,
        planSHA256:seedBuild.plan.sha256,payloadSHA256:sha(JSON.stringify(pins)),appFiles:pins});
    evidence.set(seed,receipt);
    return receipt;
}

/** Genuine same-job lineage only; no runtime/broker permission. */
export function readFrozenLinuxEmittedPayload(seed: FrozenLinuxCancelSeed): Evidence | undefined {
    const row=evidence.get(seed);
    if(!row)return;
    try { verifyHeldApp(seed); return row; }
    catch { invalid.add(seed); return undefined; }
}
