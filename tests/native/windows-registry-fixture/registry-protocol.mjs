// Pure argument and terminal classifiers for one read-only packaged token invocation.
const RUN=/^[1-9][0-9]{0,20}$/;
export function fixtureArgs({pid,root,local,run}){
 if(!Number.isSafeInteger(pid)||pid<1||pid>0x7fffffff||typeof run!=='string'||!RUN.test(run)||
 typeof local!=='string'||typeof root!=='string'||root.length>1024||
 !/^[A-Za-z]:\\[^\\]/.test(root)||root.endsWith('\\')||/[\x00-\x1f\x7f"<>|?*/]/.test(root)||
 root.slice(2).includes(':')||root.slice(3).split('\\').some(x=>!x||/[. ]$/.test(x))||
 (local+'\\HubObservedSetup-'+run).toLowerCase()!==root.toLowerCase())throw Error('Registry fixture context refused.');
 return [String(pid),root];
}
export function parseTokenAdmissionFixtureResult(packet){
 if(!packet||Object.getPrototypeOf(packet)!==Object.prototype||Reflect.ownKeys(packet).length!==2||
 !Object.hasOwn(packet,'status')||!Object.hasOwn(packet,'stdout')||
 !Object.hasOwn(Object.getOwnPropertyDescriptor(packet,'status'),'value')||
 !Object.hasOwn(Object.getOwnPropertyDescriptor(packet,'stdout'),'value'))throw Error('Registry prerequisite did not complete.');
 if(packet?.status===2&&(["self-info","self-module","self-mapped","self-final","self-name","self-size","ou-size-api","pu-size-api","ou-size-len","pu-size-len","ou-read-api","pu-read-api","ou-read-len","pu-read-len","oe-size-api-f0","oe-size-api-f1","oe-size-api-fe","oe-size-api-fl","oe-size-len-f0","oe-size-len-f1","oe-size-len-fe","oe-size-len-fl","pe-size-api-f0","pe-size-api-f1","pe-size-api-fe","pe-size-api-fl","pe-size-len-f0","pe-size-len-f1","pe-size-len-fe","pe-size-len-fl","oe-read-api","pe-read-api","oe-read-len","pe-read-len","ou-meta-len","pu-meta-len","ou-sid-range","pu-sid-range","ou-sid-valid","pu-sid-valid","ou-sid-size","pu-sid-size","own-token-open","par-token-open","oe-meta-len","pe-meta-len","sid-not-equal","own-elevated","par-elevated","own-token-close","par-token-close","pp-alive","pp-snapshot","pp-first","pp-relation","pp-enum","pp-image","pp-late","arg-count","arg-pid","arg-root","arg-folder","arg-uuid","parent-open","self-path","self-open","parent-late","self-recheck","self-close","parent-close"]).includes(packet.stdout))throw Error('Registry prerequisite refused.');
 if(!packet||packet.status!==0||packet.stdout!=='token-admitted')throw Error('Registry prerequisite did not complete.');
 return packet.stdout;
}
