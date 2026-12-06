'use strict';
const a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {execFile}=require('node:child_process'),call=require('node:util').promisify(execFile);
const {performance}=require('node:perf_hooks');
const frames=[['json','json'],['csv','csv'],['markdown','md'],['text','txt']];
const payloadBytes=33*1024**2, token='rawtail33mibmarker';
async function run({page,expect,results,identity,work,env,capture,decoy,stage}){
    a.equal(new URL(page.url()).protocol,'app:');
    a.equal(capture.bytes,payloadBytes);
    a.notEqual(capture.id,decoy.id);
    const ids=()=>results.locator('tr[data-capture-id]').evaluateAll(rows=>rows.map(x=>x.getAttribute('data-capture-id')));
    stage('tail-catalog-before-query');
    await expect.poll(ids,{timeout:5000}).toEqual([capture.id,decoy.id]);
    const search=results.getByLabel('Search automation results',{exact:true});
    stage('tail-search-late-marker');
    const start=performance.now();
    await search.fill(token,{timeout:4000});
    await expect.poll(ids,{timeout:5000}).toEqual([capture.id]);
    const searchMs=Math.round(performance.now()-start);
    await results.getByLabel('Export scope',{exact:true}).selectOption('filtered',{timeout:4000});
    const files=[];
    for(const [format,ext] of frames){
        stage('tail-save-'+format);
        const out=path.join(work,'capture-family.'+ext);
        await results.getByLabel('Export format',{exact:true}).selectOption(format,{timeout:4000});
        await results.getByRole('button',{name:'Download QA results',exact:true}).click({timeout:4000});
        await call('/usr/bin/python3',['-IB',path.join(__dirname,'display-guard.py'),'--check-only'],
            {encoding:'utf8',maxBuffer:8192,timeout:7000,env});
        await call('/usr/bin/python3',['-IB',path.join(__dirname,'save-dialog-family.py'),
            String(identity.mainPid),out,'save'],{encoding:'utf8',maxBuffer:8192,timeout:12000,env:{
                ...env,HUB_TEST_WORK:path.dirname(work),HUB_ROUNDTRIP_ROOT:path.dirname(work)}});
        await expect(results.getByText('Export saved.',{exact:true})).toBeVisible({timeout:10000});
        const proof=JSON.parse((await call('/usr/bin/python3',['-IB',path.join(__dirname,'verify-family.py'),
            out,format,capture.id,'tail33'],{encoding:'utf8',maxBuffer:4096,timeout:15000})).stdout);
        a.equal(proof.format,format);a.equal(proof.contentBytes,payloadBytes);
        a.equal(proof.binaryExact,['json','csv'].includes(format));a.equal(proof.utf8Projection,!proof.binaryExact);
        a.match(proof.fileSha256,/^[a-f0-9]{64}$/);
        a.ok(!fs.readdirSync(work).some(name=>name.startsWith('.diagnostic-hub-export-')));
        files.push(proof);
    }
    stage('tail-clear-decoy');
    const deleted=await page.evaluate(id=>window.diagnosticHub.captureStorage({op:'delete',id}),decoy.id);
    a.equal(deleted.ok,true);
    await search.fill('',{timeout:4000});
    await results.getByLabel('Export scope',{exact:true}).selectOption('all',{timeout:4000});
    await results.getByLabel('Export format',{exact:true}).selectOption('json',{timeout:4000});
    await expect.poll(ids,{timeout:5000}).toEqual([capture.id]);
    return {payloadBytes,tailOnlySearch:true,excludedDecoy:true,searchMs,files,
        seededViaStableStorageBridge:true,serialTransportQualified:false,fullMemoryQualification:false};
}
module.exports={run};
