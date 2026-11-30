'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {isBuiltin}=require('node:module');
const ts=require(path.join(path.resolve(process.argv[2]),'node_modules','typescript'));
const root=path.resolve(process.argv[2]);
const pins=JSON.parse(fs.readFileSync(path.join(__dirname,'pins.json'))).source;
assert.equal(ts.version,'5.9.3');
const outputs=new Map();
for(const file of Object.keys(pins.directFilePins)){
    if(file==="scripts/lib/linux-setup-envelope.ts") continue;
    if(file.endsWith('.ts')) outputs.set(file,file.replace(/\.ts$/,'.mjs'));
    if(file.endsWith('.cts')) outputs.set(file,file.replace(/\.cts$/,'.cjs'));
    if(file.endsWith('.mjs')) outputs.set(file,file);
}
assert.equal(outputs.size,24);
const out=path.join(root,'final-emit');
fs.mkdirSync(out,{mode:0o700});
const sha=b=>createHash('sha256').update(b).digest('hex');
const emitted={};
for(const [rel,target] of outputs){
    const raw=fs.readFileSync(path.join(root,'source',rel));
    assert.equal(sha(raw),pins.directFilePins[rel]);
    const content=raw.toString('utf8');
    function imports(ctx) {
        return function run(unit) {
            const visit=(node)=>{
                if(ts.isImportDeclaration(node)||ts.isExportDeclaration(node)){
                    const spec=node.moduleSpecifier;
                    if(spec){
                        assert.ok(ts.isStringLiteral(spec));
                        const name=spec.text;
                        if(ts.isImportDeclaration(node)&&node.importClause?.isTypeOnly) return node;
                        let replacement=name;
                        if(name.startsWith('.')){
                            const resolved=path.posix.normalize(path.posix.join(path.posix.dirname(rel),name));
                            const actual=outputs.get(resolved)||outputs.get(resolved+'.ts');
                            assert.ok(actual,'out-of-closure import: '+name);
                            if(!name.endsWith('.mjs')) replacement=name.replace(/\.ts$/,'')+'.mjs';
                        } else assert.ok(isBuiltin(name)||name==='semver'||(name==='electron'&&ts.isImportDeclaration(node)&&node.importClause?.isTypeOnly),'unexpected dependency: '+name);
                        if(replacement!==name){
                            const lit=ctx.factory.createStringLiteral(replacement);
                            if(ts.isImportDeclaration(node))
                                return ctx.factory.updateImportDeclaration(node,node.modifiers,node.importClause,lit,node.attributes);
                            return ctx.factory.updateExportDeclaration(node,node.modifiers,node.isTypeOnly,node.exportClause,lit,node.attributes);
                        }
                    }
                }
                if(ts.isCallExpression(node))
                    assert.notEqual(node.expression.kind,ts.SyntaxKind.ImportKeyword,'unreviewed runtime import');
                return ts.visitEachChild(node,visit,ctx);
            };
            return ts.visitNode(unit,visit);
        }
    }
    const compilerOptions={target:ts.ScriptTarget.ES2022,module:rel.endsWith('.cts')?ts.ModuleKind.CommonJS:ts.ModuleKind.ESNext,esModuleInterop:true};
    // Rewrite before parse/emission to keep compiler-generated names matched
    // to the translated module name in the CommonJS bridge.
    const unit=ts.createSourceFile(rel,content,ts.ScriptTarget.ES2022,true);
    const checked=ts.transform(unit,[imports]);
    let data=raw;
    if(!rel.endsWith('.mjs')){
        const edits=[];
        for(let i=0;i<unit.statements.length;i++){
            const before=unit.statements[i].moduleSpecifier;
            const after=checked.transformed[0].statements[i].moduleSpecifier;
            if(before&&after&&before.text!==after.text) edits.push([before.getStart(unit),before.end,JSON.stringify(after.text)]);
        }
        let replacement=content;
        for(const [start,end,value] of edits.reverse()) replacement=replacement.slice(0,start)+value+replacement.slice(end);
        const result=ts.transpileModule(replacement,{fileName:rel,compilerOptions,reportDiagnostics:true});
        assert.deepEqual(result.diagnostics.filter(x=>x.category===ts.DiagnosticCategory.Error),[]);
        data=Buffer.from(result.outputText);
    }
    checked.dispose();
    const file=path.join(out,target);
    fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
    fs.writeFileSync(file,data,{flag:'wx',mode:0o600});
    emitted[target]=sha(data);
}
fs.writeFileSync(path.join(root,'emitted-digests.json'),JSON.stringify(emitted,null,2)+'\n',{flag:'wx',mode:0o600});
