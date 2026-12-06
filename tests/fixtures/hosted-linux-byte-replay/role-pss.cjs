'use strict';
function checkpointByRole(rows) {
  if (!Array.isArray(rows) || rows.length < 2 || rows.length > 64) throw Error("invalid sample size");
  const owners = new Set();
  const groups = {main:[],renderer:[],helpers:[]};
  const supported = new Set(["main","renderer","gpu","utility","zygote","sandbox-helper","pepper","pepper-broker","unclassified"]);
  const n = (x,min) => Number.isSafeInteger(x) && x >= min;
  for (const row of rows) {
    if (!row || !n(row.pid,2) || owners.has(row.pid) ||
        typeof row.start !== "string" || !/^[1-9][0-9]{0,29}$/.test(row.start) ||
        !Number.isFinite(row.creationTime) || row.creationTime <= 0 ||
        typeof row.primary !== "boolean" || !supported.has(row.role) ||
        !n(row.rssBytes,1) || (row.pssBytes !== null && !n(row.pssBytes,1))) throw Error("invalid owner");
    owners.add(row.pid);
    if (row.role === "main" && !row.primary) throw Error("unexpected extra main");
    if (row.primary && !["main","renderer"].includes(row.role)) throw Error("invalid primary role");
    const category = row.primary ? row.role : "helpers";
    groups[category].push({key:JSON.stringify([row.pid,row.start,row.creationTime,row.role]),rss:row.rssBytes,pss:row.pssBytes});
  }
  if (groups.main.length!==1 || groups.renderer.length!==1) throw Error("missing or repeated primary");
  function sum(rows,field) {
    return rows.reduce((total,row)=>{
      const next=total+row[field];
      if (!n(next,0)) throw Error("sum outside safe range");
      return next;
    },0);
  }
  return Object.keys(groups).reduce((acc,key)=>{
    const g=groups[key], observed=g.filter(row=>row.pss!==null).length;
    acc[key]={identities:g.map(row=>row.key).sort(),processes:g.length,observed,rssBytes:sum(g,"rss"),
      pssBytes:g.length>0&&observed===g.length?sum(g,"pss"):null};
    return acc;
  },{});
}
function compareRoleCheckpoints(baseline,final) {
  const output={scope:"electron-reported-app-processes",includesAllDescendants:false,fullMemoryQualification:false,roles:{}};
  for(const name of ["main","renderer","helpers"]) {
    const a=baseline[name], b=final[name];
    const stable=a.processes===b.processes&&a.identities.every((value,i)=>value===b.identities[i]);
    if(name!=="helpers"&&!stable)throw Error("primary owner changed");
    const comparable=stable&&a.pssBytes!==null&&b.pssBytes!==null;
    output.roles[name]={beforeProcesses:a.processes,afterProcesses:b.processes,beforePssObserved:a.observed,
      afterPssObserved:b.observed,stable,comparable,beforePssBytes:a.pssBytes,afterPssBytes:b.pssBytes,
      pssDeltaBytes:comparable?b.pssBytes-a.pssBytes:null};
  }
  return output;
}
module.exports={checkpointByRole,compareRoleCheckpoints};
