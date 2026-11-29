import assert from 'node:assert/strict';
import test from 'node:test';
import {selectedWebLaunch} from '../scripts/lib/selected-web-launch.mjs';
const selection={gitPath:'/usr/bin/git', nodePath:'/tools/node', sourceRoot:'/case/source',
    outDir:'/case/source/validation/out/site',
    profile:{git:{PATH:'/usr/bin'},build:{PATH:'/usr/bin',NODE_ENV:'production',WEB_BASE_PATH:'./'}}};
const good=['/case/source/node_modules/vite/bin/vite.js','build','--config',
    '/case/source/vite.config.mts','--mode','web','--outDir',selection.outDir];
const options=(env)=>({cwd:selection.sourceRoot,env,shell:false,stdio:['ignore','pipe','pipe']});
test('only one exact renderer entry passes the local launcher', () => {
    let count=0;
    const launch=selectedWebLaunch(selection,()=>++count);
    assert.equal(launch(selection.nodePath,good,options(selection.profile.build)),1);
    assert.throws(()=>launch(selection.nodePath,good,options(selection.profile.build)),/Only one/);
    assert.equal(count,1);
});
test('held compiler, altered outdir, and ambient options never spawn', () => {
    const launch=selectedWebLaunch(selection,()=>assert.fail('spawned'));
    assert.throws(()=>launch('/tools/esbuild',good,options(selection.profile.build)));
    assert.throws(()=>launch(selection.nodePath,[...good.slice(0,-1),'/tmp'],options(selection.profile.build)));
    assert.throws(()=>launch(selection.nodePath,good,options({...selection.profile.build,NODE_OPTIONS:'-r x'})));
    assert.throws(()=>launch(selection.nodePath,good,{...options(selection.profile.build),shell:true}));
});
test('read-only source command and matching input lanes only', () => {
    let count=0;
    const launch=selectedWebLaunch(selection,()=>++count);
    const base=['--no-replace-objects','--no-pager','-c','core.fsmonitor=false','-c','core.untrackedCache=false'];
    assert.equal(launch(selection.gitPath,[...base,'rev-parse','--verify','HEAD'],options(selection.profile.git)),1);
    assert.throws(()=>launch(selection.gitPath,[...base,'push'],options(selection.profile.git)));
    assert.throws(()=>launch(selection.gitPath,[...base,'cat-file','--batch'],options(selection.profile.git)));
    assert.equal(count,1);
});
