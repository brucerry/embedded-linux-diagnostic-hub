'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {finished}=require('node:stream/promises');
const digest=b=>crypto.createHash('sha256').update(b).digest('hex');
const target='dist-electron/main.cjs';
const compile='const __hubWriterProbeInstall = (function(){\n';
function prefix(probe) {
    // Inline only the reviewed counter module so no resolution path changes.
    return '\n;'+compile+'const module={exports:{}};\n'+probe+'\nreturn module.exports.observeJSWrites;\n})();\n'+
        'const __hubWriterProbe=__hubWriterProbeInstall(process.stderr);\n'+
        'const __hubWriterProbeOutput=require("node:fs").writeSync;\n'+
        'const __hubWriterApp=require("electron").app;\n'+
        'const __hubWriterProfile=require("node:path").join(__hubWriterApp.getPath("appData"),"HubRuntimeOnlyControl");\n'+
        'require("node:fs").mkdirSync(__hubWriterProfile); __hubWriterApp.setPath("userData",__hubWriterProfile);\n'+
        'process.once("exit",()=>{const h=__hubWriterProbe.snapshot();try{__hubWriterProbeOutput(1,"HUB_JS_WRITER "+h.tries+" "+h.successes+" "+h.thrown+" "+Number(h.exhausted)+" "+Number(h.stillBound)+"\\n");}catch{}});\n';
}
function walk(node,root='',rows=new Map()){
    assert.ok(node.files&&typeof node.files==='object'&&!Array.isArray(node.files));
    for(const [name,entry] of Object.entries(node.files)){
        assert.ok(name&&name!=='.'&&name!=='..'&&!/[\\/:\x00-\x1f\x7f]/.test(name));
        const rel=root+name;
        assert.ok(rel.length<=400&&!entry.link&&rows.size<5000);
        if(entry.files)walk(entry,rel+'/',rows);
        else {assert.ok(Number.isSafeInteger(entry.size)&&entry.size>=0&&entry.size<=16*1024*1024); rows.set(rel,entry);}
    }
    return rows;
}
function read(v){return fs.readFileSync(v);}
async function variant(asar,input,out,work,expectedSHA,probe,mark=()=>{}){
    assert.ok(path.isAbsolute(input)&&path.isAbsolute(out)&&path.isAbsolute(work)&&input!==out&&!fs.existsSync(out)&&!fs.existsSync(work));
    assert.ok(probe.length<=4096&&fs.statSync(input).size<=96*1024*1024);
    assert.equal(digest(read(input)),expectedSHA);
    mark('diagnostic-original-header');
    const source=walk(asar.getRawHeader(input).header);
    assert.ok(source.size>2&&source.has(target)&&!source.get(target).unpacked);
    fs.mkdirSync(work,{mode:0o700});
    const files=[], originals=new Map(), loose=[];
    let total=0;
    mark('diagnostic-original-entries');
    for(const [name,entry] of source){
        assert.ok((total+=entry.size)<=96*1024*1024);
        const original=asar.extractFile(input,path.join(...name.split('/')));
        assert.equal(original.length,entry.size); originals.set(name,digest(original));
        if(entry.unpacked){
            // The explicit brace list must be literal under minimatch, or fail closed.
            assert.ok(/^[a-zA-Z0-9_. /@+-]+$/.test(name));
            loose.push(name);
        }
        let value=original;
        if(name===target){
            const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(original);
            assert.ok(!text.includes('__hubWriterProbe')&&!text.startsWith('#!'));
            const directive=/^(?:"use strict"|'use strict');\r?\n/.exec(text)?.[0]??'';
            value=Buffer.from(directive+prefix(probe)+text.slice(directive.length));
        }
        const outFile=path.join(work,...name.split('/'));
        fs.mkdirSync(path.dirname(outFile),{recursive:true});fs.writeFileSync(outFile,value,{flag:'wx'});
        files.push(outFile);
    }
    const options=loose.length ? {unpack:loose.length===1?'**/'+loose[0]:'**/{'+loose.join(',')+'}'}:{};
    mark('diagnostic-repack');
    const stream=await asar.createPackageFromFiles(work,out,files,{},options);
    await finished(stream,{signal:AbortSignal.timeout(15000),cleanup:true});
    assert.ok(stream.writableFinished);
    mark('diagnostic-verify-copy');
    const result=walk(asar.getRawHeader(out).header);
    assert.deepEqual([...result.keys()].sort(),[...source.keys()].sort());
    for(const [name,entry] of result){
        assert.equal(!!entry.unpacked,!!source.get(name).unpacked);
        const b=asar.extractFile(out,path.join(...name.split('/')));
        if(name===target)assert.deepEqual(b,read(path.join(work,...name.split('/'))));
        else assert.equal(digest(b),originals.get(name));
    }
    assert.equal(digest(read(input)),expectedSHA);
    return {original:expectedSHA,diagnostic:digest(read(out)),entries:source.size,loose:loose.length,modifiedEntries:1,releaseAcceptance:false};
}
module.exports={variant};
