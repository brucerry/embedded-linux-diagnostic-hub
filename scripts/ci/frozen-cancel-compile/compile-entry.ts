import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import {
    frozenNativeCancelAnchors, frozenNativeCancelInventory,
} from './memory-product-frozen-native-cancel-pins';
import { frozenNativeCancelSupplementInventory } from './memory-product-frozen-native-cancel-supplement';
import { prepareFrozenCancelDesktopCompiler } from './desktop-compiler';

let substage = 'compile-tool-import';
try {
const { build: desktopBuild, version: esbuildVersion } = await import('esbuild');
const { build: rendererBuild, version: viteVersion, searchForWorkspaceRoot } = await import('vite');
substage = 'compile-entry-identity';
const profile = 'frozen-v060-25940ec-results-cancel' as const;
const check = (ok: unknown) => assert.ok(ok);
const root = process.argv[2];
const toolRoot = process.argv[3];
check(process.argv.length === 4 && root && toolRoot && process.cwd() === root &&
    path.dirname(root) === toolRoot && fs.realpathSync(root) === root &&
    fs.realpathSync(toolRoot) === toolRoot);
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
substage = 'compile-source-taps';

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

function physical(name: string) {
    const selected = path.isAbsolute(name) ? path.resolve(name) : path.resolve(root, name);
    check((selected.startsWith(root + '/') || selected.startsWith(packageRoot + '/')) &&
        fs.realpathSync(selected) === selected && fs.statSync(selected).isFile());
}
for (const entry of ['main','preload'] as const) {
    substage = entry === 'main' ? 'compile-main' : 'compile-preload';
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
    if (entry === 'main') taps.checkComplete();
}
let observed = false;
const graph: Plugin = {
    name:'private-frozen-cancel-ordinary-renderer-observe',
    generateBundle(_opts, outputs) {
        check(!observed); observed = true;
        const ids = [...this.getModuleIds()];
        check(ids.length > 0 && ids.length <= 4096 && ids.includes(path.join(root,'src/main.tsx')));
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
substage = 'compile-renderer-boundary';
const workspaceMarker = path.join(toolRoot, 'pnpm-workspace.yaml');
function workspaceBoundary() {
    const s = fs.lstatSync(workspaceMarker);
    check(s.isFile() && !s.isSymbolicLink() && s.nlink === 1 && s.size === 13 &&
        fs.realpathSync(workspaceMarker) === workspaceMarker &&
        fs.readFileSync(workspaceMarker, 'utf8') === 'packages: []\n' &&
        searchForWorkspaceRoot(root) === toolRoot);
}
workspaceBoundary();
substage = 'compile-renderer';
const rendered = await rendererBuild({root,mode:'production',configLoader:'runner',configFile:path.join(root,'vite.config.mts'),
    logLevel:'silent',build:{write:false},plugins:[graph]});
substage = 'compile-renderer-readback';
workspaceBoundary();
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
        totalBytes += typeof data === 'string' ? Buffer.byteLength(data) : data.byteLength;
        check(++entries <= 256 && totalBytes <= 48 * 1024 * 1024);
    }
}
check(entries > 0 && totalBytes > 0 && indexFiles === 1);
verifyLoadedBindings(true);
process.stdout.write('HUB_FROZEN_CANCEL_COMPILE_ONLY_OK\n');
 } catch {
    process.stdout.write('HUB_FROZEN_CANCEL_COMPILE_SUBSTAGE ' + substage + '\n');
    process.exitCode = 1;
}
