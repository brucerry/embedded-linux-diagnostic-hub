import assert from 'node:assert/strict';
import path from 'node:path';
import * as fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {createOwnedWebFiles} from '../lib/owned-web-files.mjs';
import {readStableArtifactFile} from '../lib/stable-artifact-file.mjs';
import {inspectStagedWebLauncherProfile} from '../lib/staged-web-launcher-profile.mjs';

const sha=x=>createHash('sha256').update(x).digest('hex');
const engines=['chromium','firefox','webkit'];
const versions={chromium:'153.0.8010.12',firefox:'155.0',webkit:'26.6'};
const revisions={chromium:'1243',firefox:'1543',webkit:'2359'};
const canonical=x=>Buffer.from(JSON.stringify(x)+'\n');
const hash=/^[a-f0-9]{64}$/;
let phase='context';
try {
    assert.equal(process.platform,'linux');assert.equal(process.arch,'x64');assert.ok(process.getuid()>0);
    const env=process.env;
    assert.equal(env.GITHUB_REPOSITORY,'brucerry/embedded-linux-diagnostic-hub');
    assert.equal(env.GITHUB_REF,'refs/heads/ci/v060-web-launcher-replay-20261223');
    assert.equal(env.GITHUB_EVENT_NAME,'push');assert.equal(env.RUNNER_ENVIRONMENT,'github-hosted');
    assert.equal(env.GITHUB_RUN_ATTEMPT,'1');assert.equal(env.GITHUB_JOB,'archive');
    const [sourceCommit,sourceTree]=process.argv.slice(2);
    assert.equal(process.argv.length,4);
    for(const x of [sourceCommit,sourceTree])assert.match(x,/^[a-f0-9]{40}$/);
    assert.equal(sourceCommit,env.GITHUB_SHA);assert.equal(sourceCommit,env.GITHUB_WORKFLOW_SHA);
    assert.match(env.GITHUB_RUN_ID,/^[1-9][0-9]{0,31}$/);
    assert.match(env.EXPECTED_OBSERVER_JOB_ID,/^[1-9][0-9]{0,31}$/);
    for(const k of ['EXPECTED_SELECTION_SHA256','EXPECTED_ARCHIVE_SHA256','EXPECTED_CHECKSUM_SHA256','EXPECTED_BUILD_SHA256'])assert.match(env[k],hash);
    const context={scope:'web',version:'0.6.0',sourceCommit,sourceTree,runId:env.GITHUB_RUN_ID,runAttempt:'1',jobKey:'archive'};
    const observer={runId:context.runId,runAttempt:context.runAttempt,jobId:env.EXPECTED_OBSERVER_JOB_ID,toolingCommit:sourceCommit};
    const root=await fs.realpath(process.cwd());assert.equal(root,process.cwd());assert.equal(root,env.GITHUB_WORKSPACE);
    const validation=path.join(root,'validation'),directory=path.join(validation,'current-web-'+context.runId);
    const dirs=new Map();
    async function privateDirectory(dir){
        const facts=await fs.lstat(dir);
        assert.ok(facts.isDirectory()&&!facts.isSymbolicLink()&&facts.uid===process.getuid()&&(facts.mode&0o077)===0);
        assert.equal(await fs.realpath(dir),dir);
        return facts;
    }
    for(const dir of [validation,directory])dirs.set(dir,await privateDirectory(dir));
    function privateFile(facts){
        assert.ok(facts.isFile()&&!facts.isSymbolicLink()&&facts.nlink===1&&facts.uid===process.getuid()&&(facts.mode&0o077)===0);
        return facts;
    }
    const read=async (base,name,max)=>{
        const owned=createOwnedWebFiles(fs);
        let port=owned.filesystem;
        if(base===validation||base===directory){
            const original=port;
            port={...original,
                lstat:async file=>privateFile(await original.lstat(file)),
                open:async (...args)=>{
                    const handle=await original.open(...args);
                    return {...handle,stat:async()=>privateFile(await handle.stat())};
                }};
        }
        try{return (await readStableArtifactFile(base,name,max,port)).bytes;}
        finally{owned.owner.assertSettled();}
    };
    phase='selection';
    const selectionBytes=await read(validation,'web-startup-selection.json',16*1024);
    assert.equal(sha(selectionBytes),env.EXPECTED_SELECTION_SHA256);
    const selection=JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(selectionBytes));
    assert.ok(canonical(selection).equals(selectionBytes));
    assert.deepEqual(selection,{artifactDirectory:'validation/current-web-'+context.runId,context,observer});
    phase='locked-browser-metadata';
    // This is an independent expected *package* metadata check, not a
    // runtime identity measurement. WebKit's SDK value is a constant.
    const browserBytes=await read(root,'node_modules/playwright-core/browsers.json',1024*1024);
    assert.equal(sha(browserBytes),'545d52f8382c391e605562c330e9c1c534a16045898203037a49bb8bd769a946');
    const metadata=JSON.parse(browserBytes.toString('utf8'));
    for(const engine of engines){
        const match=metadata.browsers.filter(x=>x.name===engine);assert.equal(match.length,1);
        assert.equal(match[0].revision,revisions[engine]);assert.equal(match[0].browserVersion,versions[engine]);
    }
    phase='pre-observer-byte-binding';
    const archiveName='Diagnostic-Hub-Web-0.6.0.zip',fixed=new Map([
        [archiveName,[directory,archiveName,128*1024**2,env.EXPECTED_ARCHIVE_SHA256]],
        [archiveName+'.sha256',[directory,archiveName+'.sha256',1024,env.EXPECTED_CHECKSUM_SHA256]],
        ['web/web-build.json',[directory,'web-build.json',16*1024**2,env.EXPECTED_BUILD_SHA256]],
    ]);
    for(const engine of engines)for(const role of ['startup','direct-browser','namespace-retirement']){
        const name=engine+'-'+role+'.json';
        fixed.set('web/'+name,[validation,name,role==='startup'?1024**2:128*1024,null]);
    }
    const index=new Map();
    for(const [name,[base,relative,maximum,expected]] of fixed){
        const bytes=await read(base,relative,maximum),digest=sha(bytes);
        if(expected!==null)assert.equal(digest,expected);
        index.set(name,{bytes:bytes.length,sha256:digest});
    }
    const artifact=name=>({name,...index.get(name)});
    const evidence=[...index].filter(([name])=>name.startsWith('web/')).map(([name,ref])=>({path:name,...ref}));
    const cases=['web-archive-source-integrity',...engines.map(e=>'web-'+e),'web-product-resource-qualification'].map(id=>({id,evidence:[]}));
    for(const ref of evidence){
        const id=ref.path==='web/web-build.json'?'web-archive-source-integrity':'web-'+ref.path.slice(4).split('-')[0];
        cases.find(x=>x.id===id).evidence.push(ref);
    }
    phase='wrapped-replay';
    const result=await inspectStagedWebLauncherProfile({scope:'web',browserVersions:versions,cases},
        {context,observer,archive:artifact(archiveName),checksum:artifact(archiveName+'.sha256'),evidence,browserVersions:versions},
        async(name,max)=>{const f=fixed.get(name);assert.ok(f&&f[2]===max);return read(f[0],f[1],max);});
    assert.equal(result.status,'direct-web-startup-launchers-correlated-unqualified');
    assert.equal(result.releaseAcceptance,false);
    assert.equal(result.issuerProvenance,'unverified');assert.equal(result.loadedImageProvenance,'unverified');assert.equal(result.soakIdentity,'unverified');
    assert.deepEqual(result.launchers.map(x=>x.engine),engines);
    assert.equal(sha(await read(validation,'web-startup-selection.json',16*1024)),env.EXPECTED_SELECTION_SHA256);
    for(const [dir,prior] of dirs){const current=await privateDirectory(dir);for(const k of ['dev','ino','mode','uid','nlink','size','mtimeMs','ctimeMs'])assert.equal(current[k],prior[k]);}
    console.log('HUB_WEB_DIRECT_STARTUP_LAUNCHERS_REPLAYED_UNQUALIFIED');
}catch{
    console.error('HUB_WEB_DIRECT_STARTUP_REPLAY_REFUSED phase='+phase);
    process.exitCode=1;
}
