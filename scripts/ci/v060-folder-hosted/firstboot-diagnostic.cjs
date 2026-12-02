'use strict';
const assert=require('node:assert/strict'), crypto=require('node:crypto');
const expected='9d077ee6ac5013ecda24a3aa9127f55b7aa21f7409170f5309a45211f6c4f9d1';
function status(custody, result, stderr, childEvents) {
  const label=x=>typeof x==='string'&&/^[A-Z][A-Z0-9_]{2,63}$/.test(x)?x:'unobserved';
  const pending=x=>typeof x==='string'&&/^[a-z][a-z-]{2,47}$/.test(x)?x:'unobserved';
  const launch=custody?.launch;
  const event=x=>x===undefined?null:{
    status:Number.isInteger(x.status)&&x.status>=0&&x.status<=255?x.status:null,
    signal:typeof x.signal==='string'&&/^SIG[A-Z0-9]{2,13}$/.test(x.signal)?x.signal:null,
  };
  return {
    retained:custody?.phase==='retained-unknown', code:label(launch?.code),
    verdict:label(result?.result?.verdict), pending:pending(launch?.pending),
    native:label(custody?.native?.backend?.code), spawned:launch?.spawned===true,
    identityObserved:launch?.identityObserved===true, exited:launch?.exited===true,
    closed:launch?.closed===true, confirmed:launch?.initialConfirmed===true,
    wireCode:label(launch?.readback?.code),
    wireFrames:Number.isSafeInteger(launch?.readback?.frames)&&launch.readback.frames>=0&&launch.readback.frames<=10?launch.readback.frames:null,
    wireEOF:launch?.readback?.readEnd===true,
    wireFailed:launch?.readback?.failed===true,
    directAppExit:event(childEvents?.exit), directAppClose:event(childEvents?.close),
    childStderrBytes:launch?.pipes?.stderr?.bytes??null,
    startupMarkers:Object.fromEntries(Object.entries({
      sharedMemory:/platform_shared_memory_region_posix|Unable to access.*shared memory|unexpected.-.tmpfs/i,
      sandbox:/No usable sandbox|SUID sandbox helper|Failed to move to new namespace|zygote_host_impl/i,
      permission:/Operation not permitted|Permission denied/i,
      display:/Missing X server|Missing DISPLAY|cannot open display/i,
      gpu:/GPU process|Failed to initialize Vulkan/i,
      crash:/FATAL|Check failed|SIGTRAP/i,
      loader:/error while loading shared libraries/i,
      dbus:/Failed to connect to the bus/i
    }).map(([key,regex])=>[key,regex.test(stderr??'')])),
    primarySet:custody?.primarySet===true
  };
}
function project(bytes) {
  assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),expected);
  const source=bytes.toString('utf8');
  const anchor='    }, 6e4);\n    try {\n      process.stdout.write(\n        "Linux setup stopped with retained unresolved ownership.';
  assert.equal(source.split(anchor).length,2);
  const probe='    try { process.stdout.write("HUB_FIRSTBOOT "+JSON.stringify(('+status.toString()+')(custody,result,globalThis.__hubPrivateStderr,globalThis.__hubPrivateChildEvents))+"\\n"); } catch {}\n';
  const pipe='            pipes[name2].bytes = Math.min(65537, pipes[name2].bytes + chunk.byteLength);';
  assert.equal(source.split(pipe).length,2);
  const stash='            if (name2 === "stderr") globalThis.__hubPrivateStderr = ((globalThis.__hubPrivateStderr || "") + chunk.subarray(0,8192).toString()).slice(-8192);';
  let projected=source.replace(pipe,()=>stash+'\n'+pipe).replace(anchor,()=>anchor.replace('    try {\n',probe+'    try {\n'));
  for (const name of ['exit','close']) {
    const hook='        child.on("'+name+'", (status, signal) => {';
    assert.equal(projected.split(hook).length,2);
    projected=projected.replace(hook,()=>hook+'\n          try { const events = globalThis.__hubPrivateChildEvents ??= Object.create(null); events.'+name+' ??= {status,signal}; } catch {}');
  }
  return projected;
}
module.exports={status, project};
