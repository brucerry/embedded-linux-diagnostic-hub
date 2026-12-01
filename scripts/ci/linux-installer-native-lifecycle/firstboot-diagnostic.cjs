'use strict';
const assert=require('node:assert/strict');
const crypto=require('node:crypto');

function status(custody) {
 const known=(x,allowed)=>typeof x==='string'&&allowed.includes(x)?x:'unobserved';
 const launch=custody?.launch, native=custody?.backend?.backend;
 return {
  phase:known(custody?.phase,['retained-unknown','launch','fresh-review','prompt']),
  launch:known(launch?.code,['GUARD_OR_HOST_UNCERTAIN','READBACK_RETAINED','CHILD_ERROR_RETAINED','CHILD_EXIT_RETAINED','CHILD_CLOSE_RETAINED','DEADLINE_RETAINED','PIPE_ERROR_RETAINED','PIPE_CLOSE_RETAINED','PIPE_BOUND_RETAINED','RESERVATION_UNAVAILABLE']),
  pending:known(launch?.pending,['spawn','spawn-event','child-identity','setup-readback','initial-finalize','child-and-pipe-close','reservation-release','acquire','guard','initial-review','cancel-deadline']),
  native:known(native?.code,['NATIVE_DEADLINE','NATIVE_IO_UNKNOWN','NATIVE_REFUSAL','NATIVE_REVIEW_CHANGED','NATIVE_DIRECTORY_IDENTITY','NATIVE_PAYLOAD_CHECKSUM','NATIVE_PARENT_CHANGED','NATIVE_SPACE','NATIVE_RELEASE_UNCERTAIN']),
  child:launch?.identityObserved?'identity-observed':launch?.spawned?'spawn-observed':'unobserved',
  confirmed:launch?.initialConfirmed===true?'yes':'no'
 };
}
function project(source) {
 assert.equal(crypto.createHash('sha256').update(source).digest('hex'),'9d0fb95e8f030a170dee423d3354fd78aba3428132e909b7dab1b6e736abf225');
 const anchor='setInterval(() => {}, 6e4);\n\t\ttry {\n\t\t\tprocess.stdout.write("Linux setup stopped with retained unresolved ownership.';
 const s=source.toString('utf8');
 assert.equal(s.split(anchor).length,2);
 return s.replace(anchor,()=>anchor.replace('\n\t\ttry {','\n\t\ttry { process.stdout.write("HUB_FIRSTBOOT "+JSON.stringify(('+status.toString()+')(custody))+"\\n"); } catch {}\n\t\ttry {'));
}
module.exports={status,project};
