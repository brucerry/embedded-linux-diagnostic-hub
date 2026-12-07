'use strict';
const a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {createHash}=require('node:crypto');
const hash=x=>createHash('sha256').update(x).digest('hex');
function birth(pid){
    a.ok(Number.isSafeInteger(pid)&&pid>1);
    try{
        const raw=fs.readFileSync('/proc/'+pid+'/stat','utf8');
        const start=raw.slice(raw.lastIndexOf(')')+1).trim().split(/\s+/)[19];
        a.match(start,/^[1-9]\d*$/);
        return start;
    }catch(e){if(e.code==='ENOENT'||e.code==='ESRCH')return null;throw e;}
}
function identity(p){
    const st=fs.lstatSync(p,{bigint:true});
    return [String(st.dev),String(st.ino),String(st.size),String(st.mtimeNs),String(st.ctimeNs),String(st.nlink)];
}
function ownedProfile(p){
    a.equal(fs.realpathSync(p),p);
    const st=fs.lstatSync(p,{bigint:true});
    a.ok(st.isDirectory()&&st.uid===BigInt(process.getuid())&&(st.mode&0o077n)===0n);
    return [String(st.dev),String(st.ino)];
}
function fellWithin(file,root){
    const rel=path.relative(root,file);
    return rel!==''&&rel!=='..'&&!rel.startsWith('..'+path.sep)&&!path.isAbsolute(rel);
}
function observe({image,imageHash,asar,mount,profile,main,renderer,digest}){
    a.notEqual(main,renderer);
    const boot=fs.readFileSync('/proc/sys/kernel/random/boot_id','utf8').trim();
    a.match(boot,/^[a-f0-9-]{36}$/);
    const file=identity(image);
    a.equal(file.at(-1),'1');
    a.equal(digest(image),imageHash);
    a.deepEqual(identity(image),file);
    const prof=ownedProfile(profile), mounted=path.join(mount,'resources/app.asar');
    a.equal(digest(mounted),asar);
    const pair=[main,renderer].map(pid=>{
        const start=birth(pid);a.ok(start);
        const exe=fs.realpathSync('/proc/'+pid+'/exe');
        a.ok(fellWithin(exe,mount),'Mapped process executable is outside the owned mount');
        a.equal(birth(pid),start);
        return {pid,start,exe};
    });
    const key=hash(JSON.stringify({boot,file,prof,ownerBirths:pair.map(({pid,start})=>[pid,start]),imageHash,asar}));
    return {
        beforeClose(){
            a.deepEqual(ownedProfile(profile),prof);
            for(const x of pair){
                a.equal(birth(x.pid),x.start);
                a.equal(fs.realpathSync('/proc/'+x.pid+'/exe'),x.exe);
                a.equal(birth(x.pid),x.start);
            }
            a.equal(digest(mounted),asar);
        },
        async afterClose(mountType){
            const {setTimeout:sleep}=require('node:timers/promises');
            for(let i=0;i<50&&pair.some(x=>birth(x.pid)===x.start);i++)await sleep(25);
            a.ok(pair.every(x=>birth(x.pid)!==x.start));
            a.equal(mountType(mount),'');
            a.deepEqual(ownedProfile(profile),prof);
            a.deepEqual(identity(image),file);
            a.equal(digest(image),imageHash);
            a.deepEqual(identity(image),file);
            return {bootJoinSHA256:hash(boot),ownerJoinSHA256:key,imageHash,asar,
                mainRendererRetired:true,ownedMountRetired:true,externalObserverRequired:true,
                releaseAcceptance:false};
        },
    };
}
module.exports={birth,identity,ownedProfile,fellWithin,observe};
