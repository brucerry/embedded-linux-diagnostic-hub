'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const req=require('node:module').createRequire(path.join(process.cwd(),'package.json'));
const {build,Platform,Arch}=req('electron-builder');
const [electronDist,...extra]=process.argv.slice(2);
assert.ok(extra.length===0 && electronDist && path.isAbsolute(electronDist));
assert.equal(fs.realpathSync(electronDist),electronDist);
assert.ok(fs.statSync(electronDist).isDirectory());
// publish=never blocks uploads, while publish:null also stops the packager from
// generating app-update.yml merely because the checkout has a GitHub origin.
build({targets:Platform.LINUX.createTarget('tar.gz',Arch.x64),
       publish:'never',config:{electronDist,publish:null}})
    .catch(error=>{console.error(error);process.exitCode=1;});
