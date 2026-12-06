'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const test=require('node:test');
const capture=require('./capture-export-pilot.cjs');
const {runResultsCancel}=require('./results-export-cancel-pilot.cjs');
const {marker}=require('./results-cancel-stage.cjs');
test('seed both native capture rows before mounting Results, not after its first snapshot',async()=>{
    const d=fs.mkdtempSync(path.join(os.tmpdir(),'hub-tail-order-'));
    const original=capture.createStorageCapture;
    const events=[];
    capture.createStorageCapture=async(_page,tail)=>{events.push(tail===true?'tail':'decoy');return {id:tail?'tail':'decoy'};};
    const stop=Error('stop after observing first UI click');
    try{
        const page={url:()=> 'app://hub/', getByRole:()=>({click:async()=>{events.push('open');throw stop;}})};
        await assert.rejects(runResultsCancel({page,work:d,stage:n=>events.push(n),tailMode:true}),e=>e===stop);
        assert.deepEqual(events,['tail-seed-start','tail','decoy','tail-seed-ready','open']);
    }finally{capture.createStorageCapture=original;fs.rmSync(d,{recursive:true,force:true});}
});
test('illustrate stale first snapshot and verify separate bounded checkpoints for both package modes',()=>{
    const d=fs.mkdtempSync(path.join(os.tmpdir(),'hub-tail-stage-'));
    try{
        const source=['tail'];
        const stale=source.slice();source.push('decoy');
        assert.deepEqual(stale,['tail']);assert.deepEqual(source.slice(),['tail','decoy']);
        for(const mode of ['cancel','enospc']){
            const folder=path.join(d,mode);fs.mkdirSync(folder);
            const file=path.join(folder,'stages.txt'), m=marker(file,undefined,mode==='enospc'?'plain':undefined,undefined,true);
            const phase=['driver','before-launch','electron-launched','app-window','package-admitted',
                'tail-seed-start','tail-seed-ready',...(mode==='cancel'?['tail-catalog-before-query','tail-search-late-marker',
                    'tail-save-json','tail-save-csv','tail-save-markdown','tail-save-text','tail-clear-decoy']:[]),
                'results-save-confirmed','results-writer-held',...(mode==='cancel'?['results-ui-cancel']:[]),
                'results-writer-release',...(mode==='enospc'?['results-export-error']:[]),
                'results-retry','before-app-close','app-closed','mount-released'];
            for(const s of phase)m(s);
            assert.deepEqual(fs.readFileSync(file,'utf8').trim().split('\n'),phase);
        }
    }finally{fs.rmSync(d,{recursive:true,force:true});}
});
