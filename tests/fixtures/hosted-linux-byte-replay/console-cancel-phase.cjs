'use strict';
const a=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path');
const names=new Set(['arguments','launch','first-window','overview','packaged-attestation','peer-listen',
    'connection-dialog','read-fingerprint','ssh-connect','ordinary-terminal','automation-setup',
    'automation-arm','delay-observed','cancel-click','control-finish','observation-window',
    'retained-card','save-request','retained-projection','main-close','gui-receipt']);
function phaseWriter(write) {
    const seen=new Set();
    return stage=>{
        a.ok(names.has(stage)&&!seen.has(stage),'Invalid diagnostic progress marker');
        seen.add(stage);
        write(2,'HUB_LINUX_CONSOLE_PHASE '+stage+'\n');
    };
}
function failureLine(write,error) {
    const kind=error?.name==='TimeoutError'?'timeout':error?.name==='AssertionError'?'assertion':'other';
    write(2,'HUB_LINUX_CONSOLE_FAILURE '+kind+'\n');
}
function workspace(raw) {
    const work=fs.realpathSync(raw),w=fs.lstatSync(work);
    a.equal(work,raw);
    a.ok(w.isDirectory()&&w.uid===process.getuid()&&(w.mode&0o777)===0o700);
    return path.join(work,'console-phase.txt');
}
function phaseFile(work) {
    const file=workspace(work);
    const fd=fs.openSync(file,fs.constants.O_CREAT|fs.constants.O_EXCL|fs.constants.O_WRONLY|fs.constants.O_NOFOLLOW,0o600);
    return (_stderr,line)=>{
        a.match(line,/^HUB_LINUX_CONSOLE_PHASE [a-z-]{2,32}\n$/);
        a.equal(fs.writeSync(fd,line),Buffer.byteLength(line));fs.fsyncSync(fd);
    };
}
function readPhase(work) {
    const file=workspace(work);
    let fd;
    try{fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);}
    catch(e){if(e.code==='ENOENT')return [];throw e;}
    try{
        const stat=fs.fstatSync(fd);
        a.ok(stat.isFile()&&stat.nlink===1&&stat.uid===process.getuid()&&(stat.mode&0o777)===0o600&&stat.size<=2048);
        if(stat.size===0)return [];
        const b=Buffer.alloc(stat.size+1);
        a.equal(fs.readSync(fd,b,0,b.length,null),stat.size);
        a.equal(fs.fstatSync(fd).size,stat.size);
        const text=b.subarray(0,stat.size).toString('utf8');
        a.ok(text.endsWith('\n'));
        const rows=text.slice(0,-1).split('\n').map(l=>{
            const m=l.match(/^HUB_LINUX_CONSOLE_PHASE ([a-z-]{2,32})$/);a.ok(m&&names.has(m[1]));return m[1];
        });
        a.equal(new Set(rows).size,rows.length);
        return rows;
    }finally{fs.closeSync(fd);}
}
if(require.main===module){
    const [work,arm]=process.argv.slice(2);
    a.ok(['control','cancel'].includes(arm));
    try{
        const phases=readPhase(work);
        console.log('HUB_LINUX_CONSOLE_LAST '+arm+' '+(phases.at(-1)??'no-js-entry'));
    }catch{console.error('HUB_LINUX_CONSOLE_LAST '+arm+' receipt-refused');process.exitCode=1;}
}
module.exports={phaseWriter,failureLine,phaseFile,readPhase};
