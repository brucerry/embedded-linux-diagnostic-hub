'use strict';
const assert=require('node:assert/strict');
const crypto=require('node:crypto');

function status(custody, guard, activity, observation, failure, parent) {
 const known=(x,allowed)=>typeof x==='string'&&allowed.includes(x)?x:'unobserved';
 const launch=custody?.launch, native=custody?.backend?.backend;
 return {
  phase:known(custody?.phase,['retained-unknown','launch','fresh-review','prompt']),
  launch:known(launch?.code,['GUARD_OR_HOST_UNCERTAIN','READBACK_RETAINED','CHILD_ERROR_RETAINED','CHILD_EXIT_RETAINED','CHILD_CLOSE_RETAINED','DEADLINE_RETAINED','PIPE_ERROR_RETAINED','PIPE_CLOSE_RETAINED','PIPE_BOUND_RETAINED','RESERVATION_UNAVAILABLE']),
  pending:known(launch?.pending,['spawn','spawn-event','child-identity','setup-readback','initial-finalize','child-and-pipe-close','reservation-release','acquire','guard','initial-review','cancel-deadline']),
  native:known(native?.code,['NATIVE_DEADLINE','NATIVE_IO_UNKNOWN','NATIVE_REFUSAL','NATIVE_REVIEW_CHANGED','NATIVE_DIRECTORY_IDENTITY','NATIVE_PAYLOAD_CHECKSUM','NATIVE_PARENT_CHANGED','NATIVE_SPACE','NATIVE_RELEASE_UNCERTAIN']),
  guard:known(guard,['check-reservation','observe-native','activity-unknown','activity-inactive','activity-other-slot','review-changed','guard-passed']),
  activity:known(guard==="activity-unknown"?activity:undefined,['process-count-bound','pid-disappeared','executable-unreadable','process-identity-changed','process-set-changed']),
  observation:known(guard==="observe-native"?observation:undefined,["source", "work", "activity", "payload", "validate-view", "returned"]),
  failure:known(guard==="observe-native"?failure:undefined,["NATIVE_CONNECTION_UNKNOWN", "NATIVE_DEADLINE", "NATIVE_DIRECTORY_IDENTITY", "NATIVE_FINALIZE_ANCHOR_ORIGINALS", "NATIVE_FINALIZE_LEDGER_REQUIRED", "NATIVE_FOREIGN_MAINTENANCE", "NATIVE_HOST_IDENTITY", "NATIVE_IO_UNKNOWN", "NATIVE_KERNEL_UNKNOWN", "NATIVE_LATE_EVENT", "NATIVE_METADATA", "NATIVE_PARENT_CHANGED", "NATIVE_PAYLOAD_CHECKSUM", "NATIVE_PROC_OWNER", "NATIVE_READ_CHANGED", "NATIVE_REFUSAL", "NATIVE_REGULAR_IDENTITY", "NATIVE_RELEASE_UNCERTAIN", "NATIVE_REMOVAL_PENDING_OR_RETAINED", "NATIVE_RESERVATION_ADDRESS", "NATIVE_RESERVATION_BINDING", "NATIVE_RESERVATION_CONSUMED", "NATIVE_RESERVATION_LOST", "NATIVE_RESERVATION_RELEASE_BINDING", "NATIVE_RESERVATION_TOKEN", "NATIVE_RETAINED_CHAIN", "NATIVE_RETAINED_HISTORY", "NATIVE_REVIEW_CHANGED", "NATIVE_SLOT_CHANGED", "NATIVE_SOURCE_CHANGED", "NATIVE_TIMER_UNKNOWN"]),

  parent:known(failure==="NATIVE_PARENT_CHANGED"?parent?.category:undefined,['proc-root','proc-pid','source-tree','test-home','home-ancestor','other']),
  mismatch:known(failure==="NATIVE_PARENT_CHANGED"?parent?.mismatch:undefined,['nlink-only','symlink-or-canonical','device-inode-owner-or-mode']),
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

 const oi=s.indexOf('const observe = (scope) => {',s.indexOf('const menuFile =',i)),oj=s.indexOf('const wait = (submit)',oi);
 assert(oi>j&&oj>oi);
 let observe=s.slice(oi,oj);
 for(const [pattern,kind] of [
   ['const source = sourceObservation();','source'],
   ['const workStat = maybeStat(work);','work'],
   ['const sampledActivity = activity(', 'activity'],
   ['const view = {','payload'],
   ['checkedLinuxModelView({','validate-view'],
   ['return view;','returned']
 ]){
   assert.equal(observe.split(pattern).length,2,pattern);
   observe=observe.replace(pattern,()=> 'globalThis.__hubFirstbootObservation='+JSON.stringify(kind)+'; '+pattern);
 }
 s=s.slice(0,oi)+observe+s.slice(oj);
 const observation='const observed = await backend.effects.observe(backend.scope);';
 edit(observation,'let observed; try { observed=await backend.effects.observe(backend.scope); } catch(error) { globalThis.__hubFirstbootFailure=error?.message; throw error; }');
 edit('for (const item of held) if (!sameInode(item.before, stat(item.logical)) || call("canonical-fd", () => fs.realpathSync(fdPath(item.fd))) !== item.logical) fail("NATIVE_PARENT_CHANGED");','for (const item of held) {\n                    const current = stat(item.logical), identical = sameInode(item.before,current);\n                    const canonical = identical && call("canonical-fd",()=>fs.realpathSync(fdPath(item.fd)))===item.logical;\n                    if (!canonical) {\n                        const category=item.logical==="/proc"?"proc-root":/^\\/proc\\/[0-9]+$/.test(item.logical)?"proc-pid":\n                            item.logical===plan.host.sourceRoot||item.logical.startsWith(plan.host.sourceRoot+"/")?"source-tree":item.logical===plan.host.home?"test-home":(item.logical==="/"||plan.host.home.startsWith(item.logical+"/"))?"home-ancestor":"other";\n                        const mismatch=identical?"symlink-or-canonical":\n                            ["dev","ino","uid","mode"].every(k=>item.before[k]===current[k])?"nlink-only":"device-inode-owner-or-mode";\n                        globalThis.__hubFirstbootParent={category,mismatch};\n                        fail("NATIVE_PARENT_CHANGED");\n                    }\n                }');
 assert.equal(s.split(anchor).length,2);
 return s.replace(anchor,()=>anchor.replace('\n\t\ttry {','\n\t\ttry { process.stdout.write("HUB_FIRSTBOOT "+JSON.stringify(('+status.toString()+')(custody,globalThis.__hubFirstbootGuard,globalThis.__hubFirstbootActivity,globalThis.__hubFirstbootObservation,globalThis.__hubFirstbootFailure,globalThis.__hubFirstbootParent))+"\\n"); } catch {}\n\t\ttry {'));
}
module.exports={status,project};
