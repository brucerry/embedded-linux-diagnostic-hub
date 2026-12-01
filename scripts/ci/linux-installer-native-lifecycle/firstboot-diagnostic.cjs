'use strict';
const assert=require('node:assert/strict');
const crypto=require('node:crypto');

function status(custody, guard, activity) {
 const known=(x,allowed)=>typeof x==='string'&&allowed.includes(x)?x:'unobserved';
 const launch=custody?.launch, native=custody?.backend?.backend;
 return {
  phase:known(custody?.phase,['retained-unknown','launch','fresh-review','prompt']),
  launch:known(launch?.code,['GUARD_OR_HOST_UNCERTAIN','READBACK_RETAINED','CHILD_ERROR_RETAINED','CHILD_EXIT_RETAINED','CHILD_CLOSE_RETAINED','DEADLINE_RETAINED','PIPE_ERROR_RETAINED','PIPE_CLOSE_RETAINED','PIPE_BOUND_RETAINED','RESERVATION_UNAVAILABLE']),
  pending:known(launch?.pending,['spawn','spawn-event','child-identity','setup-readback','initial-finalize','child-and-pipe-close','reservation-release','acquire','guard','initial-review','cancel-deadline']),
  native:known(native?.code,['NATIVE_DEADLINE','NATIVE_IO_UNKNOWN','NATIVE_REFUSAL','NATIVE_REVIEW_CHANGED','NATIVE_DIRECTORY_IDENTITY','NATIVE_PAYLOAD_CHECKSUM','NATIVE_PARENT_CHANGED','NATIVE_SPACE','NATIVE_RELEASE_UNCERTAIN']),
  guard:known(guard,['check-reservation','observe-native','activity-unknown','activity-inactive','activity-other-slot','review-changed','guard-passed']),
  activity:known(guard==="activity-unknown"?activity:undefined,['process-count-bound','pid-disappeared','executable-unreadable','process-identity-changed','process-set-changed']),
  child:launch?.identityObserved?'identity-observed':launch?.spawned?'spawn-observed':'unobserved',
  confirmed:launch?.initialConfirmed===true?'yes':'no'
 };
}
function project(source) {
 assert.equal(crypto.createHash('sha256').update(source).digest('hex'),'9d0fb95e8f030a170dee423d3354fd78aba3428132e909b7dab1b6e736abf225');
 const anchor='setInterval(() => {}, 6e4);\n\t\ttry {\n\t\t\tprocess.stdout.write("Linux setup stopped with retained unresolved ownership.';
 let s=source.toString('utf8');
 const edit=(from,to)=>{assert.equal(s.split(from).length,2);s=s.replace(from,()=>to)};
 const i=s.indexOf('const activity = (retained = []) => {'),j=s.indexOf('const menuFile =',i);
 assert(i>0&&j>i);
 const detail=['process-count-bound','pid-disappeared','executable-unreadable','process-identity-changed','process-set-changed'];
 const section=s.slice(i,j);
 assert.equal(section.split('return unknown();').length-1,detail.length);
 let k=0;
 s=s.slice(0,i)+section.replace(/return unknown\(\);/g,()=>'{ globalThis.__hubFirstbootActivity='+JSON.stringify(detail[k++])+'; return unknown(); }')+s.slice(j);

 edit('const guardView = async (running) => {','const guardView = async (running) => {\n\t\tglobalThis.__hubFirstbootGuard="check-reservation";');
 edit('const observed = await backend.effects.observe(backend.scope);','globalThis.__hubFirstbootGuard="observe-native";\n\t\tconst observed = await backend.effects.observe(backend.scope);');
 edit('throw Error("LINUX_LAUNCH_ACTIVITY");','{ globalThis.__hubFirstbootGuard=Object.values(observed.activity).includes("unknown")?"activity-unknown":observed.activity.root==="inactive"?"activity-inactive":"activity-other-slot"; throw Error("LINUX_LAUNCH_ACTIVITY"); }');
 edit('throw Error("LINUX_LAUNCH_CHANGED");','{ globalThis.__hubFirstbootGuard="review-changed"; throw Error("LINUX_LAUNCH_CHANGED"); }\n\t\tglobalThis.__hubFirstbootGuard="guard-passed";');
 assert.equal(s.split(anchor).length,2);
 return s.replace(anchor,()=>anchor.replace('\n\t\ttry {','\n\t\ttry { process.stdout.write("HUB_FIRSTBOOT "+JSON.stringify(('+status.toString()+')(custody,globalThis.__hubFirstbootGuard,globalThis.__hubFirstbootActivity))+"\\n"); } catch {}\n\t\ttry {'));
}
module.exports={status,project};
