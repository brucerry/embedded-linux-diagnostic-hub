'use strict';
const a=require('node:assert/strict'),fs=require('node:fs'),{ASAR}=require('./gui.cjs');
const {WARMUP_MS,MEASURED_MS,MIN_CYCLES,MAX_MS}=require('./native-family-timing.cjs');
const {read}=require('./settled-summary.cjs');
function project(g,exit,artifact,roleSmoke=false,roleEarly=false){
    a.ok(!roleSmoke||!roleEarly);
    a.match(artifact,/^[0-9a-f]{64}$/);
    a.equal(g.kind,'same-job-appimage-gui');
    a.equal(g.artifactSHA256,artifact);a.equal(g.asarSHA256,ASAR);
    a.ok(['fuse','fuse.Diagnostic-Hub-linux-x64.AppImage'].includes(g.filesystem));
    for(const k of ['normalExit','mountReleased','chromiumSandboxEnabled'])a.equal(g[k],true);
    for(const k of ['releaseAcceptance','fullMemoryQualification'])a.equal(g[k],false);
    a.equal(exit.driverExit,0);a.equal(exit.noOwnedChildren,true);a.equal(exit.releaseAcceptance,false);
    const {before,after}=g.timedAdmission??{};
    a.ok(before && after, 'missing timed workload identity');
    a.deepEqual(after,before,'timed workload identity changed');
    a.equal(before.packageSha256,artifact);
    a.equal(before.asarSha256,ASAR);
    a.equal(before.mountType,g.filesystem);
    a.match(before.executableSha256,/^[0-9a-f]{64}$/);
    a.match(before.startTick,/^[1-9][0-9]*$/);
    a.ok(Number.isSafeInteger(before.pid)&&before.pid>1);
    a.ok(Number.isSafeInteger(before.rendererPid)&&before.rendererPid>1&&before.rendererPid!==before.pid);
    const v=g.nativeFamilyDiagnostic;
    a.equal(v.kind,roleSmoke?'packaged-native-export-role-smoke':roleEarly?'packaged-native-export-role-early':'packaged-native-export-family-timing');a.equal(v.primaryIdentitiesStable,true);
    a.equal(v.sandboxOwnership,'rooted-process-observation-only');
    for(const k of ['reviewedLimitsApplied','allRequiredCases','fullMemoryQualification','coverageCredit'])a.equal(v[k],false);
    const {warmupMs,warmupCycles,measuredMs,cycles}=v;
    a.ok([warmupMs,warmupCycles,measuredMs,cycles].every(Number.isSafeInteger));
    if(roleSmoke)a.ok(warmupCycles===1&&cycles===3);
    else if(roleEarly)a.ok(warmupCycles===25&&cycles===40&&warmupMs>=WARMUP_MS&&measuredMs>=480000);
    else a.ok(warmupMs>=WARMUP_MS&&warmupCycles>=1&&measuredMs>=MEASURED_MS&&cycles>=MIN_CYCLES);
    a.ok(warmupMs+measuredMs<=MAX_MS&&warmupCycles+cycles<=252);
    a.ok(warmupMs>=warmupCycles*12000&&measuredMs>=cycles*12000);
    const points=[0];for(let i=roleSmoke?1:10;i<cycles;i+=roleSmoke?1:10)points.push(i);points.push(cycles);
    a.deepEqual(v.rows.map(x=>x.cycle),points);
    const byte=n=>Number.isSafeInteger(n)&&n>0&&n%1024===0;
    let prev=-1;
    for(const row of v.rows){
        a.ok(Number.isSafeInteger(row.tMs)&&row.tMs>=warmupMs&&row.tMs<=warmupMs+measuredMs+1&&row.tMs>prev);
        prev=row.tMs;
        for(const n of [row.sharedCount,row.appOnlyCount,row.osOnlyCount]) a.ok(Number.isInteger(n)&&n>=0&&n<=64);
        a.ok(row.sharedCount>=2&&row.sharedCount+row.osOnlyCount<=64);
        a.ok(byte(row.rootedRssBytes)&&(row.rootedPssBytes===null||byte(row.rootedPssBytes)));
    }
    const pssSamples=v.rows.filter(x=>x.rootedPssBytes!==null).length;
    const measurements=v.rows.map(x=>[x.cycle,x.tMs,x.rootedRssBytes,pssSamples===points.length?x.rootedPssBytes:null,
        x.sharedCount,x.osOnlyCount,x.appOnlyCount]);
    const roleSamples=((roleSmoke||roleEarly)?v.rows:[v.rows[0],v.rows.find(x=>x.cycle===40),v.rows.at(-1)]).map(row=>{
        if(!row || row.pssByRole===null || row.pssByRole===undefined)return null;
        const fixed=['main','renderer','electron-helper','os-only'];
        const group=row.pssByRole;
        a.deepEqual(Object.keys(group).sort(),[...fixed].sort());
        let roleTotal=0,roleCount=0;
        const entries=fixed.map(role=>{
            const g=group[role];
            if(g===null){a.ok(role!=='main'&&role!=='renderer');return null;}
            a.deepEqual(Object.keys(g).sort(),['anonPssBytes','count','filePssBytes','shmemPssBytes','totalPssBytes']);
            a.ok(Number.isInteger(g.count)&&g.count>0&&g.count<=64);
            if(role==='main'||role==='renderer')a.equal(g.count,1);
            a.ok(byte(g.totalPssBytes));
            roleCount+=g.count;roleTotal+=g.totalPssBytes;
            return [g.count,g.totalPssBytes,...['anonPssBytes','filePssBytes','shmemPssBytes'].map(k=>{
                a.ok(g[k]===null||(Number.isSafeInteger(g[k])&&g[k]>=0&&g[k]%1024===0&&g[k]<=g.totalPssBytes));
                return g[k];
            })];
        });
        a.equal(roleTotal,row.rootedPssBytes);a.equal(roleCount,row.sharedCount+row.osOnlyCount);
        a.equal(group['os-only']?.count??0,row.osOnlyCount);
        return [row.cycle,...entries];
    });
    if(roleSmoke||roleEarly)a.ok(roleSamples.every(Boolean),'complete role samples required in smoke');
    return {schema:1,kind:roleSmoke?'hub-linux-native-export-role-smoke':roleEarly?'hub-linux-native-export-role-early':'hub-linux-native-export-family',appImageSha:artifact,asarSha:ASAR,warmupMs,warmupCycles,measuredMs,cycles,pssSamples,
        measurements,roleSamples,livePackageIdentity:true,independentNoChildren:true,allRequiredCases:false,reviewedLimitsApplied:false,fullMemoryQualification:false};
}
function publish(r){
    const m=n=>(n/1048576).toFixed(1),raw=JSON.stringify(r);
    a.ok(Buffer.byteLength(raw)<=4096&&!/[%\r\n]/.test(raw));
    const text=[r.kind==='hub-linux-native-export-role-smoke'?'## Linux native export role smoke':'## Linux native export family timing','',
        `Warmup: ${r.warmupMs} ms; measured: ${r.measuredMs} ms; measured cycles: ${r.cycles}.`,
        'This is an exact packaged, normal-GC, synthetic-capture export-family diagnostic, not full qualification or a memory limit.',
        'RSS sums can count shared pages more than once. PSS is reported only if the whole rooted process tree was readable at every sample.',
        'Same live package identity, independent driver/child closure and FUSE unmount were required.','',
        '| Cycle | Rooted RSS (MiB) | Rooted PSS (MiB) |','|---:|---:|---:|',
        ...r.measurements.map(r=>`| ${r[0]} | ${m(r[2])} | ${r[3]===null?'unavailable':m(r[3])} |`),''].join('\n');
    return {text,notice:'::notice title='+r.kind+'::'+raw};
}
if(require.main===module){
    const [gui,exit,sha,mode,...extra]=process.argv.slice(2);
    a.ok(!extra.length&&(mode===undefined||mode==='--role-smoke'));
    const out=publish(project(read(gui),read(exit),sha,mode==='--role-smoke'));
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,out.text+'\n');console.log(out.notice);
}
module.exports={project,publish};
