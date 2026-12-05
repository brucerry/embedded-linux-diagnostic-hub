'use strict';
const a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const pidPattern=/^[1-9][0-9]*$/;
function parseStat(text,pid) {
    const end=text.lastIndexOf(') ');
    a.ok(text.startsWith(pid+' (')&&end>0&&text.length<=8192);
    const f=text.slice(end+2).trim().split(/\s+/);
    a.ok(f.length>=20&&/^[A-Z]$/i.test(f[0])&&/^(0|[1-9][0-9]*)$/.test(f[1])&&pidPattern.test(f[19]));
    const ppid=Number(f[1]);
    a.ok(Number.isSafeInteger(ppid));
    return {pid,ppid,start:f[19],terminal:['Z','X','x'].includes(f[0])};
}
const host={read:p=>fs.readFileSync(p,'utf8'),dirs:p=>fs.readdirSync(p)};
function census(root,io=host) {
    a.ok(Number.isSafeInteger(root)&&root>1);
    const rows=[],seen=new Set();
    let scannedThreads=0;
    function walk(pid,parent,depth) {
        a.ok(Number.isSafeInteger(pid)&&pid>1&&!seen.has(pid)&&depth<=12&&rows.length<64);
        seen.add(pid);
        const base='/proc/'+pid, self=parseStat(io.read(base+'/stat'),pid);
        if(parent!==null) a.equal(self.ppid,parent,'Descendant parent changed during census');
        rows.push(self);
        const tasks=io.dirs(base+'/task');
        a.ok(tasks.length>=1&&tasks.includes(String(pid))&&new Set(tasks).size===tasks.length);
        const descendants=new Set();
        for(const tid of tasks) {
            a.ok(pidPattern.test(tid)&&++scannedThreads<=1500);
            const childText=io.read(base+'/task/'+tid+'/children');
            a.ok(childText.length<=2048&&/^([0-9]+\s+)*[0-9]*\s*$/.test(childText));
            for(const child of childText.trim().split(/\s+/).filter(Boolean)) {
                a.ok(pidPattern.test(child)&&!descendants.has(Number(child)));
                descendants.add(Number(child));
            }
        }
        for(const child of descendants) walk(child,pid,depth+1);
        a.deepEqual(parseStat(io.read(base+'/stat'),pid),self,'Process lifetime changed during census');
    }
    walk(root,null,0);
    return rows.sort((l,r)=>l.pid-r.pid);
}
async function compareToMetrics(root,appRead,io=host) {
    const before=census(root,io);
    const reported=await appRead();
    a.ok(Array.isArray(reported)&&reported.length>=2&&reported.length<=64);
    const after=census(root,io);
    a.deepEqual(after,before,'Descendant census changed across app observation');
    a.ok(reported.every(p=>Number.isSafeInteger(p.pid)&&p.pid>1&&pidPattern.test(p.start)));
    const r=new Map(reported.map(p=>[p.pid,p.start])), tree=new Map(before.map(p=>[p.pid,p.start]));
    a.ok(r.size===reported.length&&r.get(root)===tree.get(root));
    const both=[],onlyApp=[],onlyTree=[];
    for(const [pid,start] of r) {
        if(tree.has(pid)) {a.equal(tree.get(pid),start,'Electron and OS report different lifetimes');both.push(pid);}
        else onlyApp.push(pid);
    }
    for(const [pid] of tree) if(!r.has(pid)) onlyTree.push(pid);
    return {both,onlyApp,onlyTree,verifiedTree:after,scope:'stable-owned-main-process-tree-at-two-observations',
        transientProcessesFullyObserved:false,outsideRootNotQualified:true,fullMemoryQualification:false};
}
function observeSelected(root,selected,io=host) {
    a.ok(Number.isSafeInteger(root)&&root>1&&Array.isArray(selected)&&selected.length<=63);
    a.ok(selected.every(p=>Number.isSafeInteger(p)&&p>1&&p!==root));
    const ids=[root,...selected];
    a.equal(new Set(ids).size,ids.length);
    const get=()=>ids.map(pid=>parseStat(io.read('/proc/'+pid+'/stat'),pid));
    const rows=get(), pairs=new Map(rows.map(row=>[row.pid,row]));
    for(const id of selected) {
        let node=id;const seen=new Set();
        while(node!==root) {
            a.ok(!seen.has(node)&&pairs.has(node),'Selected process not in the rooted tree');
            seen.add(node);node=pairs.get(node).ppid;
        }
    }
    a.deepEqual(get(),rows,'Selected process identity changed');
    return {rows,scope:'operator-selected-pid-ancestry-only',unlistedDescendantsChecked:false};
}
async function describeTreeComparison(main,observation,io=host,
    readExe=pid=>fs.readlinkSync('/proc/'+pid+'/exe'),sample,pssSample,primary) {
    let byPid=new Map();
    const result=await compareToMetrics(main,async()=>{
        const reported=await observation();
        byPid=new Map(reported.map(r=>[r.pid,r.role]));
        return reported;
    },io);
    const rootlessLabels={};
    for(const pid of result.onlyApp) {
        const key=byPid.get(pid);
        a.ok(/^[a-z][a-z-]{0,30}$/.test(key??''));
        rootlessLabels[key]=(rootlessLabels[key]??0)+1;
    }
    const osOnlyClasses={};
    const checked=census(main,io);
    a.deepEqual(checked,result.verifiedTree,'Process tree changed before executable classification');
    for(const pid of result.onlyTree) {
        const row=checked.find(x=>x.pid===pid);
        a.ok(row&&!row.terminal,'Previously seen OS-only process disappeared');
        let exe=null;
        try {exe=path.basename(readExe(pid));}
        catch(e) {if(!['EACCES','EPERM'].includes(e.code)) throw e;}
        a.deepEqual(parseStat(io.read('/proc/'+pid+'/stat'),pid),row,
            'OS-only process changed while classifying executable');
        const category=exe===null?'unreadable':exe==='chrome_crashpad_handler'?'crashpad':
            ['diagnostic-hub','Diagnostic Hub','electron'].includes(exe)?'hub-executable':'unclassified';
        osOnlyClasses[category]=(osOnlyClasses[category]??0)+1;
    }
    const rss=sampleTreeRss(checked,result.onlyTree,sample);
    const inspect=pid=>parseStat(io.read('/proc/'+pid+'/stat'),pid);
    let pss;
    if(primary){
        a.ok(!pssSample && primary.main===main && result.both.includes(primary.renderer) && primary.renderer!==main);
        const osOnly=new Set(result.onlyTree);
        const roleByPid=new Map(checked.map(({pid})=>[pid,pid===main?'main':pid===primary.renderer?'renderer':
            osOnly.has(pid)?'os-only':'electron-helper']));
        const byRole=require('./role-pss.cjs').sampleByRole(checked,roleByPid,inspect);
        const total=byRole===null?null:Object.values(byRole).reduce((n,r)=>n+(r?.totalPssBytes??0),0);
        a.ok(total===null||Number.isSafeInteger(total));
        pss={kind:byRole===null?'unavailable':'observed',totalPssBytes:total,count:checked.length,byRole};
    } else pss=pssSample?pssSample(checked,inspect):undefined;
    a.deepEqual(census(main,io),checked,'Process tree changed across rooted memory observation');
    return {rss,pss,scope:result.scope,sharedCount:result.both.length,appOnlyCount:result.onlyApp.length,
        osOnlyCount:result.onlyTree.length,appOnlyRoles:rootlessLabels,osOnlyClasses,
        transientProcessesFullyObserved:false,fullMemoryQualification:false};
}
function sampleTreeRss(rows,osOnly,sample=require('./memory-pilot.cjs').procSample) {
    a.ok(rows.length>=2&&rows.length<=64);
    const pids=new Set(rows.map(r=>r.pid)), only=new Set(osOnly);
    a.equal(pids.size,rows.length);
    a.equal(only.size,osOnly.length);
    a.ok(osOnly.every(pid=>pids.has(pid)));
    let sharedRssBytes=0,osOnlyRssBytes=0;
    for(const row of rows) {
        a.equal(row.terminal,false);
        const observed=sample(row.pid,row.start);
        a.equal(observed.start,row.start);
        a.ok(Number.isSafeInteger(observed.rssBytes)&&observed.rssBytes>0);
        if(only.has(row.pid)) osOnlyRssBytes+=observed.rssBytes;
        else sharedRssBytes+=observed.rssBytes;
        a.ok(Number.isSafeInteger(sharedRssBytes+osOnlyRssBytes));
    }
    return {sharedRssBytes,osOnlyRssBytes,
        rootedTreeRssBytes:sharedRssBytes+osOnlyRssBytes,
        sharedPagesMayBeCountedMoreThanOnce:true};
}
module.exports={census,compareToMetrics,parseStat,observeSelected,describeTreeComparison,sampleTreeRss};
