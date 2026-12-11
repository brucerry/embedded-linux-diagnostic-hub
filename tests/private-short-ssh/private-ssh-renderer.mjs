import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,mkdtemp} from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const repo='/workspace/shared/recover-1717.IoRYHN/hub';
const digest=x=>createHash('sha256').update(x).digest('hex');
const expected={
    'src/main.tsx':'62e4322656fbdb8d40d7f454f949e7a3a32c8b44182d5bc5cdd2b9c0240843fd',
    'src/features/automation/AutomationPage.tsx':'53c4e9f4d6348698e09ffad6a151aa87a1408d2c58207a6833b634223cae36e2',
    'tests/fixtures/memory-product-app.tsx':'4108d156cbcdfff02c44a710cffa20cdaf527ba470b1d988ef46b354555543a1',
};
function sliceMethod(source,start,end){
    assert.equal(source.split(start).length,2);
    const offset=source.indexOf(start), high=source.indexOf(end,offset);
    assert.ok(high>offset);
    return source.slice(offset,high);
}
const files=await Promise.all(Object.entries(expected).map(async([file,hash])=>{
    const source=await readFile(path.join(repo,file),'utf8');
    assert.equal(digest(source),hash,'Private SSH renderer source mismatch: '+file);
    return [file,source];
}));
const byFile=Object.fromEntries(files);
const fixture=byFile['tests/fixtures/memory-product-app.tsx'];
const catalog=sliceMethod(fixture,'    async catalog() {','    async clear(');
const read=sliceMethod(fixture,'    async readSummary(id: string) {','    async closeRepository()');
const anchor='    useEffect(() => props.serial.subscribe(setSerialStatus), [props.serial]);';
const planned=new Map();
const entry='src/main.tsx', page='src/features/automation/AutomationPage.tsx';
assert.equal(byFile[page].split(anchor).length,2);
planned.set(page,byFile[page].replace(anchor,`    useEffect(() => {
        const observed = runner.current;
        if (!observed) throw Error('The actual FlowRunner is not mounted');
        const read = () => ({ busy: observed.busy, cleanupPending: observed.cleanupPending });
        (window as any).__privateSshRunnerState = read;
        return () => {
            if ((window as any).__privateSshRunnerState === read)
                delete (window as any).__privateSshRunnerState;
        };
    }, []);
`+anchor));
planned.set(entry,byFile[entry]+`
import { openCaptureRepository as openExactRepository } from './features/automation/capture/repository';
import { captureVerifier } from '../shared/capture-store';
function openCaptureRepository() {
    if (location.protocol !== 'app:' || !window.diagnosticHub?.captureStorage)
        throw Error('Private SSH test requires the packaged native repository.');
    return openExactRepository();
}
if (location.protocol !== 'app:') throw Error('Private desktop fixture requires app protocol.');
Object.defineProperty(window, 'memoryProduct', {value:Object.freeze({
${catalog}
${read}
    runnerState() {
        const state=(window as any).__privateSshRunnerState;
        if (typeof state!=='function') throw Error('Actual automation runner not mounted.');
        return state();
    }
}), configurable:false, enumerable:false, writable:false});
`);
const {build}=await import(pathToFileURL(path.join(repo,'node_modules/vite/dist/node/index.js')));
const seen=new Set();
const out=await mkdtemp('/workspace/shared/hub-short-ssh-renderer.');
await build({root:repo,configFile:path.join(repo,'vite.config.mts'),mode:'desktop',
    plugins:[{name:'private-ssh-renderer-only',enforce:'pre',transform(source,id){
        const key=path.relative(repo,id);
        if(!planned.has(key))return;
        assert.equal(digest(source),expected[key],'Unexpected loader bytes');
        seen.add(key);
        return {code:planned.get(key),map:null};
    }}],build:{outDir:out,emptyOutDir:false}});
assert.equal(seen.size,2);
const html=await readFile(path.join(out,'index.html'),'utf8');
assert.match(html,/assets\//);
console.log(JSON.stringify({out,pins:expected,htmlSha256:digest(html),runtimeExecuted:false}));
