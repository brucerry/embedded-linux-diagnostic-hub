'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {allowed}=require('./stage.cjs');
const [mode,file]=process.argv.slice(2);
assert.ok(['normal','forced'].includes(mode));
let seen=[];
try {
    const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
    try {
        const st=fs.fstatSync(fd);
        assert.ok(st.isFile()&&st.size<=512&&st.uid===process.getuid());
        const raw=fs.readFileSync(fd,'ascii');
        if(raw) {
            assert.ok(raw.endsWith('\n'));
            seen=raw.slice(0,-1).split('\n');
            assert.deepEqual(seen,allowed.slice(0,seen.length));
        }
    } finally {fs.closeSync(fd);}
} catch(e) { if(e.code!=='ENOENT')throw e; }
console.log(JSON.stringify({mode,lastStageEntered:seen.at(-1)??null,stageCount:seen.length,releaseAcceptance:false}));
