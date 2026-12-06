'use strict';
const a=require('node:assert/strict'), path=require('node:path');
function attach(physical,dir,destination){
    a.equal(physical.realpathSync(dir),dir);
    const owned=physical.lstatSync(dir);
    a.ok(owned.isDirectory()&&!owned.isSymbolicLink()&&(owned.mode&0o077)===0);
    a.equal(path.dirname(destination),dir);
    const ps=physical.promises, original=ps.unlink;
    let entered=false,released=false,calls=0,publishLinked=false,release;
    const blocked=new Promise(resolve=>{release=resolve;});
    const wrapper=async function(file,...args){
        if(typeof file!=='string'||path.dirname(file)!==dir||
           !/^\.diagnostic-hub-export-[0-9a-f-]{36}\.tmp$/.test(path.basename(file)))
            return original.call(ps,file,...args);
        calls++;
        const tmp=physical.lstatSync(file),saved=physical.lstatSync(destination);
        a.ok(tmp.isFile()&&saved.isFile()&&!tmp.isSymbolicLink()&&!saved.isSymbolicLink());
        a.equal(tmp.dev,saved.dev);a.equal(tmp.ino,saved.ino);a.equal(saved.nlink,2);a.ok(saved.size>0);
        publishLinked=true;entered=true;
        await blocked;
        throw Object.assign(Error('Fixture denied removal of its owned export temporary link'),{code:'EACCES'});
    };
    ps.unlink=wrapper;
    const unblock=()=>{released=true;release();};
    return {state:()=>({entered,released,calls,publishLinked}),unblock,restore(){
        a.equal(ps.unlink,wrapper,'Unexpected change of unlink hook ownership');
        ps.unlink=original;unblock();
    }};
}
module.exports={attach};
