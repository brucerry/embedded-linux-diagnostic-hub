'use strict';
const a=require('node:assert/strict'),{test}=require('node:test');
const {phaseWriter,failureLine}=require('./console-cancel-phase.cjs');
test('writes closed-set markers to stderr only even when GUI JSON is redirected',()=>{
    const calls=[],w=(d,s)=>calls.push([d,s]);const m=phaseWriter(w);
    m('launch');m('ssh-connect');a.throws(()=>m('ssh-connect'));a.throws(()=>m('unverified-value'));
    failureLine(w,{name:'TimeoutError',message:'private-looking text'});
    failureLine(w,{name:'other',stack:'private-looking text'});
    a.deepEqual(calls,[[2,'HUB_LINUX_CONSOLE_PHASE launch\n'],[2,'HUB_LINUX_CONSOLE_PHASE ssh-connect\n'],
        [2,'HUB_LINUX_CONSOLE_FAILURE timeout\n'],[2,'HUB_LINUX_CONSOLE_FAILURE other\n']]);
});
test('owned journal recovers closed-set markers without child stderr/stdout', t=>{
    const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
    const {spawnSync}=require('node:child_process'),{readPhase}=require('./console-cancel-phase.cjs');
    const work=fs.mkdtempSync(path.join(os.tmpdir(),'hub-console-phase.'));
    t.after(()=>fs.rmSync(work,{recursive:true,force:true}));
    a.deepEqual(readPhase(work),[]);
    const p=spawnSync(process.execPath,['-e','const [f,d]=process.argv.slice(1);const h=require(f);const p=h.phaseWriter(h.phaseFile(d));p("arguments");p("first-window");process.exit(1);',path.join(__dirname,'console-cancel-phase.cjs'),work],{stdio:'ignore',timeout:5000});
    a.equal(p.status,1);
    a.deepEqual(readPhase(work),['arguments','first-window']);
    fs.appendFileSync(path.join(work,'console-phase.txt'),'unsupported log data\n');
    a.throws(()=>readPhase(work));
});
