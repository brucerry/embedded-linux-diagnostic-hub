'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const REVIEW = Object.freeze({
  'lib/index.js': '27e942aba52a13d7b72a846a4b3fd98d69b65431725b651e7523b74499a2ed26',
  'lib/client.js': '0292221af6d4320b0fd52f7edcff80b2a5afb588a1133c3aa26f558d5ae4ea85',
  'lib/Channel.js': '1495ddb9c17a426c92187b0141d1afe35862f57080a94b063a9a9521497d359b',
});
const PINNED_ASAR = '6139ae175b1209f57ca571b09e64940599537a2c252ccfe4f5db108c28571b4f';
function checkArchive(anchor, archive) {
  assert.equal(fs.realpathSync(archive), archive);
  const { extractFile, statFile } = require(path.join(anchor, 'node_modules/@electron/asar'));
  const { verifyPackagedSsh } = require(path.join(anchor, 'scripts/verify-shipping-ssh2.cjs'));
  verifyPackagedSsh(archive);
  const hashes = {};
  for (const [entry,pin] of Object.entries(REVIEW)) {
    const member = 'node_modules/ssh2/'+entry;
    const st = statFile(archive,member);
    assert.ok(!st.link&&!st.unpacked&&!st.files);
    hashes[entry] = createHash('sha256').update(extractFile(archive,member)).digest('hex');
    assert.ok(hashes[entry]===pin,'review variant mismatch: '+entry);
  }
  const digest=createHash('sha256').update(fs.readFileSync(archive)).digest('hex');
  assert.equal(digest,PINNED_ASAR,'wrong exact review archive');
  return {sha256:digest,hashes,stockVerifier:true};
}
function snapshotLoadedSsh({app}, request) {
  // Executed by the existing driver after SSH work. Never require SSH to populate the cache.
  const { expectedArchive, entries } = request;
  const f=process.getBuiltinModule('node:fs'), p=process.getBuiltinModule('node:path');
  const c=process.getBuiltinModule('node:crypto'), m=process.getBuiltinModule('node:module');
  if (!f || !p || !c || !m?._cache || app.getAppPath()!==expectedArchive) throw Error('SSH runtime provenance unavailable');
  const prefix=p.join(expectedArchive,'node_modules','ssh2')+p.sep;
  const rows=Object.entries(m._cache);
  const alternate=rows.filter(([file])=>file.includes('/node_modules/ssh2/')&&!file.startsWith(prefix)).length;
  const witnessed={};
  for(const entry of entries) {
    const file=prefix+entry, r=m._cache[file];
    if(!r||r.filename!==file||!r.loaded) throw Error('SSH module was not witnessed: '+entry);
    const st=f.statSync(file);
    if(!st.isFile()||st.size>2*1024*1024) throw Error('Invalid loaded SSH file');
    witnessed[entry]=c.createHash('sha256').update(f.readFileSync(file)).digest('hex');
  }
  return {pid:process.pid,alternate,witnessed};
}
function checkRuntime(observed, expectedPid) {
  assert.equal(observed.pid,expectedPid);
  assert.equal(observed.alternate,0,'alternate SSH package path resolved');
  assert.deepEqual(observed.witnessed,REVIEW);
}
if(require.main===module) {
  assert.equal(process.argv.length,4);
  console.log(JSON.stringify(checkArchive(...process.argv.slice(2))));
}
module.exports={REVIEW,checkArchive,snapshotLoadedSsh,checkRuntime};
