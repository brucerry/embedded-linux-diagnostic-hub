const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
(async () => {
  const [root, base] = process.argv.slice(2), src = path.join(root,'src');
  const asar = require(path.join(src,'node_modules/@electron/asar'));
  const extracted = path.join(root,'asar-tree'), fresh = path.join(root,'future.asar');
  const resources = path.join(root,'future.AppDir','resources');
  asar.extractAll(base,extracted);
  const pkg = path.join(extracted,'package.json');
  let raw = fs.readFileSync(pkg,'utf8');
  assert.equal(raw.split('"version": "0.6.0"').length,2);
  fs.writeFileSync(pkg,raw.replace('"version": "0.6.0"','"version": "0.6.1"'));
  fs.renameSync(path.join(extracted,'dist'),path.join(root,'prior-renderer'));
  fs.cpSync(path.join(src,'dist'),path.join(extracted,'dist'),{recursive:true});
  for (const name of ['linux-setup-bootstrap','linux-setup-install','linux-setup-review','main','preload']) {
    fs.copyFileSync(path.join(src,'dist-electron',name+'.cjs'),path.join(extracted,'dist-electron',name+'.cjs'));
  }
  await asar.createPackageWithOptions(extracted,fresh,{dot:true});
  assert.equal(JSON.parse(asar.extractFile(fresh,'package.json').toString()).version,'0.6.1');
  assert.deepEqual(asar.extractFile(fresh,'dist-electron/main.cjs'),fs.readFileSync(path.join(src,'dist-electron/main.cjs')));
  fs.copyFileSync(fresh,path.join(resources,'app.asar'));
  fs.chmodSync(path.join(resources,'app.asar'),0o644);
  const {createLinuxReviewCapability} = await import(pathToFileURL(path.join(src,'scripts/lib/linux-review-package.mjs')));
  const review = createLinuxReviewCapability('0.6.1',fs.readFileSync(path.join(resources,'linux-setup-review.cjs')));
  fs.writeFileSync(path.join(resources,'linux-setup-review.json'),JSON.stringify(review)+'\n');
})().catch(e=>{console.error(e.message);process.exitCode=1});
