const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {createReadStream}=require('node:fs');
const fs=require('node:fs/promises');
const net=require('node:http');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const { _electron: electron, chromium }=require('/fixture/playwright');
const name='Diagnostic-Hub-linux-x64.AppImage';
const base='/capsule/'+name, future='/future/'+name, profile='/work/app-profile';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const hash=async file=>{const h=createHash('sha256');for await(const b of createReadStream(file))h.update(b);return h.digest('hex')};
const until=async (fn,ms=7000)=>{for(const end=Date.now()+ms;Date.now()<end;){try{const a=await fn();if(a)return a}catch{}await sleep(100)}throw Error('expected update condition timed out')};
const log=x=>console.log(x);
const phase=name=>fs.writeFile('/work/phase.txt',name+'\n');
(async()=>{
  const baseHash=await hash(base), futureHash=await hash(future);
  assert.equal(baseHash,'18d29178b37d75e8d0121d6f5f002b9243f38a1a7d2a48070c13a0d368fa7c1e');
  assert.equal(futureHash,'58a3bb4e521f93ecae07148dbb19d90fae92eb8ad9bdb74aa463008dcad0dd6a');
  const size=(await fs.stat(future)).size, version='0.6.1';
  const updateDir=path.join(profile,'updates',version), target=path.join(updateDir,name);
  let good=false, downloads=0, checksumCalls=0;
  const server=net.createServer((req,res)=>{
    if(req.method==='GET'&&req.url==='/'+name+'.sha256'){
      checksumCalls++;res.end((good?futureHash:'0'.repeat(64))+'  '+name+'\n');
    } else if(req.method==='GET'&&req.url==='/'+name) {
      downloads++;res.setHeader('Content-Length',size);createReadStream(future).pipe(res);
    } else {res.statusCode=404;res.end();}
  });
  const listen=s=>new Promise((res,rej)=>{s.once('error',rej);s.listen(0,'127.0.0.1',res)});
  const stop=s=>new Promise(res=>s.close(res));
  await listen(server);
  const debug=net.createServer();await listen(debug);const port=debug.address().port;await stop(debug);
  let desktop,receiver,originalExit=false;
  try {
    await fs.mkdir(profile,{mode:0o700});
    await fs.writeFile(path.join(profile,'fixture-preserved.txt'),'preserved private profile\n',{mode:0o600});
    await phase('base-launching');
    desktop=await electron.launch({executablePath:base,cwd:'/app',chromiumSandbox:true,env:{...process.env,APPIMAGE_EXTRACT_AND_RUN:'1'},args:['--appimage-extract-and-run','--user-data-dir='+profile],timeout:15000});
    desktop.process().stderr.on('data',x=>process.stderr.write(x));
    desktop.process().once('exit',code=>{originalExit=code===0;log('base exit '+code)});
    assert.equal(await desktop.evaluate(({app})=>app.getVersion()),'0.6.0');
    await desktop.evaluate(({app},data)=>{
      const original=globalThis.fetch;
      const download='https://github.com/brucerry/embedded-linux-diagnostic-hub/releases/download/v'+data.version+'/';
      const releases='https://api.github.com/repos/brucerry/embedded-linux-diagnostic-hub/releases';
      globalThis.fetch=async(url,init)=>{
        const u=String(url);
        if(u===releases || u.startsWith(releases+'?'))return Response.json([{tag_name:'v'+data.version,prerelease:false,draft:false,assets:[{name:data.name,size:data.size,browser_download_url:download+data.name},{name:data.name+'.sha256',size:100,browser_download_url:download+data.name+'.sha256'}]}]);
        if(u===download+data.name||u===download+data.name+'.sha256')return original(data.endpoint+'/'+u.split('/').at(-1),init);
        throw Error('test transport blocked unexpected URL');
      };
      const real=app.relaunch.bind(app);
      app.relaunch=options=>real({...options,args:[...options.args,'--remote-debugging-address=127.0.0.1','--remote-debugging-port='+data.port]});
    },{version,name,size,port,endpoint:'http://127.0.0.1:'+server.address().port});
    const page=await desktop.firstWindow({timeout:8000});
    await phase('base-window');
    page.setDefaultTimeout(7500);
    await page.getByRole('button',{name:'Check for updates',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'Application updates'});
    await dialog.getByText('v0.6.1',{exact:true}).waitFor();
    await dialog.getByRole('radio',{name:/Update without saving/}).check();
    const start=dialog.getByRole('button',{name:'Start update',exact:true});
    await start.click();
    await dialog.getByRole('alert').filter({hasText:'Release checksum verification failed'}).waitFor({timeout:12000});
    assert.equal(downloads,1);assert.equal(checksumCalls,1);
    assert.deepEqual(await fs.readdir(updateDir),[]);assert.deepEqual(await fs.readdir(path.dirname(updateDir)),[version]);
    assert.equal(await desktop.evaluate(({app})=>app.getVersion()),'0.6.0');assert(!originalExit);
    log('bad checksum rejected and staging empty');
    await phase('invalid-rejected');
    good=true;await start.click();
    await until(async()=>{const r=await fetch('http://127.0.0.1:'+port+'/json/version',{signal:AbortSignal.timeout(500)});return r.ok},23000);
    await phase('updated-port-ready');
    receiver=await chromium.connectOverCDP('http://127.0.0.1:'+port,{timeout:5000});
    const context=receiver.contexts()[0], next=context.pages()[0]??await context.waitForEvent('page',{timeout:5000});
    await next.waitForURL('app://bundle/index.html',{timeout:8000});
    await next.getByRole('heading',{name:'Device overview'}).waitFor({timeout:5000});
    const info=await next.evaluate(()=>window.diagnosticHub.readUpdateInfo());
    assert.equal(info.currentVersion,version);assert.equal(info.currentPath,target);
    assert.equal(info.receipt?.previousVersion,'0.6.0');assert.equal(info.receipt?.executable,target);assert.equal(info.receipt?.hash,futureHash);
    assert.equal(info.handoffConfirmed,true);
    await next.locator('.update-receipt-notice').getByText('New version confirmed running',{exact:false}).first().waitFor({timeout:3500});
    assert.equal(await hash(target),futureHash);assert.equal(await hash(base),baseHash);
    assert.equal(await fs.readFile(path.join(profile,'fixture-preserved.txt'),'utf8'),'preserved private profile\n');
    assert.equal(downloads,2);assert.equal(checksumCalls,2);
    await until(()=>originalExit);
    await phase('handoff-verified');
    assert.deepEqual(await fs.readdir(updateDir),[name]);
    execFileSync('/usr/bin/python3',['-IB','/work/close_updated.py'],{env:process.env,timeout:3500});
    await until(async()=>!(await fs.readdir('/tmp')).some(x=>x.startsWith('appimage_extracted_')));
    await phase('app-closed');
    await fs.writeFile('/work/update-proof.json',JSON.stringify({invalidRejected:true,invalidStagingEmpty:true,verifiedDigest:futureHash,baseUnchanged:true,from:'0.6.0',to:version,downloads,checksumCalls,appRelaunched:true,handoffConfirmed:true,profilePreserved:true,reportMode:'clean',releaseAcceptance:false})+'\n',{flag:'wx'});
  } finally {
    if(!originalExit)await desktop?.close().catch(()=>{});
    await receiver?.close().catch(()=>{});
    server.closeAllConnections();
    await stop(server);
  }
})().catch(e=>{console.error(e.stack);process.exitCode=1});
