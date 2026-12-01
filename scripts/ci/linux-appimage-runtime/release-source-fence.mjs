import { createHash } from 'node:crypto';
import { linuxBuildClosed, assertPublishedLinuxMetadataMode } from '../../lib/linux-build-record.mjs';

const PINNED_RUNTIME = 'a2ec544005ca424d2262b1379e39abef4c21d310b8190aadbbcae8ea9c28f57e';
const names = ['Diagnostic-Hub-linux-x64.AppImage','Diagnostic-Hub-linux-x64.tar.gz'];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const sha = (v,n=64) => typeof v==='string' && v.length===n && /^[a-f0-9]+$/.test(v);
const check = (condition,code) => { if(!condition) throw Error(code); };

// This is an additional input fence. It does not create release records, run tests,
// or make the artifact eligible for upload. Existing qualification gates remain mandatory.
export function checkLinuxReleaseSource({context, planBytes, planSHA256, observed, metadata}) {
    assertPublishedLinuxMetadataMode(metadata);
    check(Buffer.isBuffer(planBytes) && planBytes.length > 0 && planBytes.length < 65536 &&
          sha(planSHA256) && hash(planBytes) === planSHA256, 'LINUX_RELEASE_PLAN_HASH');
    const plan = JSON.parse(planBytes.toString('utf8'));
    linuxBuildClosed(plan,['schema','kind','version','commit','tree','runtimeSHA256','assets']);
    check(plan.schema===1 && plan.kind==='linux-release-producer-plan', 'LINUX_RELEASE_PLAN_KIND');
    check(typeof plan.version==='string' && /^\d+\.\d+\.\d+$/.test(plan.version) &&
          sha(plan.commit,40) && sha(plan.tree,40), 'LINUX_RELEASE_PLAN_SOURCE');
    check(context.tag==='v'+plan.version && context.version===plan.version &&
          context.head===plan.commit && context.tagCommit===plan.commit &&
          context.githubSHA===plan.commit && context.tree===plan.tree && context.trackedClean===true,
          'LINUX_RELEASE_PLAN_SOURCE');
    check(plan.runtimeSHA256===PINNED_RUNTIME && observed.runtimeSHA256===PINNED_RUNTIME,
          'LINUX_RELEASE_PLAN_RUNTIME');
    linuxBuildClosed(plan.assets,names);
    linuxBuildClosed(observed.assets,names);
    linuxBuildClosed(metadata.assets,names);
    check(metadata.version===plan.version && metadata.commit===plan.commit &&
          metadata.platform==='linux' && metadata.arch==='x64', 'LINUX_RELEASE_METADATA_SOURCE');
    for(const name of names) {
        check(sha(plan.assets[name]) && observed.assets[name]===plan.assets[name] &&
              metadata.assets[name]===plan.assets[name], 'LINUX_RELEASE_ASSET_HASH');
    }
    return Object.freeze({version:plan.version,commit:plan.commit,tree:plan.tree,
         planSHA256, runtimeSHA256:PINNED_RUNTIME, readinessOnly:true, publicationAllowed:false});
}

/** Read-only release adapter. Called on separately staged bytes, never on a private staging job. */
export async function inspectLinuxReleaseSource({root,releaseDir,planFile,planSHA256,env}) {
    const {execFileSync} = await import('node:child_process');
    const fs = await import('node:fs/promises');
    const path = await import('node:path');
    const git = (...args) => execFileSync('/usr/bin/git', ['--no-optional-locks', '-C', root,...args],
        {encoding:'utf8',timeout:5000,maxBuffer:65536}).trim();
    const readSmall = async (file,cap=65536) => {
        const p = await fs.open(file, (await import('node:fs')).constants.O_RDONLY |
            (await import('node:fs')).constants.O_NOFOLLOW | (await import('node:fs')).constants.O_NONBLOCK);
        try {
            const s=await p.stat();
            check(s.isFile() && s.nlink===1 && s.size>0 && s.size<cap,'LINUX_RELEASE_INPUT_TYPE');
            const bytes=await p.readFile();
            check(bytes.length===s.size,'LINUX_RELEASE_INPUT_TYPE');
            return bytes;
        } finally {await p.close();}
    };
    // In particular, never parse the asset nor start a package when given actual private metadata.
    const metadata = JSON.parse((await readSmall(path.join(releaseDir,'linux-build-info.json'))).toString('utf8'));
    assertPublishedLinuxMetadataMode(metadata);
    const planBytes = await readSmall(planFile);
    check(env.GITHUB_REF_TYPE==='tag' && /^v\d+\.\d+\.\d+$/.test(env.GITHUB_REF_NAME ?? ''),
        'LINUX_RELEASE_PLAN_SOURCE');
    const tag = env.GITHUB_REF_NAME;
    const context={
        tag,version:JSON.parse(git('show','HEAD:package.json')).version,
        head:git('rev-parse','HEAD'),tree:git('rev-parse','HEAD^{tree}'),
        tagCommit:git('rev-parse','refs/tags/'+tag+'^{commit}'),githubSHA:env.GITHUB_SHA,
        trackedClean:git('status','--porcelain','--untracked-files=no')==='',
    };
    const observed={runtimeSHA256:null,assets:{}};
    const gate=path.join(root,'scripts/ci/linux-appimage-runtime-admission.py');
    for(const name of names) {
        const f=path.join(releaseDir,name), sidecar=(await readSmall(f+'.sha256',512)).toString('utf8');
        if(name.endsWith('.AppImage')) {
            const bytes=execFileSync('/usr/bin/python3',['-IB',gate,f],{timeout:30000,maxBuffer:8192});
            const result=JSON.parse(bytes);
            observed.runtimeSHA256=result.runtimeSHA256;
            observed.assets[name]=result.sha256;
        } else {
            const d=createHash('sha256');
            const {constants}=await import('node:fs');
            const h=await fs.open(f,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
            try {
                const s=await h.stat();
                check(s.isFile() && s.nlink===1 && s.size>0 && s.size<=2*1024**3,'LINUX_RELEASE_INPUT_TYPE');
                let n=0;
                for await(const chunk of h.createReadStream({autoClose:false})) {
                    n+=chunk.length; check(n<=s.size,'LINUX_RELEASE_INPUT_TYPE'); d.update(chunk);
                }
                const after=await h.stat();
                check(n===s.size && [s.dev,s.ino,s.size,s.mtimeMs,s.ctimeMs].every(
                    (v,i)=>v===[after.dev,after.ino,after.size,after.mtimeMs,after.ctimeMs][i]),'LINUX_RELEASE_INPUT_CHANGED');
                observed.assets[name]=d.digest('hex');
            } finally {await h.close();}
        }
        check(sidecar===observed.assets[name]+'  '+name+'\n','LINUX_RELEASE_SIDECAR');
    }
    return checkLinuxReleaseSource({context,planBytes,planSHA256,observed,metadata});
}
