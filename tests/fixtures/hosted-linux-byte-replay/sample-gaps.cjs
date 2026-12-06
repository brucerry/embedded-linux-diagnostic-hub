'use strict';
const a=require('node:assert/strict');
module.exports=(rows,windows)=>{
    const phases=['capture','export','cleanup','settle'];
    a.deepEqual(windows.map(x=>x.phase),phases);
    a.ok(rows.length>=8&&rows.length<=1000);
    rows.forEach((r,i)=>a.ok(phases.includes(r.phase)&&Number.isFinite(r.at)&&(!i||r.at>=rows[i-1].at)));
    const result={};
    for(const [i,w] of windows.entries()){
        a.ok(Number.isFinite(w.start)&&Number.isFinite(w.end)&&w.end>w.start&&(!i||w.start===windows[i-1].end));
        const times=rows.filter(x=>x.phase===w.phase&&x.at>=w.start&&x.at<=w.end).map(x=>x.at);
        a.ok(times.length>=1,'missing samples in '+w.phase);
        const points=[w.start,...times,w.end];
        const maxGapMs=Math.ceil(Math.max(...points.slice(1).map((v,j)=>v-points[j])));
        a.ok(maxGapMs<=750,'sample gap '+maxGapMs+' ms in '+w.phase);
        result[w.phase]={maxGapMs,samples:times.length};
    }
    return result;
};
