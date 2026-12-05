'use strict';
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const assert=require('node:assert/strict');
const hash=(b)=>crypto.createHash('sha256').update(b).digest('hex');
const ordinary=(root, rel)=>{
    let p=root;
    assert.ok(rel.split('/').every(part=>/^[a-z0-9_. -]+$/i.test(part)&&part!=='.'&&part!=='..'));
    for(const part of rel.split('/')){
        p=path.join(p,part);
        assert.ok(!fs.lstatSync(p).isSymbolicLink());
    }
    assert.ok(fs.lstatSync(p).isFile());
    return p;
};
const excluded=(rel)=>rel==='resources/app.asar'||rel.startsWith('resources/app.asar.unpacked/')||
    rel==='diagnostic-hub-setup-payload.json'||rel==='Uninstall Diagnostic Hub.exe';
function stage(input, rows, out, appAsar, privateParent = path.dirname(input)) {
    assert.ok(path.isAbsolute(input)&&path.isAbsolute(out)&&path.dirname(out)===privateParent&&input!==out);
    assert.ok(fs.lstatSync(input).isDirectory()&&!fs.lstatSync(input).isSymbolicLink());
    assert.ok(fs.lstatSync(privateParent).isDirectory()&&!fs.lstatSync(privateParent).isSymbolicLink());
    assert.ok(!fs.existsSync(out));
    assert.ok(Array.isArray(rows)&&rows.length<=90&&rows.length>=3);
    assert.ok(Buffer.isBuffer(appAsar)&&appAsar.length>0&&appAsar.length<=65536);
    const byName=new Map();let bytes=0;
    for(const e of rows){
        assert.ok(e&&typeof e.path==='string'&&e.path.length<=200&&/^[a-f0-9]{64}$/.test(e.sha256)&&Number.isSafeInteger(e.bytes)&&e.bytes>0);
        const key=e.path.toLowerCase();assert.ok(!byName.has(key));byName.set(key,e);
        assert.ok((bytes+=e.bytes)<=450000000);
    }
    assert.equal(byName.get('diagnostic hub.exe')?.path,'Diagnostic Hub.exe');
    assert.equal(byName.get('resources/app.asar')?.path,'resources/app.asar');
    const originals=[];
    for(const e of byName.values()){
        const p=ordinary(input,e.path);
        const before=fs.lstatSync(p);
        assert.equal(before.size,e.bytes);
        const got=hash(fs.readFileSync(p));const after=fs.lstatSync(p);
        assert.equal(got,e.sha256);assert.equal(after.size,before.size);assert.equal(after.mtimeMs,before.mtimeMs);
        if(!excluded(e.path))originals.push([e,p]);
    }
    const prior=byName.get('resources/app.asar');
    assert.notEqual(hash(appAsar),prior.sha256);
    fs.mkdirSync(out,{mode:0o700});
    for(const [e,p] of originals){
        const dst=path.join(out,...e.path.split('/'));
        fs.mkdirSync(path.dirname(dst),{recursive:true});
        fs.copyFileSync(p,dst,fs.constants.COPYFILE_EXCL);
        assert.equal(hash(fs.readFileSync(dst)),e.sha256);
    }
    const a=path.join(out,'resources','app.asar');
    fs.mkdirSync(path.dirname(a),{recursive:true});
    fs.writeFileSync(a,appAsar,{flag:'wx'});
    assert.equal(hash(fs.readFileSync(a)),hash(appAsar));
    assert.equal(hash(fs.readFileSync(ordinary(input,prior.path))),prior.sha256);
    return {copiedRuntimeFiles:originals.length,runtimeExecutableSHA256:byName.get('diagnostic hub.exe').sha256,knownReplacement:true,publishedAcceptance:false};
}
module.exports={stage};
