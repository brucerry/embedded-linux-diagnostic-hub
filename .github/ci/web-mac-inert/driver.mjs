import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {writeFileSync,realpathSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
const work=realpathSync(process.argv[2]);
const {webkit}=await import(pathToFileURL(path.join(work,'sdk/index.mjs')));
assert.equal(process.arch,'arm64');
assert.equal(process.platform,'darwin');
const root=path.join(work,'browser');
const webContent=realpathSync(path.join(root,'com.apple.WebKit.WebContent.xpc/Contents/MacOS/com.apple.WebKit.WebContent.Development'));
const framework=realpathSync(path.join(root,'WebKit.framework/Versions/A/WebKit'));
const image=realpathSync(path.join(root,'Playwright.app/Contents/MacOS/Playwright'));
const result={page_ready:false,seatbelt:false,framework_mapping:false,normal_exit:false,exact_images_retired:false};
const observe=(mode,file,floor)=>spawnSync(path.join(work,'witness'),[mode,file,String(floor)],
  {encoding:'utf8',timeout:3000,maxBuffer:8192});
assert.equal(observe('absent',webContent,1).status,0);
assert.equal(observe('absent',image,1).status,0);
const floor=Math.floor(Date.now()/1000);
let owner,child,exit;
try {
  owner=await webkit.launchServer({headless:true,executablePath:path.join(root,'pw_run.sh'),host:'127.0.0.1',timeout:12000,
    env:{...process.env,HOME:path.join(work,'home'),TMPDIR:path.join(work,'temp')}});
  child=owner.process();
  exit=new Promise(resolve=>child.once('exit',(code,signal)=>resolve({code,signal})));
  const browser=await webkit.connect(owner.wsEndpoint(),{timeout:5000});
  const context=await browser.newContext({offline:true,serviceWorkers:'block',acceptDownloads:false});
  await context.route('**/*',route=>route.abort());
  await context.routeWebSocket('**/*',route=>route.close({code:1008,reason:'No network in fixture'}));
  const page=await context.newPage();
  await page.setContent('<meta http-equiv="Content-Security-Policy" content="default-src \'none\'"><h1>Local inert WebKit test</h1>',{timeout:5000});
  await page.getByRole('heading',{name:'Local inert WebKit test'}).waitFor({timeout:4000});
  result.page_ready=true;
  const observation=observe('unique',webContent,floor);
  const match=/^owned_exact_process_seatbelt_observed pid=([1-9][0-9]*) birth=[0-9]+\s*$/.exec(observation.stdout||'');
  if(observation.status===0 && match) {
    result.seatbelt=true;
    const vm=spawnSync('/usr/sbin/lsof',['-a','-p',match[1],'-d','txt','-Fn'],{encoding:'utf8',timeout:3500,maxBuffer:1048576});
    result.framework_mapping=vm.status===0 && vm.stdout.split('\n').includes('n'+framework);
    const again=observe('unique',webContent,floor);
    result.seatbelt=again.status===0 && again.stdout===observation.stdout;
  }
  await context.close();
  await browser.close();
} catch(err) {
  result.harness_error=err?.code?String(err.code):'run_failed';
} finally {
  if(owner) {
    try { await owner.close(); } catch {}
    if(exit) {
      const e=await Promise.race([exit,new Promise(ok=>setTimeout(()=>ok(null),4000))]);
      result.normal_exit=e?.code===0&&e.signal===null;
    }
  }
  for(let i=0; i<12; ++i) {
    if(observe('absent',webContent,1).status===0 && observe('absent',image,1).status===0) {
      result.exact_images_retired=true; break;
    }
    await new Promise(ok=>setTimeout(ok,125));
  }
  writeFileSync(path.join(work,'result.json'),JSON.stringify(result)+'\n',{flag:'wx',mode:0o600});
}
