import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { build as desktopBuild, version as esbuildVersion } from 'esbuild';
import { build as rendererBuild, version as viteVersion, type Plugin } from 'vite';
import {
    frozenNativeCancelAnchors, frozenNativeCancelInventory,
} from './memory-product-frozen-native-cancel-pins';
import { frozenNativeCancelSupplementInventory } from './memory-product-frozen-native-cancel-supplement';
import { prepareFrozenCancelDesktopCompiler } from './desktop-compiler';

const profile = 'frozen-v060-25940ec-results-cancel' as const;
const check = (ok: unknown) => assert.ok(ok);
const root = process.argv[2];
const toolRoot = process.argv[3];
const outputParent = process.argv[4];
const spool = path.join(outputParent, 'compilation.dat');
const planName = 'tests/fixtures/memory-product-frozen-native-cancel-local-plan.ts';
const planSHA = '06952ecddcfccd2dafa17d89c58b99844aa8a485d62e73f37e6f42feceb680c7';
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
check(process.argv.length === 5 && root && toolRoot && outputParent && process.cwd() === root &&
    path.dirname(root) === toolRoot && fs.realpathSync(root) === root &&
    fs.realpathSync(toolRoot) === toolRoot && fs.realpathSync.native(outputParent) === outputParent &&
    !outputParent.startsWith(toolRoot + '/') && outputParent !== toolRoot &&
    process.getuid && process.geteuid && process.getuid() > 0 && process.getuid() === process.geteuid() &&
    process.permission.has('fs.write', spool) && !process.permission.has('fs.write', toolRoot));
check(process.platform === 'linux' && process.arch === 'x64' && process.version === 'v24.22.0' &&
    esbuildVersion === '0.28.2' && viteVersion === '8.3.2');
const packageRoot = path.join(toolRoot, 'node_modules');
check(!process.permission.has('fs.write', packageRoot) &&
    !process.permission.has('fs.write', root) &&
    !process.permission.has('fs.write', path.join(root, 'vite.config.mts.timestamp-refused.mjs')));
const resolve = createRequire(import.meta.url).resolve;
const esbuildBinary = path.join(packageRoot, '@esbuild/linux-x64/bin/esbuild');
const rolldownBinding = path.join(packageRoot,
    '@rolldown/binding-linux-x64-gnu/rolldown-binding.linux-x64-gnu.node');
const lightningBinding = path.join(packageRoot, 'lightningcss-linux-x64-gnu/lightningcss.linux-x64-gnu.node');
check(resolve('lightningcss-linux-x64-gnu') === lightningBinding &&
      fs.realpathSync(lightningBinding) === lightningBinding &&
      resolve('@esbuild/linux-x64/bin/esbuild') === esbuildBinary &&
      resolve('@rolldown/binding-linux-x64-gnu') === rolldownBinding &&
      fs.realpathSync(esbuildBinary) === esbuildBinary &&
      fs.realpathSync(rolldownBinding) === rolldownBinding &&
      fs.realpathSync(lightningBinding) === lightningBinding &&
      fileURLToPath(import.meta.resolve('esbuild')) === path.join(packageRoot, 'esbuild/lib/main.js') &&
      fileURLToPath(import.meta.resolve('vite')) === path.join(packageRoot, 'vite/dist/node/index.js'));
function verifyLoadedBindings(cssRequired = false) {
    const modules = (process.report.getReport() as { sharedObjects?: string[] }).sharedObjects;
    check(Array.isArray(modules));
    const bindings = modules!.filter((name) => /rolldown/i.test(name) && name.endsWith('.node'));
    check(bindings.length === 1 && bindings[0] === rolldownBinding);
    const css = modules!.filter((name) => /lightningcss/i.test(name) && name.endsWith('.node'));
    check(css.length <= 1 && (!css.length ? !cssRequired : css[0] === lightningBinding));
}
verifyLoadedBindings();

