
// A private, fixed, once-only selected-result test. No listeners or external script input.
if (process.env.HUB_PRIVATE_ONE_SAVE_ID && process.env.HUB_PRIVATE_SAVE_FAULT==='1' && process.env.HUB_QUIT_BRIDGE_ROOT) setImmediate(async () => {
 const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),p=require('node:path');
 const id=process.env.HUB_PRIVATE_ONE_SAVE_ID, bridge=process.env.HUB_QUIT_BRIDGE_ROOT;
 const downloads=process.env.HUB_PRODUCT_NATIVE_DOWNLOADS, archive=p.join(process.resourcesPath,'app.asar');
 const parent=p.dirname(bridge);
 const safe=d=>{const s=fs.lstatSync(d);return p.isAbsolute(d)&&fs.realpathSync(d)===d&&s.isDirectory()&&s.uid===process.getuid()&&(s.mode&511)===448};
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)||
    !app.isPackaged||app.getAppPath()!==archive||downloads!==p.join(parent,'native-downloads')||
    app.getPath('userData')!==p.join(parent,'profile')||![parent,bridge,downloads].every(safe))return;
 const out=p.join(downloads,'baseline.txt'), receipt=p.join(bridge,'save.json');
 const pause=()=>new Promise(resolve=>setTimeout(resolve,35));
 const until=Date.now()+(process.env.HUB_PRODUCT_NATIVE_SAVE_MODE==='owned-cycles'?50000:24000);
 const poll=async f=>{while(Date.now()<until){const v=await f();if(v)return v;await pause()}throw Error('timeout')};
 let phase='window';
 try {
  const w=await poll(()=>BrowserWindow.getAllWindows().find(x=>!x.isDestroyed()&&x.isVisible()&&x.webContents.getURL()==='app://bundle/index.html'));
  const evaluate=(fn,arg)=>{if(w.isDestroyed()||w.webContents.getURL()!=='app://bundle/index.html')throw Error('window lost');return w.webContents.executeJavaScript('('+fn.toString()+')('+JSON.stringify(arg??null)+')')};
  phase='automation';
  await poll(()=>evaluate(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='Automation'&&x.getClientRects().length);if(!b||b.disabled)return false;b.click();return true}));
  phase='transport';
  await poll(()=>evaluate(()=>{const e=document.querySelector('[aria-label="Automation"] select[aria-label="Automation transport"]');if(!e||e.disabled||!e.getClientRects().length)return false;e.value='serial';e.dispatchEvent(new Event('change',{bubbles:true}));return true}));
  phase='capture';
  await poll(()=>evaluate(id=>{const b=document.querySelector('[aria-label="Stored Serial captures"] .automation-results[aria-busy="false"] tr[data-capture-id="'+id+'"] input[type="checkbox"]');if(!b||b.disabled||!b.getClientRects().length)return false;if(!b.checked)b.click();return true},id));
  phase='selection';
  await poll(()=>evaluate(id=>{const s=document.querySelector('[aria-label="Stored Serial captures"]'),row=s?.querySelector('.automation-results[aria-busy="false"] tr[data-capture-id="'+id+'"]'),checks=s?.querySelectorAll('tr[data-capture-id] input:checked'),scope=s?.querySelector('select[aria-label="Export scope"]'),format=s?.querySelector('select[aria-label="Export format"]');if(checks?.length!==1||!row?.contains(checks[0])||scope?.querySelector('option[value="selected"]')?.textContent.trim()!=='Selected (1, including other pages)'||!format)return false;scope.value='selected';scope.dispatchEvent(new Event('change',{bubbles:true}));format.value='text';format.dispatchEvent(new Event('change',{bubbles:true}));return true},id));
  phase='prepare';
  if(fs.existsSync(out))throw Error('destination exists');
  const q=globalThis.__memoryNativeQualification;
  if(!q?.snapshot()?.capture)throw Error('capture unavailable');
  q.prepareReport(out);
  phase='click';
  const click=()=>poll(()=>evaluate(id=>{const s=document.querySelector('[aria-label="Stored Serial captures"]'),row=s?.querySelector('.automation-results[aria-busy="false"] tr[data-capture-id="'+id+'"]'),c=s?.querySelectorAll('tr[data-capture-id] input:checked');const b=[...(s?.querySelectorAll('button')??[])].find(x=>x.textContent.trim()==='Download QA results');if(c?.length!==1||!row?.contains(c[0])||s.querySelector('select[aria-label="Export scope"]')?.value!=='selected'||s.querySelector('select[aria-label="Export format"]')?.value!=='text'||!b||b.disabled||!b.getClientRects().length)return false;b.click();return true},id));
  await click();
  phase='join';
  await poll(()=>evaluate(()=>[...document.querySelectorAll('[aria-label="Stored Serial captures"] [role="status"]')].some(n=>n.getClientRects().length&&n.textContent.trim()==='Export saved.')));
  await poll(()=>q.snapshot()?.capture?.owners?.export===0);
  const result=q.finishReport();if(result.file!==out||result.invoked!==true||result.format!=='text')throw Error('destination not attested');
  const digest=b=>require('node:crypto').createHash('sha256').update(b).digest('hex');
  const challenge=(process.env.HUB_QUIT_BRIDGE_CHALLENGE??'').slice(0,32);
  if(!/^[0-9a-f]{32}$/.test(challenge))throw Error('challenge missing');
  const fault=p.join(downloads,'save-fault');
  const cycleMode=process.env.HUB_PRODUCT_NATIVE_SAVE_MODE==='owned-cycles';
  const rounds=cycleMode?[process.env.HUB_SAVE_ROUND_ONE,process.env.HUB_SAVE_ROUND_TWO]:[challenge];
  if(rounds.some(x=>!(/^[0-9a-f]{32}$/.test(x??'')))||new Set(rounds).size!==rounds.length)throw Error('invalid unique cycle scope');
  const baseline=fs.readFileSync(out); if(baseline.length<262144||baseline.length>1048576)throw Error('unexpected baseline size');
  const status=text=>poll(()=>evaluate(t=>[...document.querySelectorAll('[aria-label="Stored Serial captures"] [role="status"]')].some(n=>n.getClientRects().length&&n.textContent.trim()===t),text));
  const evidence=[];
  for(const round of rounds){
   const root=cycleMode?p.join(fault,round):fault,full=p.join(root,'full'),retry=p.join(root,'retry');
   phase='fault-capacity';
   if(![fault,root,full,retry].every(safe)||fs.readdirSync(full).length||fs.readdirSync(retry).length)throw Error('volume not private and empty');
   const st=fs.statfsSync(full,{bigint:true}), device=fs.statSync(full,{bigint:true}).dev;
   const initialFree=st.bavail*st.bsize;
   if(st.type!==0x01021994n||initialFree>=BigInt(baseline.length))throw Error('limited volume did not contrast');
   const target=d=>p.join(d,'export-'+round+'.txt');
   const scope=cycleMode?round:undefined;
   phase='fault-arm';await q.prepareFailedSave(round,'fail',scope,baseline.length);
   phase='fault-click';await click();
   phase='fault-notice';await status('Export did not complete; stored captures are retained.');
   phase='fault-join';await poll(()=>q.snapshot()?.capture?.owners?.export===0);
   const failed=q.finishFailedSave();
   if(!failed.invoked||failed.file!==target(full)||failed.raw?.errno!=='ENOSPC'||failed.raw.pid!==process.pid||failed.raw.challenge!==round||fs.readdirSync(full).length)throw Error('fault evidence failed');
   let freeBlocksRestored=null;
   try{
    const end=fs.statfsSync(full,{bigint:true});
    if(end.type===st.type&&fs.statSync(full,{bigint:true}).dev===device)
        freeBlocksRestored=end.bavail*end.bsize===initialFree;
   }catch{}
   phase='retry-arm';await q.prepareFailedSave(round,'retry',scope,baseline.length);
   phase='retry-click';await click();
   phase='retry-notice';await status('Export saved.');
   phase='retry-join';await poll(()=>q.snapshot()?.capture?.owners?.export===0);
   const recovered=q.finishFailedSave();
   if(!recovered.invoked||recovered.file!==target(retry)||recovered.raw!==null||JSON.stringify(fs.readdirSync(retry))!==JSON.stringify([p.basename(target(retry))])||!baseline.equals(fs.readFileSync(target(retry))))throw Error('retry evidence failed');
   evidence.push({token:round,errno:failed.raw.errno,startTicks:failed.raw.startTicks,freeBlocksRestored});
  }
  phase='complete-receipt';
  if(evidence.length!==rounds.length)throw Error('incomplete cycle evidence');
  const rendererPid=w.webContents.getOSProcessId();
  let rendererStartTicks=null;
  if(Number.isSafeInteger(rendererPid)&&rendererPid>1){
   try{rendererStartTicks=fs.readFileSync('/proc/'+rendererPid+'/stat','utf8').split(') ').at(-1).trim().split(/\s+/)[19];}catch{}
  }
  fs.writeFileSync(receipt,JSON.stringify({id,pid:process.pid,archive,phase:'recovered',captureObserved:true,rendererPid,rendererStartTicks,errno:evidence[0].errno,startTicks:evidence[0].startTicks,cycles:evidence,reportSHA:digest(baseline),reportBytes:baseline.length}),{mode:0o600,flag:'wx'});
 }catch{
  fs.writeFileSync(receipt,JSON.stringify({id,pid:process.pid,archive,phase}),{mode:0o600,flag:'wx'});
 }
});
