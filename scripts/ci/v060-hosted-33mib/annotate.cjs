'use strict';
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const path=require('node:path');
const {allowed}=require('./stage.cjs');
const [mode,phase,file]=process.argv.slice(2);
const shellPhases=['runner_guard','checksum','fuse_prerequisites','display_prerequisites','runtime_input_pin','driver','retirement_receipt','timing_receipt','final_checksum','cleanup_owned'];
assert.ok(['pending','normal','forced'].includes(mode));
assert.ok(shellPhases.includes(phase));
let mark=null;
if (phase==='driver') {
    assert.ok(['normal','forced'].includes(mode));
    try {
        const o=JSON.parse(execFileSync(process.execPath,[path.join(__dirname,'report-stage.cjs'),mode,file],{timeout:2000,maxBuffer:512,stdio:['ignore','pipe','ignore']}));
        assert.ok(o.lastStageEntered===null||allowed.includes(o.lastStageEntered));
        mark=o.lastStageEntered;
    } catch {
        mark='unavailable';
    }
}
console.log('::error title=Exact AppImage diagnostic stopped::mode='+mode+' shellPhase='+phase+' driverPhase='+String(mark??'not_entered'));
