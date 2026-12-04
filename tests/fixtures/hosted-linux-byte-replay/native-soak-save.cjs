'use strict';
const a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {checkExportFailure,cycleNames}=require('./export-failure.cjs');
const {createHash}=require('node:crypto');
const sampleBytes=1048576;
function ownedDirectory(work) {
    a.ok(path.isAbsolute(work)&&fs.realpathSync(work)===work);
    const dir=fs.lstatSync(work);
    a.ok(dir.isDirectory()&&dir.uid===process.getuid()&&(dir.mode&0o777)===0o700);
    return dir;
}
function absent(file) {
    try { fs.lstatSync(file);return false; }
    catch(e) { if(e.code==='ENOENT') return true;throw e; }
}
function verifiedFile(file) {
    const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
    try {
        const a0=fs.fstatSync(fd);
        a.ok(a0.isFile()&&a0.uid===process.getuid()&&a0.nlink===1&&a0.size>0&&a0.size<=8*sampleBytes);
        const buf=Buffer.alloc(65536),sum=createHash('sha256');
        let n,count=0;
        while((n=fs.readSync(fd,buf,0,buf.length,null))) {
            count+=n;a.ok(count<=a0.size);sum.update(buf.subarray(0,n));
        }
        const a1=fs.fstatSync(fd);
        a.deepEqual([count,a1.mtimeMs,a1.ctimeMs],[a0.size,a0.mtimeMs,a0.ctimeMs]);
        return {stat:a1,bytes:count,sha256:sum.digest('hex')};
    } finally {fs.closeSync(fd);}
}
function makeCycle(work,exercise){
    const [one,failed,three]=cycleNames(1).map(n=>path.join(work,n));
    const dir=ownedDirectory(work);
    const stableWorkspace=()=>{const current=ownedDirectory(work);a.deepEqual([current.dev,current.ino],[dir.dev,dir.ino]);};
    const filenames=[one,failed,three];
    const seen=new Set();
    let busy=false,failedPermanently=false,next=1;
    return async ({ordinal,signal})=>{
        a.ok(!busy&&!failedPermanently&&ordinal===next&&ordinal<=2048);
        busy=true;
        try{
            signal?.throwIfAborted();
            stableWorkspace();
            a.ok(filenames.every(absent),'Native Save work targets are not empty');
            const r=await exercise();
            signal?.throwIfAborted();
            stableWorkspace();
            a.match(r.captureId,/^[a-zA-Z0-9_-]{1,128}$/);a.ok(!seen.has(r.captureId));
            a.equal(r.sampleBytes,sampleBytes);a.equal(r.dialogInvocations,3);
            for(const k of ['priorExportUnchanged','refusedWithNoPartialFile','journalRestored','retryVerified','captureDeleted'])
                a.equal(r[k],true);
            a.ok(absent(failed));
            a.ok(!fs.readdirSync(work).some(n=>n.startsWith('.diagnostic-hub-export-')));
            const files=[one,three].map(file=>({file,...verifiedFile(file)}));
            // Verify both candidates before retiring either. A failed cycle never earns credit.
            for(const row of files) {
                const st=fs.lstatSync(row.file);
                a.ok(st.isFile()&&st.nlink===1&&st.dev===row.stat.dev&&st.ino===row.stat.ino&&
                    st.size===row.stat.size&&st.ctimeMs===row.stat.ctimeMs);
            }
            for(const row of files) fs.unlinkSync(row.file);
            a.ok(filenames.every(absent));
            next++;seen.add(r.captureId);
            return {kind:'packaged-native-json-export-recovery',ordinal,capturedBytes:sampleBytes,
                exportedBytes:files.reduce((n,x)=>n+x.bytes,0),exportDigests:files.map(x=>x.sha256),
                syntheticCapture:true,outputsRetired:true,coverageCredit:false,fullMemoryQualification:false};
        }catch(error){failedPermanently=true;throw error;}
        finally{busy=false;}
    };
}
// Connect only after the caller admits the exact local AppImage, ASAR and private display.
function nativeSaveCase(page,expect,identity,work,env,checkpoint){
    return makeCycle(work,()=>checkExportFailure(page,expect,identity,work,env,checkpoint,1,true));
}
module.exports={makeCycle,nativeSaveCase};
