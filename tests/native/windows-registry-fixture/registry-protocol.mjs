// Pure argument and terminal classifiers for one read-only packaged prerequisite invocation.
const RUN=/^[1-9][0-9]{0,20}$/;
export function fixtureArgs({pid,root,local,run}){
 if(!Number.isSafeInteger(pid)||pid<1||pid>0x7fffffff||typeof run!=='string'||!RUN.test(run)||
 typeof local!=='string'||typeof root!=='string'||root.length>1024||
 !/^[A-Za-z]:\\[^\\]/.test(root)||root.endsWith('\\')||/[\x00-\x1f\x7f"<>|?*/]/.test(root)||
 root.slice(2).includes(':')||root.slice(3).split('\\').some(x=>!x||/[. ]$/.test(x))||
 (local+'\\HubObservedSetup-'+run).toLowerCase()!==root.toLowerCase())throw Error('Registry fixture context refused.');
 return [String(pid),root];
}
export function parsePrerequisiteFixtureResult(packet){
 if(!packet||Object.getPrototypeOf(packet)!==Object.prototype||Reflect.ownKeys(packet).length!==2||
 !Object.hasOwn(packet,'status')||!Object.hasOwn(packet,'stdout')||
 !Object.hasOwn(Object.getOwnPropertyDescriptor(packet,'status'),'value')||
 !Object.hasOwn(Object.getOwnPropertyDescriptor(packet,'stdout'),'value'))throw Error('Registry prerequisite did not complete.');
 if(packet?.status===2&&(["arg-count","arg-pid","arg-root","arg-folder","arg-uuid","parent-open","pp-alive","pp-snapshot","pp-first","pp-relation","pp-enum","pp-image","pp-late","self-path","self-open","self-info","self-module","self-mapped","self-final","self-name","self-size","hkcu-open","anc1-open","anc2-open","anc3-open","anc4-open","anc5-open","anc1-link","anc2-link","anc3-link","anc4-link","anc5-link","parent-reopen","parent-alias","parent-link","close-hkcu","close-anc","parent-absent","parent-late","close-user","self-recheck","self-close","parent-close","ou-size-api","pu-size-api","ou-size-len","pu-size-len","ou-read-api","pu-read-api","ou-read-len","pu-read-len","oe-read-api","pe-read-api","oe-read-len","pe-read-len","ou-meta-len","pu-meta-len","ou-sid-range","pu-sid-range","ou-sid-valid","pu-sid-valid","ou-sid-size","pu-sid-size","own-token-open","par-token-open","sid-not-equal","own-elevated","par-elevated","own-token-close","par-token-close"]).includes(packet.stdout))throw Error('Registry prerequisite refused.');
 if(!packet||packet.status!==0||(packet.stdout!=='admit-present'&&packet.stdout!=='admit-missing'))throw Error('Registry prerequisite did not complete.');
 return packet.stdout;
}
