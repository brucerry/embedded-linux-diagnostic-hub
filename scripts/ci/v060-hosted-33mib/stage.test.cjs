'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {execFileSync,spawnSync}=require('node:child_process');
const {marker,allowed}=require('./stage.cjs');
const base=fs.mkdtempSync(path.join(__dirname,'stage-fixture.'));
const report=(mode,file)=>JSON.parse(execFileSync(process.execPath,[path.join(__dirname,'report-stage.cjs'),mode,file],{encoding:'utf8'}));
test('bounded checkpoints preserve only the last entered phase',()=>{
    const p=path.join(base,'flow');const emit=marker(p);
    assert.equal(report('normal',p).lastStageEntered,null);
    for(const v of allowed.slice(0,7))emit(v);
    assert.deepEqual(report('normal',p),{mode:'normal',lastStageEntered:'export',stageCount:7,releaseAcceptance:false});
    for(const v of allowed.slice(7))emit(v);
    assert.equal(report('normal',p).lastStageEntered,'receipt');
});
test('wrong order and second writer cannot rewrite a valid checkpoint',()=>{
    const p=path.join(base,'ordering');const emit=marker(p);
    assert.throws(()=>emit('export'));
    emit('input');assert.throws(()=>marker(p));
    assert.equal(report('forced',p).lastStageEntered,'input');
});
test('unrecognized, symlinked, oversized or repeated stages are refused',()=>{
    const real=path.join(base,'bad');
    const link=path.join(base,'link');
    const fail=p=>{
        const r=spawnSync(process.execPath,[path.join(__dirname,'report-stage.cjs'),'normal',p]);
        assert.notEqual(r.status,0);assert.equal(r.stdout.length,0);
    };
    fs.symlinkSync(real,link);
    for(const raw of ['input\nSECRET\n','input\ninput\n','a'.repeat(513)]){fs.writeFileSync(real,raw);fail(real);fail(link);}
});
