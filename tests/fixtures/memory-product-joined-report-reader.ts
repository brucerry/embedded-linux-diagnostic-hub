import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { constants, type BigIntStats } from 'node:fs';
import path from 'node:path';
import { createHash,randomUUID } from 'node:crypto';
import type { ElectronApplication,Page } from '@playwright/test';
const formats={json:'json',csv:'csv',md:'markdown',txt:'text'} as const;
type Extension=keyof typeof formats;
const identity=(s:BigIntStats)=>[s.dev,s.ino,s.mode,s.uid,s.nlink,s.size,s.mtimeNs,s.ctimeNs];
export async function readJoinedNativeReport(
    file:string,extension:Extension,receipt:unknown,
){
    assert.ok(receipt&&typeof receipt==='object');
    const r=receipt as Record<string,unknown>;
    assert.equal(r.file,file);
    assert.equal(r.invoked,true);
    assert.equal(r.format,formats[extension]);
    assert.equal(r.diagnostic,true);
    assert.equal(r.measuredCoverage,false);
    assert.ok(typeof r.requestId==='number'&&Number.isSafeInteger(r.requestId)&&r.requestId>0);
    assert.ok(typeof r.bytes==='number'&&Number.isSafeInteger(r.bytes)&&r.bytes>0&&r.bytes<=128*1024**2);
    assert.ok(typeof r.sha256==='string'&&/^[a-f0-9]{64}$/.test(r.sha256));
    assert.ok(constants.O_NOFOLLOW);
    const fd=await fs.open(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
    try {
        const first=await fd.stat({bigint:true});
        assert.ok(first.isFile()&&first.nlink===1n&&first.uid===BigInt(process.getuid!())&&
            first.size===BigInt(r.bytes)&&(first.mode&0o022n)===0n);
        assert.deepEqual(identity(await fs.lstat(file,{bigint:true})),identity(first));
        const bytes=Buffer.alloc(r.bytes);
        let pos=0;
        while(pos<bytes.length){
            const {bytesRead}=await fd.read(bytes,pos,bytes.length-pos,pos);
            assert.ok(bytesRead>0);pos+=bytesRead;
        }
        const sha256=createHash('sha256').update(bytes).digest('hex');
        assert.equal(sha256,r.sha256);
        assert.deepEqual(identity(await fd.stat({bigint:true})),identity(first));
        assert.deepEqual(identity(await fs.lstat(file,{bigint:true})),identity(first));
        return {bytes,receipt:Object.freeze({file,format:r.format,requestId:r.requestId,diagnostic:true,
            measuredCoverage:false,invoked:true,sha256,bytes:bytes.length}),
            witness:Object.freeze({file,sha256,bytes:bytes.length,extension})};
    }finally{await fd.close()}
}
export async function downloadJoinedNativeReport(
    application:ElectronApplication,page:Page,downloads:string,extension:string,action:()=>Promise<void>,
) {
    assert.ok(Object.hasOwn(formats,extension));
    const ext=extension as Extension;
    assert.equal(await application.firstWindow({timeout:10000}),page);
    assert.equal(await fs.realpath(downloads),downloads);
    const root=await fs.lstat(downloads);
    assert.ok(root.isDirectory()&&root.uid===process.getuid!()&&(root.mode&0o777)===0o700);
    const file=path.join(downloads,'report-'+randomUUID()+'.'+ext);
    await application.evaluate((_electron,file)=>
        (globalThis as any).__hubPrivateAggregateReport.prepareReport(file),file);
    await action();
    // The CSV path validates the entire raw capture and then streams it again.
    // Do not mistake a large, still-owned operation for failure after 10 seconds.
    // The outer bounded job remains authoritative; no retries or fabricated Save.
    const bound=performance.now()+120000;
    let id:number|undefined;
    while(true){
        const status=await application.evaluate(()=>(globalThis as any).__hubPrivateAggregateReport.reportStatus());
        assert.ok(status&&status.file===file&&status.format===formats[ext]);
        if(status.saved===true){
            assert.ok(status.invoked===true&&Number.isSafeInteger(status.requestId)&&status.requestId>0);
            id=status.requestId;break;
        }
        const failure=page.getByRole('alert').filter({
            hasText:'Native Results export did not complete.',
        });
        if(await failure.count())
            throw Error('Actual native export failed: '+JSON.stringify({
                format:status.format,invoked:status.invoked,saved:status.saved,requestId:status.requestId,
                alert:(await failure.allTextContents()).map(text=>text.slice(0,200)),
            }));
        if(performance.now()>=bound)throw Error('Actual joined native Save evidence unavailable: '+JSON.stringify({
            format:status.format,invoked:status.invoked,saved:status.saved,requestId:status.requestId,
        }));
        await new Promise(resolve=>setTimeout(resolve,20));
    }
    const receipt=await application.evaluate(()=>(globalThis as any).__hubPrivateAggregateReport.finishReport());
    assert.equal(receipt.requestId,id);
    const result=await readJoinedNativeReport(file,ext,receipt);
    assert.equal(await application.firstWindow({timeout:10000}),page);
    assert.equal(await application.evaluate(()=>(globalThis as any).__hubPrivateAggregateReport.reportStatus()),null);
    const after=await fs.lstat(downloads);
    assert.deepEqual([after.dev,after.ino,after.uid,after.mode],[root.dev,root.ino,root.uid,root.mode]);
    return result;
}