const inventory = Buffer.from(frozenNativeCancelInventory);
const anchors = Buffer.from(frozenNativeCancelAnchors);
const extraInventory = Buffer.from(frozenNativeCancelSupplementInventory);
const {sourceCommit, sourceTree, realm, files} = JSON.parse(frozenNativeCancelInventory);
function fileMode(mode: unknown): '100644' {
    assert.equal(mode, '100644');
    return '100644';
}
function layerName(layer: unknown): 'runtime-add' | 'typecheck-only-add' {
    assert.ok(layer === 'runtime-add' || layer === 'typecheck-only-add');
    return layer;
}
function bytes(rel: string) {
    const name = path.join(root, rel);
    check(fs.realpathSync(name) === name && name.startsWith(root + '/') && fs.statSync(name).isFile());
    return fs.readFileSync(name);
}
assert.equal(realm, 'source-only');
const base = {sourceCommit, sourceTree, realm: 'source-only' as const, inventory, anchors,
    files: files.map(({path, mode}: {path: string; mode: unknown}) =>
        ({path, mode: fileMode(mode), bytes: bytes(path)}))};
const extra = {base, sourceCommit, sourceTree, realm: 'source-only' as const, inventory: extraInventory,
    files: JSON.parse(frozenNativeCancelSupplementInventory).map(
        ({path, mode, layer}: {path: string; mode: unknown; layer: unknown}) =>
            ({path, mode: fileMode(mode), layer: layerName(layer), bytes: bytes(path), readback: bytes(path)}))};
const taps = prepareFrozenCancelDesktopCompiler(profile, root, base, extra);
assert.equal(sha(bytes(planName)),planSHA); // Literal undefined plan, never an actual seed.
const assets = new Map<string, Buffer>();
let total = 0;
const add = (rel: string, value: Uint8Array | string) => {
    const parts = rel.split('/');
    check(rel.length <= 230 && parts.length <= 8 && parts.every(part =>
        /^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,79}$/u.test(part) && !part.endsWith('.') &&
        !part.toLowerCase().endsWith('.node')) && !assets.has(rel) && assets.size < 1500);
    const buf = typeof value === 'string' ? Buffer.from(value,'utf8') : Buffer.from(value);
    total += buf.length;
    check(total <= 96 * 1024 * 1024 && buf.length <= 32 * 1024 * 1024);
    assets.set(rel, buf);
};

function physical(name: string) {
    const selected = path.isAbsolute(name) ? path.resolve(name) : path.resolve(root, name);
    check((selected.startsWith(root + '/') || selected.startsWith(packageRoot + '/')) &&
        fs.realpathSync(selected) === selected && fs.statSync(selected).isFile());
}
for (const entry of ['main','preload'] as const) {
    const outfile = path.join(toolRoot, entry + '.cjs');
    const r = await desktopBuild({absWorkingDir:root, entryPoints:['electron/' + entry + '.ts'],
        bundle:true, platform:'node', format:'cjs', outfile, external:['electron','ssh2'],
        metafile:true, write:false, logLevel:'silent', plugins:entry === 'main' ? [taps.plugin] : []});
    check(r.warnings.length === 0 && r.outputFiles?.length === 1 &&
        r.outputFiles[0].path === outfile && r.outputFiles[0].contents.length > 0 &&
        r.outputFiles[0].contents.length <= 32 * 1024 * 1024 && r.metafile);
    const inputs = Object.keys(r.metafile!.inputs);
    check(inputs.length > 0 && inputs.length <= 2048 && inputs.includes('electron/' + entry + '.ts'));
    for (const input of inputs) physical(input);
    if (entry === 'main') {
        taps.checkComplete();
        check(inputs.includes(planName));
    } else check(!inputs.includes(planName));
    add('dist-electron/' + entry + '.cjs', r.outputFiles![0].contents);
}
let observed = false;
const graph: Plugin = {
    name:'private-frozen-cancel-ordinary-renderer-observe',
    generateBundle(_opts, outputs) {
        check(!observed); observed = true;
        const ids = [...this.getModuleIds()];
        check(ids.length > 0 && ids.length <= 4096 && ids.includes(path.join(root,'src/main.tsx')) &&
            !ids.some(id => id.includes('frozen-native-cancel-local-plan')));
        for (const id of ids) {
            if (id.startsWith('\0')) {
                // Vite/Rolldown generated module identities: no arbitrary path/URL claim.
                check(id.length <= 4096 && !id.includes('\r') && !id.includes('\n'));
            } else {
                physical(id.split('?')[0]);
            }
        }
        check(Object.keys(outputs).length > 0 && Object.keys(outputs).length <= 256);
    },
};
const rendered = await rendererBuild({root,mode:'production',configLoader:'runner',configFile:path.join(root,'vite.config.mts'),
    logLevel:'silent',build:{write:false},plugins:[graph]});
