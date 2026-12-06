'use strict';
const a=require('node:assert/strict');
// Called in the independently admitted packaged Electron main process in hosted CI only.
// Scope: a single private directory and one generated export temp file, never its destination.
function attachHeldWriter(physical,dir,{injectEnospc=false}={}){
    if(injectEnospc){
        a.equal(process.platform,'linux');
        a.equal(physical.realpathSync('/dev/full'),'/dev/full');
        a.ok(physical.lstatSync('/dev/full').isCharacterDevice());
    }
    a.equal(physical.realpathSync(dir),dir);
    const dirStat=physical.lstatSync(dir);
    a.ok(dirStat.isDirectory()&&!dirStat.isSymbolicLink()&&(dirStat.mode&0o077)===0);
    const fsp=physical.promises, original=fsp.open;
    let release, entered=false, released=false, joined=false, calls=0;
    let failureCode=null;
    const gate=new Promise(r=>{release=r;});
    const inScope=(value)=>typeof value==='string'&&value.startsWith(dir+'/.diagnostic-hub-export-')&&
        /^\.diagnostic-hub-export-[0-9a-f-]{36}\.tmp$/.test(value.slice(dir.length+1));
    const wrapper=async function(file,...args){
        const h=await original.call(fsp,file,...args);
        if(!inScope(file))return h;
        if(++calls!==1){await h.close();throw Error('Unexpected duplicate export temporary file');}
        const write=h.write,close=h.close;
        h.write=async function(...values){
            if(!entered){entered=true;await gate;}
            if(injectEnospc){
                const fd=physical.openSync('/dev/full',physical.constants.O_WRONLY|physical.constants.O_NOFOLLOW);
                try{
                    a.ok(physical.fstatSync(fd).isCharacterDevice());
                    physical.writeSync(fd,Buffer.from([0]));
                    throw Error('Fixture expected a genuine ENOSPC');
                }catch(error){
                    if(error.code==='ENOSPC')failureCode=error.code;
                    throw error;
                }finally{physical.closeSync(fd);}
            }
            return write.apply(h,values);
        };
        h.close=async function(...values){
            await close.apply(h,values);joined=true;
        };
        return h;
    };
    fsp.open=wrapper;
    return {
        state:()=>({entered,released,joined,calls}),
        failure:()=>failureCode,
        unblock(){released=true;release();},
        restore(){
            if(fsp.open!==wrapper)throw Error('Filesystem hook changed ownership');
            fsp.open=original;
            if(!released){released=true;release();}
        },
    };
}
module.exports={attachHeldWriter};
