const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const {stage}=require('./stage-runtime.cjs');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'runtime-control-'));
try{
 const input=path.join(root,'input');fs.mkdirSync(input);const buffer=Buffer.from('replacement-asar');
 const put=(p,b)=>{fs.mkdirSync(path.dirname(path.join(input,p)),{recursive:true});fs.writeFileSync(path.join(input,p),b);return{path:p,bytes:b.length,sha256:createHash('sha256').update(b).digest('hex')}};
 const rows=[put('Diagnostic Hub.exe','test-exe'),put('resources/app.asar','original'),put('resources/app.asar.unpacked/private.cjs','test-hub'),put('locales/en-US.pak','test-locale'),put('legal/Notice (empty).txt','')];
 const go=(q=rows,name='out')=>stage(input,q,path.join(root,name),buffer);
 const result=go();assert.equal(result.copiedRuntimeFiles,3);
 assert.equal(fs.readFileSync(path.join(root,'out','resources','app.asar')).toString(),'replacement-asar');
 assert.equal(fs.readFileSync(path.join(input,'resources','app.asar')).toString(),'original');
 assert.equal(fs.statSync(path.join(root,'out','legal','Notice (empty).txt')).size,0);
 assert.ok(!fs.existsSync(path.join(root,'out','resources','app.asar.unpacked')));
 assert.throws(()=>go());
 assert.throws(()=>go([...rows,{...rows[0],path:'DIAGNOSTIC HUB.exe'}],'duplicate'));
 assert.throws(()=>go([{...rows[0],sha256:'0'.repeat(64)},...rows.slice(1)],'digest'));
 assert.throws(()=>go([...rows,{...rows[0],path:'../outside.exe'}],'escape'));
 assert.ok(!fs.existsSync(path.join(root,'escape')));
 assert.throws(()=>go([...rows,{...rows[0],path:'legal/NUL.txt'}],'device'));
 assert.throws(()=>go([...rows,{...rows[0],path:'legal/alias.'}],'shortname'));
 console.log('Staging proved unchanged executable, excluded app payload, preserved original, and refused occupied, aliased, changed and escaping inputs.');
}finally{fs.rmSync(root,{recursive:true,force:true})}
