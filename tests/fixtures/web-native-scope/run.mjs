import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {realpathSync} from 'node:fs';
import {selectedWebLaunch} from './selected-launch.mjs';
import {startOwnedWebBuild} from '../../../scripts/lib/owned-web-build.mjs';
assert.equal(process.argv.length,3);
const root=realpathSync(process.argv[2]), outDir=root+'/validation/test/site';
const node=realpathSync(process.execPath);
const environment={NODE_ENV:'production',WEB_BASE_PATH:'./'};
const build={PATH:'/usr/bin:/bin',LANG:'C.UTF-8',LC_ALL:'C.UTF-8',TZ:'UTC',...environment};
const launch=selectedWebLaunch({gitPath:'/usr/bin/git',nodePath:node,sourceRoot:root,outDir,
  profile:{git:{},build}},spawn);
const command=[node,root+'/node_modules/vite/bin/vite.js','build','--config',
  root+'/vite.config.mts','--mode','web','--outDir',outDir];
const owner=startOwnedWebBuild({command,cwd:root,environment,env:build},{
  launch:(argv,options)=>launch(argv[0],argv.slice(1),options),
  setTimer:setTimeout,clearTimer:clearTimeout,now:()=>performance.now()
});
const result=await owner.result;
assert.equal(result.exitCode,0);
assert.equal(result.signal,null);
assert.equal(result.custody.descendantRetirement,'not-observed');
assert.ok(result.custody.stdout.bytes>0);
console.log(JSON.stringify({source:'inert-integration',directChildClosed:result.custody.childClose,
    observerStillIndependent:true,releaseAcceptance:false}));
