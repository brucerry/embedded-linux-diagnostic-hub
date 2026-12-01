'use strict';
const {spawn}=require('node:child_process'),{once}=require('node:events'),{createWriteStream}=require('node:fs');
const {createGzip}=require('node:zlib'),{pipeline}=require('node:stream/promises'),assert=require('node:assert/strict'),path=require('node:path');
(async()=>{
  const dir=process.argv[2];
  const out=spawn('/usr/bin/tar',['--format=ustar','--sort=name','--mtime=@0','--owner=0','--group=0','--numeric-owner','-cf','-','-C',dir,'Diagnostic-Hub-linux-x64'],{stdio:['ignore','pipe','inherit'],env:{LANG:'C',PATH:'/usr/bin',TZ:'UTC'}});
  const done=once(out,'close');
  await pipeline(out.stdout,createGzip({level:9}),createWriteStream(path.join(dir,'Diagnostic-Hub-linux-x64.tar.gz'),{flags:'wx',mode:0o600}));
  assert.deepEqual(await done,[0,null]);
})().catch(e=>{console.error(e.message);process.exitCode=1});
