import assert from 'node:assert/strict';
import path from 'node:path';

export async function installPostwriteGate(physical, directory) {
  const fs=physical.promises;
  const st=await fs.lstat(directory);
  assert(st.isDirectory() && !st.isSymbolicLink() && st.uid===process.getuid());
  assert.equal(st.mode&0o777,0o700);
  assert.equal(await fs.realpath(directory),directory);
  const open=fs.open;
  const flagsNeeded=physical.constants.O_CREAT|physical.constants.O_EXCL|physical.constants.O_RDWR;
  let opened=0, observed=0, released=false, timer, decide;
  const decision=new Promise(resolve=>{decide=resolve;});
  function release(mode) {
    assert(['continue','fail'].includes(mode));
    if(!released){released=true;clearTimeout(timer);decide(mode);}
  }
  const wrap=async function(file,flags,...rest) {
    const applies=typeof file==='string' && path.dirname(file)===directory &&
      /^\.diagnostic-hub-export-[0-9a-f-]{36}\.tmp$/.test(path.basename(file));
    if(!applies) return Reflect.apply(open,this,[file,flags,...rest]);
    assert.equal(typeof flags,'number');
    assert.equal(flags&flagsNeeded,flagsNeeded);
    assert.equal(++opened,1);
    const handle=await Reflect.apply(open,this,[file,flags,...rest]);
    const write=handle.write;
    let first=true;
    handle.write=async function(...args){
      const value=await Reflect.apply(write,this,args);
      if(!first) return value;
      first=false;
      assert(value.bytesWritten>0);
      observed=value.bytesWritten;
      if(!released)timer=setTimeout(()=>release('fail'),5000);
      if(await decision==='fail')throw Object.assign(Error('Synthetic postwrite I/O failure'),{code:'EIO'});
      return value;
    };
    return handle;
  };
  fs.open=wrap;
  return Object.freeze({
    status:()=>({opened,observed}),
    release,
    restore(){release('continue');assert.equal(fs.open,wrap);fs.open=open;},
  });
}