const sets = Array.isArray(rendered) ? rendered : [rendered];
check(observed && sets.length > 0 && sets.length <= 16);
let entries = 0, totalBytes = 0, indexFiles = 0;
const emitted = new Set<string>();
for (const output of sets) {
    if (!('output' in output)) throw Error('Frozen renderer returned no output.');
    for (const item of output.output) {
        const name = item.fileName;
        check(/^[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*$/.test(name) &&
            !name.split('/').some((piece) => piece === '.' || piece === '..') &&
            !emitted.has(name));
        emitted.add(name);
        if (item.type === 'asset' && name === 'index.html') indexFiles++;
        const data = item.type === 'asset' ? item.source : item.code;
        add('dist/' + name, data);
        totalBytes += typeof data === 'string' ? Buffer.byteLength(data) : data.byteLength;
        check(++entries <= 256 && totalBytes <= 48 * 1024 * 1024);
    }
}
check(entries > 0 && totalBytes > 0 && indexFiles === 1);
verifyLoadedBindings(true);
const publicRoot = path.join(root, 'public');
let publicEntries = 0;
function walkPublic(dir: string, rel: string): void {
    check(fs.realpathSync.native(dir) === dir);
    const here = fs.opendirSync(dir);
    try {
        for (let row; (row = here.readSync()) !== null;) {
            check(++publicEntries <= 1000 && !row.isSymbolicLink());
            const child = path.join(dir, row.name), sub = rel + '/' + row.name;
            if (row.isDirectory()) walkPublic(child, sub);
            else {
                check(row.isFile() && fs.realpathSync.native(child) === child);
                const file = fs.lstatSync(child, {bigint: true});
                check(file.isFile() && file.nlink === 1n && file.size <= 16n * 1024n * 1024n);
                add(sub, fs.readFileSync(child));
            }
        }
    } finally { here.closeSync(); }
}
walkPublic(publicRoot,'dist');
check(assets.has('dist/app-icon.png'));
const meta = JSON.parse(bytes('package.json').toString('utf8'));
check(typeof meta.name === 'string' && typeof meta.productName === 'string' && meta.version === '0.6.0');
add('package.json',JSON.stringify({name:meta.name,productName:meta.productName,
    version:meta.version,main:'dist-electron/main.cjs'}));
assert.equal(sha(bytes(planName)),planSHA);
const uid = BigInt(process.getuid!());
const ownerBefore = fs.lstatSync(outputParent,{bigint:true});
const sameDir = (r: fs.BigIntStats) => r.isDirectory() && r.dev === ownerBefore.dev &&
    r.ino === ownerBefore.ino && r.uid === uid && (r.mode & 0o7777n) === 0o700n;
check(sameDir(ownerBefore) && fs.readdirSync(outputParent).length === 0);
const fd = fs.openSync(spool,fs.constants.O_WRONLY | fs.constants.O_EXCL | fs.constants.O_CREAT |
    fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK,0o600);
const stamp = (s:fs.BigIntStats) => [s.dev,s.ino,s.uid,s.mode,s.nlink,s.size,s.mtimeNs,s.ctimeNs];
try {
    check(fd > 2 && sameDir(fs.lstatSync(outputParent,{bigint:true})));
    fs.writeFileSync(fd,Buffer.from('HUB-A9-UNSEEDED-COMPILATION-v1\n','ascii'));
    for (const [rel,data] of [...assets].sort(([a],[b]) => a < b ? -1 : 1)){
        fs.writeFileSync(fd,Buffer.from(JSON.stringify({rel,size:data.length,sha256:sha(data)})+'\n','ascii'));
        fs.writeFileSync(fd,data);
    }
    fs.writeFileSync(fd,Buffer.from('END\n','ascii'));
    fs.fsyncSync(fd);
    const actual = fs.fstatSync(fd,{bigint:true});
    check(actual.isFile() && actual.uid === uid && actual.nlink === 1n &&
        (actual.mode & 0o7777n) === 0o600n && sameDir(fs.lstatSync(outputParent,{bigint:true})));
    assert.deepEqual(stamp(fs.lstatSync(spool,{bigint:true})),stamp(actual));
} finally { fs.closeSync(fd); }
process.stdout.write('HUB_FROZEN_CANCEL_UNSEEDED_SPOOL_CLOSED\n');
