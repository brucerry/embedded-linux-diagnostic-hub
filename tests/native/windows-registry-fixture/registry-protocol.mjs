// Pure argument and terminal classifiers for one rollback-only diagnostic invocation.
const RUN=/^[1-9][0-9]{0,20}$/;
export function fixtureArgs({pid,root,local,run}){
 if(!Number.isSafeInteger(pid)||pid<1||pid>0x7fffffff||typeof run!=='string'||!RUN.test(run)||
 typeof local!=='string'||typeof root!=='string'||root.length>1024||
 !/^[A-Za-z]:\\[^\\]/.test(root)||root.endsWith('\\')||/[\x00-\x1f\x7f"<>|?*/]/.test(root)||
 root.slice(2).includes(':')||root.slice(3).split('\\').some(x=>!x||/[. ]$/.test(x))||
 (local+'\\HubObservedSetup-'+run).toLowerCase()!==root.toLowerCase())throw Error('Registry fixture context refused.');
 return [String(pid),root];
}
export function parseRollbackFixtureResult(packet){
 if(!packet||Object.getPrototypeOf(packet)!==Object.prototype||Reflect.ownKeys(packet).length!==2||
 !Object.hasOwn(packet,'status')||!Object.hasOwn(packet,'stdout')||
 !Object.hasOwn(Object.getOwnPropertyDescriptor(packet,'status'),'value')||
 !Object.hasOwn(Object.getOwnPropertyDescriptor(packet,'stdout'),'value'))throw Error('Registry rollback fixture did not complete.');
 if(packet?.status===2&&(["ou-size-api","pu-size-api","ou-size-len","pu-size-len","ou-read-api","pu-read-api","ou-read-len","pu-read-len","oe-read-api","pe-read-api","oe-read-len","pe-read-len","ou-meta-len","pu-meta-len","ou-sid-range","pu-sid-range","ou-sid-valid","pu-sid-valid","ou-sid-size","pu-sid-size","own-token-open","par-token-open","sid-not-equal","own-elevated","par-elevated","own-token-close","par-token-close","pp-alive","pp-snapshot","pp-first","pp-relation","pp-enum","pp-image","pp-late"]).includes(packet.stdout))throw Error('Registry fixture token or caller admission refused.');
 if(packet?.status===2&&packet.stdout==='read-refused')throw Error('Registry fixture ordinary read refused.');
 if(packet?.status===2&&packet.stdout==='txn-refused')throw Error('Registry fixture ordinary read passed; transaction refused.');
 if(packet?.status===3&&packet.stdout==='uncertain')throw Error('Registry fixture transaction closure unverified.');
 if(!packet||packet.status!==0||(packet.stdout!=='rolled-back'&&packet.stdout!=='parent-rollback'))throw Error('Registry rollback fixture did not complete.');
 return packet.stdout;
}
