'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { strict: assert } = require('node:assert');
function readMountIdentity(mountinfo, target) {
  assert.ok(typeof mountinfo === 'string' && mountinfo.length <= 4194304);
  assert.match(target,/^\/[A-Za-z0-9._/-]{1,400}$/);
  const hits=[];
  for (const line of mountinfo.split('\n')) {
    const [left,right]=line.split(' - ');
    if (!left||!right) continue;
    const l=left.split(' '), r=right.split(' ');
    if (l[4]!==target) continue;
    assert.match(l[0],/^[1-9][0-9]{0,9}$/);
    assert.match(l[2],/^\d{1,5}:\d{1,8}$/);
    assert.equal(l[3],'/');
    assert.equal(r[0],'tmpfs');
    const options=new Set(l[5].split(','));
    for(const opt of ['rw','nodev','nosuid','noexec']) assert.ok(options.has(opt));
    hits.push(Object.freeze({mountId:l[0],device:l[2]}));
  }
  assert.equal(hits.length,1,'expected unique private fault mount');
  return hits[0];
}
function linuxDevice(value) {
  assert.ok(typeof value==='bigint'&&value>=0n&&value<=0xffffffffffffffffn);
  const major=((value & 0x00000000000fff00n)>>8n)|((value & 0xfffff00000000000n)>>32n);
  const minor=(value & 0xffn)|((value & 0x00000ffffff00000n)>>12n);
  return major+':'+minor;
}
function prepareDestinations({privateRoot,fault,retry,outputBytes}, previous) {
  const initial = new Map();
  for(const p of [privateRoot,fault,retry]) {
    assert.ok(path.isAbsolute(p)&&p===fs.realpathSync(p));
    const s=fs.lstatSync(p,{bigint:true});
    assert.ok(s.isDirectory()&&!s.isSymbolicLink()&&s.uid===BigInt(process.getuid())&&(s.mode&0o7777n)===0o700n);
    initial.set(p,s);
  }
  assert.ok(fault!==retry&&path.dirname(fault)===privateRoot&&path.dirname(retry)===privateRoot);
  assert.ok(Number.isSafeInteger(outputBytes)&&outputBytes>98304&&outputBytes<=128*1024**2);
  const a=initial.get(fault), b=initial.get(retry);
  assert.notEqual(a.dev,b.dev);
  const x=fs.statfsSync(fault,{bigint:true}), y=fs.statfsSync(retry,{bigint:true});
  assert.equal(x.type,0x01021994n);
  assert.equal(x.bsize*x.blocks,98304n);
  assert.ok(y.bavail*y.bsize>=BigInt(outputBytes+1048576));
  for(const p of [fault,retry]) {
    const d=fs.opendirSync(p,{bufferSize:1});
    try {assert.equal(d.readSync(),null);} finally {d.closeSync();}
  }
  const flags=fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW;
  const fd=fs.openSync('/proc/self/mountinfo',flags);
  let s;
  try {
    const buf=Buffer.alloc(4194305);
    let n=0,m;
    while(n<buf.length && (m=fs.readSync(fd,buf,n,buf.length-n,null))>0)n+=m;
    assert.ok(n<buf.length);
    s=buf.toString('utf8',0,n);
  } finally {fs.closeSync(fd)}
  const observedMount=readMountIdentity(s,fault);
  assert.equal(observedMount.device,linuxDevice(a.dev));
  const parent=initial.get(privateRoot);
  for(const [p,prior] of initial) {
    const post=fs.lstatSync(p,{bigint:true});
    for(const key of ['dev','ino','uid','gid','mode','ctimeNs']) assert.equal(post[key],prior[key]);
    assert.equal(fs.realpathSync(p),p);
  }
  const result=Object.freeze({
    faultMountId:observedMount.mountId, faultDevice:observedMount.device, faultInode:String(a.ino),
    retryDevice:linuxDevice(b.dev), retryInode:String(b.ino), parentDevice:linuxDevice(parent.dev),
    parentInode:String(parent.ino), capacityBytes:98304,
  });
  if(previous!==undefined)assert.deepEqual(result,previous,'destination identity changed before Save activation');
  return result;
}
module.exports={readMountIdentity,prepareDestinations,linuxDevice};
