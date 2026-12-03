const assert=require('node:assert/strict'), fs=require('node:fs'), {createHash}=require('node:crypto');
const [modulePath,base,archive,tree,main,stock,receipt,deps,preload]=process.argv.slice(2);
const asar=require(modulePath), sha=(x)=>createHash('sha256').update(x).digest('hex');
const file='dist-electron/main.cjs';
const stockMatchesFrozen=sha(fs.readFileSync(stock))===sha(asar.extractFile(base,file));
const origins=asar.listPackage(base).sort();
assert.ok(origins.includes('/'+file));
for(const item of origins) {
 const stat=asar.statFile(base,item.slice(1));
 assert.ok(!stat.unpacked&&!stat.link,'expected packed entries with no symlinks');
}
asar.extractAll(base,tree);
fs.copyFileSync(main,tree+'/'+file);
const expected=[file,'node_modules/ssh2/lib/Channel.js','node_modules/ssh2/lib/client.js'].sort();
for(const path of expected.slice(1))
    fs.copyFileSync(deps+'/'+path,tree+'/'+path);
assert.equal(sha(fs.readFileSync(preload)),sha(asar.extractFile(base,'dist-electron/preload.cjs')));
assert.ok(stockMatchesFrozen);
(async()=>{
  const temp=archive+'.review';await asar.createPackage(tree,temp);
  assert.deepEqual(origins,asar.listPackage(temp).sort());
  const changed=[];
  for(const key of origins){
    const n=key.slice(1), a=asar.statFile(base,n), b=asar.statFile(temp,n);
    assert.equal(Boolean(a.files),Boolean(b.files));assert.equal(Boolean(a.executable),Boolean(b.executable));
    assert.ok(!b.unpacked&&!b.link);
    if(!a.files&&sha(asar.extractFile(base,n))!==sha(asar.extractFile(temp,n))) changed.push(n);
  }
  assert.deepEqual(changed.sort(),expected);
  fs.renameSync(temp,archive);
  const r={stockMatchesFrozen,memberCount:origins.length,changedEntries:changed,
           originalAsar:sha(fs.readFileSync(base)),reviewAsar:sha(fs.readFileSync(archive)),
           reviewMain:sha(fs.readFileSync(main)),appLaunched:false,frozenCandidateChanged:false};
  fs.writeFileSync(receipt,JSON.stringify(r,null,2)+'\n');console.log(JSON.stringify(r));
})().catch(e=>{console.error(e);process.exitCode=1});
