'use strict';
function parsePss(s) {
    if (typeof s!=='string'||s.length>65536) throw Error('invalid smaps_rollup size');
    const rows=s.split('\n').filter(l=>l.startsWith('Pss:'));
    if(rows.length!==1) throw Error('ambiguous proportional memory');
    const n=/^Pss:[ \t]+([0-9]+)[ \t]+kB[ \t]*$/.exec(rows[0]);
    const bytes=n?Number(n[1])*1024:NaN;
    if(!Number.isSafeInteger(bytes)||bytes<1) throw Error('invalid proportional memory');
    return bytes;
}
function aggregate(rows) {
    if(!Array.isArray(rows)||rows.length<2||rows.length>64) throw Error('invalid process coverage');
    const seen=new Set();
    for(const r of rows) {
        if(!Number.isSafeInteger(r.pid)||r.pid<2||seen.has(r.pid)||
            !/^[1-9][0-9]*$/.test(r.start)||!Number.isSafeInteger(r.rssBytes)||r.rssBytes<1||
            !(r.pssBytes===null||(Number.isSafeInteger(r.pssBytes)&&r.pssBytes>0)))
            throw Error('invalid owner sample');
        seen.add(r.pid);
    }
    const observed=rows.filter(r=>r.pssBytes!==null);
    const count=observed.length;
    const sum=(a,k)=>a.reduce((total,r)=>{const n=total+r[k];if(!Number.isSafeInteger(n))throw Error('memory sum overflow');return n;},0);
    return {rssBytes:sum(rows,'rssBytes'),pssBytes:count===rows.length?sum(observed,'pssBytes'):null,
            pssObserved:count,processCount:rows.length,scope:'electron-reported-app-processes'};
}
module.exports={parsePss,aggregate};
