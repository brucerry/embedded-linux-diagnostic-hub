'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const stages = Object.freeze([
  'module-body','selection-entry','selection-returned','profile-lock-owned',
  'ready-handler-registered','ready-callback','window-construction-entry',
  'window-constructed','load-url-entry','load-url-resolved',
]);
const cap = 4096;
const bad = status => ({status, reached: null, qualifying: false});
const validIdentity = x => x && Number.isSafeInteger(x.pid) && x.pid > 1 &&
  typeof x.birth === 'string' && /^[0-9]{1,28}$/.test(x.birth) &&
  typeof x.executable === 'string' && path.isAbsolute(x.executable) &&
  x.executable.length <= 1024 && !x.executable.includes('\0') &&
  /^[a-f0-9]{64}$/.test(x.sha256 ?? '');
const same = (a,b) => validIdentity(a) && validIdentity(b) &&
  a.pid === b.pid && a.birth === b.birth && a.executable === b.executable && a.sha256 === b.sha256;
const tuple = s => [s.dev,s.ino,s.uid,s.mode,s.nlink,s.size,s.mtimeNs,s.ctimeNs];
const equalTuple = (a,b) => tuple(a).every((x,i) => x === tuple(b)[i]);

// Expected identity comes from the orchestrator, not from this receipt or argv.
// observe must independently verify the same live process, executable path and pinned bytes.
function readOwnedStartup(dir, nonce, identity, observe, fsPort=fs) {
  const uid = BigInt(process.getuid());
  if (!/^[a-f0-9]{32}$/.test(nonce) || !path.isAbsolute(dir) ||
      path.basename(dir) !== 'hub-mac-startup-'+nonce || !validIdentity(identity))
    return bad('input_refused');
  const expected = Object.freeze({...identity});
  let fd;
  try {
    if (fsPort.realpathSync(dir) !== dir) return bad('directory_refused');
    const owner = fsPort.lstatSync(dir,{bigint:true});
    if (!owner.isDirectory() || owner.uid !== uid || (owner.mode & 0o777n) !== 0o700n)
      return bad('directory_refused');
    if (!same(observe(),expected)) return bad('identity_unconfirmed');
    const file=path.join(dir,'startup.ndjson');
    const initial=fsPort.lstatSync(file,{bigint:true,throwIfNoEntry:false});
    if (!initial) return bad('not_observed');
    if (!initial.isFile() || initial.uid !== uid || initial.nlink !== 1n ||
        (initial.mode & 0o777n) !== 0o600n || initial.size > BigInt(cap))
      return bad('file_refused');
    fd=fsPort.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
    if (!equalTuple(initial,fsPort.fstatSync(fd,{bigint:true}))) return bad('changed');
    const bytes=Buffer.alloc(cap+1);
    let off=0;
    while (off<bytes.length) {
      const n=fsPort.readSync(fd,bytes,off,bytes.length-off,off);
      if(!n)break;
      off+=n;
    }
    if (!same(observe(),expected)) return bad('identity_unconfirmed');
    const current=fsPort.lstatSync(file,{bigint:true,throwIfNoEntry:false});
    const parent=fsPort.lstatSync(dir,{bigint:true});
    if (parent.dev!==owner.dev || parent.ino!==owner.ino || parent.mode!==owner.mode ||
        parent.uid!==owner.uid || !current || !equalTuple(initial,current) ||
        !equalTuple(initial,fsPort.fstatSync(fd,{bigint:true})) || BigInt(off)!==initial.size)
      return bad('changed');
    if(!off)return bad('not_observed');
    const raw=bytes.subarray(0,off);
    let decoded;
    try { decoded=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(raw); }
    catch { return bad('malformed'); }
    if(!decoded.endsWith('\n'))return bad('incomplete');
    const lines=decoded.slice(0,-1).split('\n');
    if(lines.length>stages.length || !lines.every((line,seq)=>line===JSON.stringify({
      schema:1,run:nonce,pid:expected.pid,seq,stage:stages[seq],
    }))) return bad('malformed');
    return {
      status:'observed_prefix', count:lines.length, reached:stages[lines.length-1],
      digest:createHash('sha256').update(raw).digest('hex'),
      qualifying:false,
    };
  } catch { return bad('unavailable'); }
  finally { if(fd!==undefined)try{fsPort.closeSync(fd);}catch{} }
}
module.exports={readOwnedStartup,stages};
