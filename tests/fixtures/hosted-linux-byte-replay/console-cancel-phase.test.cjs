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
