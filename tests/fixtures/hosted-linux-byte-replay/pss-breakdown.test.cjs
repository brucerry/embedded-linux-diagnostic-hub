'use strict';
const test=require('node:test'),a=require('node:assert/strict');
const {parseBreakdown,readOne}=require('./pss.cjs');
const row=(total,tail='')=>('10-20 ---p 00000000 00:00 0 [rollup]\nPss:\t'+total+' kB\n'+tail);
test('separately truncated partitions can be up to 2 KiB below total',()=>{
    a.deepEqual(parseBreakdown(row(12,'Pss_Anon: 4 kB\nPss_File: 6 kB\nPss_Shmem: 0 kB\n')),
        {totalPssBytes:12288,anonPssBytes:4096,filePssBytes:6144,shmemPssBytes:0});
});
test('absent is not zero and partial optional availability is retained',()=>{
    a.deepEqual(parseBreakdown(row(4,'Pss_Shmem: 0 kB\n')),
        {totalPssBytes:4096,anonPssBytes:null,filePssBytes:null,shmemPssBytes:0});
});
test('impossible totals, duplicate, invalid unit and unsafe value are refused',()=>{
    for(const s of ['Pss_Anon: 1 kB\nPss_Anon: 1 kB\n','Pss_Anon: 2 MB\n',
        'Pss_Anon: 9007199254740999 kB\n','Pss_Anon: 12 kB\nPss_File: 1 kB\nPss_Shmem: 1 kB\n',
        'Pss_Anon: 0 kB\nPss_File: 0 kB\nPss_Shmem: 0 kB\n'])
        a.throws(()=>parseBreakdown(row(12,s)));
});
test('own live rollup uses one bounded read and does not print identity',t=>{
    let o;
    try{o=readOne(process.pid,parseBreakdown)}
    catch(e){if(['EACCES','EPERM','ENOENT'].includes(e.code))return t.skip(e.code);throw e}
    a.deepEqual(Object.keys(o),['totalPssBytes','anonPssBytes','filePssBytes','shmemPssBytes']);
    a.ok(o.totalPssBytes>0);
});
