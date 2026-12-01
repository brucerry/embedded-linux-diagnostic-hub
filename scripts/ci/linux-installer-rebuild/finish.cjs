'use strict';
const path=require('node:path');
const [source, payload, output]=process.argv.slice(2);
(async()=>{
  const asar=require(path.join(source,'node_modules/@electron/asar'));
  await asar.createPackageWithOptions(payload,path.join(output,'resources/app.asar'),{dot:true});
  const afterPack=require(path.join(source,'scripts/linux-after-pack.cjs'));
  await afterPack({electronPlatformName:'linux',appOutDir:output,arch:1,packager:{appInfo:{version:'0.6.0'}}});
})().catch(e=>{console.error(e.message);process.exitCode=1});
