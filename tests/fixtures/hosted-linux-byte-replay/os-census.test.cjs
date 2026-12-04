'use strict';
const test=require('node:test'),a=require('node:assert/strict');
const {census,compareToMetrics,observeSelected,describeTreeComparison,sampleTreeRss}=require('./os-census.cjs');
const {spawn}=require('node:child_process'),{once}=require('node:events');
const stat=(pid,ppid,start)=>pid+' (sample ) name) S '+ppid+' '+Array(17).fill(0).join(' ')+' '+start;
function mock(changed=false) {
    let reads=0;
    return {
        dirs:p=>p==='/proc/10/task'?['10','11']:[p.split('/')[2]],
        read:p=>{
            if(p==='/proc/10/stat') return stat(10,1,'1000');
            if(p==='/proc/20/stat') return stat(20,10,changed&&++reads>2?'9999':'2000');
            if(p==='/proc/30/stat') return stat(30,20,'3000');
            if(p==='/proc/10/task/11/children')return '20 ';
            if(p==='/proc/20/task/20/children')return '30 ';
            return '';
        }
    };
}
test('distinguishes app-only and OS-only, including threads that own child processes',async()=>{
    const rows=await compareToMetrics(10,async()=>[{pid:10,start:'1000'},{pid:20,start:'2000'},{pid:80,start:'8000'}],mock());
    a.deepEqual(rows.both,[10,20]);
    a.deepEqual(rows.onlyApp,[80]);
    a.deepEqual(rows.onlyTree,[30]);
    a.equal(rows.transientProcessesFullyObserved,false);
});
test('refuses a known PID with incompatible start ticks or an unstable tree',async()=>{
    await a.rejects(compareToMetrics(10,async()=>[{pid:10,start:'1000'},{pid:20,start:'4000'}],mock()),/lifetimes/);
    await a.rejects(compareToMetrics(10,async()=>[{pid:10,start:'1000'},{pid:20,start:'2000'}],mock(true)),/changed/);
});
test('detects an owned live child and grandchild with no command-line or global census',async t=>{
    const child=spawn(process.execPath,['-e',`
        const {spawn}=require('node:child_process');
        const p=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'});
        process.on('message',()=>p.kill('SIGTERM'));p.once('exit',()=>process.exit(0));
        process.send(p.pid);
    `],{stdio:['ignore','ignore','ignore','ipc']});
    const gone=once(child,'exit');
    t.after(async()=>{if(child.connected)child.send('close');await gone;});
    const [grand]=await once(child,'message');
    const r=observeSelected(child.pid,[grand]);
    a.equal(r.rows.find(p=>p.pid===grand).ppid,child.pid);
    a.equal(r.unlistedDescendantsChecked,false);
    if(require('node:fs').existsSync('/proc/'+child.pid+'/task/'+child.pid+'/children')){
        a.deepEqual(census(child.pid).map(p=>p.pid),[child.pid,grand].sort((l,r)=>l-r));
    } else {
        a.throws(()=>census(child.pid),e=>e.code==='ENOENT');
    }
});

test('known-root fallback rejects selected processes outside the declared root',()=>{
    const io=mock();
    a.throws(()=>observeSelected(20,[10],io),/not in the rooted tree/);
});

test('reports category counts rather than PIDs, paths or command lines',async()=>{
    const r=await describeTreeComparison(10,async()=>[
        {pid:10,start:'1000',role:'main'},
        {pid:20,start:'2000',role:'renderer'},
        {pid:80,start:'8000',role:'utility'},
    ],mock(),()=>'/owner-test/chrome_crashpad_handler',(pid,start)=>({start,rssBytes:pid*4096}));
    a.deepEqual([r.sharedCount,r.osOnlyCount,r.appOnlyCount],[2,1,1]);
    a.deepEqual(r.osOnlyClasses,{crashpad:1});
    a.deepEqual(r.appOnlyRoles,{utility:1});
    a.equal(r.transientProcessesFullyObserved,false);
    a.equal(JSON.stringify(r).includes('owner-test'),false);
});

test('restricted executable metadata remains counted but unclassified',async()=>{
    const r=await describeTreeComparison(10,async()=>[
        {pid:10,start:'1000',role:'main'},{pid:20,start:'2000',role:'renderer'},
    ],mock(),()=>{throw Object.assign(Error('restricted'),{code:'EACCES'});},(pid,start)=>({start,rssBytes:pid*4096}));
    a.deepEqual(r.osOnlyClasses,{unreadable:1});
    a.equal(r.osOnlyCount,1);
});

test('includes OS-only RSS, rejects stale identity and does not call it unique physical memory',()=>{
    const rows=census(10,mock());
    const sample=(pid,start)=>({start,rssBytes:pid*4096});
    const result=sampleTreeRss(rows,[30],sample);
    a.deepEqual([result.sharedRssBytes,result.osOnlyRssBytes,result.rootedTreeRssBytes],
        [30*4096,30*4096,60*4096]);
    a.equal(result.sharedPagesMayBeCountedMoreThanOnce,true);
    a.equal(sampleTreeRss(rows,[],sample).osOnlyRssBytes,0);
    a.throws(()=>sampleTreeRss(rows,[99],sample));
    a.throws(()=>sampleTreeRss(rows,[30],(pid,start)=>sample(pid,pid===30?'9900':start)));
    a.throws(()=>sampleTreeRss(rows,[30],(pid,start)=>({start,rssBytes:0})));
});

test('PSS observes the same admitted RSS tree without leaking partial or out-of-tree values',async()=>{
    const measured=ids=>async()=>ids.map(pid=>({pid,start:String(pid*100),role:'worker'}));
    const {sample}=require('./pss.cjs');
    const captured=[],rss=(pid,start)=>({start,rssBytes:pid*4096});
    const r=await describeTreeComparison(10,measured([10,20,80]),mock(),()=>'/test/electron',rss,
        (rows,inspect)=>sample(rows,inspect,pid=>{captured.push(pid);return pid*1024;}));
    a.deepEqual(captured,[10,20,30]);
    a.deepEqual(r.pss,{kind:'observed',totalPssBytes:61440,count:3});
    a.equal(r.appOnlyCount,1);
    const no=await describeTreeComparison(10,measured([10,20]),mock(),()=>'/test/electron',rss,
        (rows,inspect)=>sample(rows,inspect,pid=>{
            if(pid===30)throw Object.assign(Error(),{code:'EACCES'});
            return 1024;
        }));
    a.deepEqual(no.pss,{kind:'unavailable',totalPssBytes:null,count:3});
    a.ok(no.rss.rootedTreeRssBytes>0);
});
