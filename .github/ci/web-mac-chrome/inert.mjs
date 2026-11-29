import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {realpathSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import path from 'node:path';

const work=realpathSync(process.argv[2]);
const image=realpathSync(path.join(work,'chrome-in/chrome-headless-shell-mac-arm64/chrome-headless-shell'));
assert.equal(process.arch,'arm64');
assert.equal(process.platform,'darwin');
const {chromium}=await import(pathToFileURL(path.join(work,'sdk/index.mjs')));
const witness=(mode,floor)=>spawnSync(path.join(work,'witness'),[String(mode),image,String(floor)],
    {encoding:'utf8',timeout:3000,maxBuffer:8192});
assert.equal(witness('absent',1).status,0);
const floor=Math.floor(Date.now()/1000);
let owner, exit;
const result={startup:false,selected_renderer_sandbox:false,normal_exit:false,exact_image_retired:false};
try {
    owner=await chromium.launchServer({chromiumSandbox:true,headless:true,executablePath:image,
        timeout:12000,host:'127.0.0.1',
        env:{PATH:'/usr/bin:/bin',TZ:'UTC',HOME:path.join(work,'home'),TMPDIR:path.join(work,'tmp')+'/'}});
    const child=owner.process();
    exit=new Promise(resolve=>child.once('exit',(code,signal)=>resolve({code,signal})));
    assert.ok(!child.spawnargs.some(p=>/^--(?:no-sandbox|disable.*sandbox)(?:=|$)/.test(p)));
    const browser=await chromium.connect(owner.wsEndpoint(),{timeout:5000});
    assert.equal(browser.version(),'153.0.8010.12');
    const context=await browser.newContext({offline:true,serviceWorkers:'block',acceptDownloads:false});
    await context.route('**/*',r=>r.abort());
    await context.routeWebSocket('**/*',r=>r.close({code:1008,reason:'Inert, offline scope test'}));
    const page=await context.newPage();
    await page.setContent('<meta http-equiv="Content-Security-Policy" content="default-src \'none\'"><h1>Local inert Chrome test</h1>',{timeout:5000});
    await page.getByRole('heading',{name:'Local inert Chrome test'}).waitFor({timeout:4000});
    result.startup=true;
    const cdp=await browser.newBrowserCDPSession();
    const processes=await cdp.send('SystemInfo.getProcessInfo');
    assert.ok(processes.processInfo.length<=128);
    const renderers=processes.processInfo.filter(p=>p.type==='renderer'&&Number.isSafeInteger(p.id)&&p.id>1);
    assert.ok(renderers.length>0 && renderers.length<=8);
    result.selected_renderer_sandbox=renderers.some(p=>witness(p.id,floor).status===0);
    await cdp.detach();
    await context.close();
    await browser.close();
} finally {
    if(owner) {
        try { await owner.close(); } catch {}
        if(exit) {
            const e=await Promise.race([exit,new Promise(ok=>setTimeout(()=>ok(null),4000))]);
            result.normal_exit=e?.code===0 && e.signal===null;
        }
    }
    for(let i=0;i<12;++i) {
        if(witness('absent',1).status===0){result.exact_image_retired=true;break;}
        await new Promise(ok=>setTimeout(ok,125));
    }
    writeFileSync(path.join(work,'result.json'),JSON.stringify(result)+'\n',{flag:'wx',mode:0o600});
}
