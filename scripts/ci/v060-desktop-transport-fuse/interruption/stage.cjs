'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const allowed=Object.freeze(['input','display','launch','runtime','fixture','capture','export','integrity','recovery','shutdown','receipt']);
function marker(file) {
    assert.equal(typeof file,'string');
    const open=fs.openSync(file,fs.constants.O_CREAT|fs.constants.O_EXCL|fs.constants.O_WRONLY|fs.constants.O_NOFOLLOW,0o600);
    fs.closeSync(open);
    let n=0;
    return stage=>{
        assert.equal(stage,allowed[n]);
        fs.appendFileSync(file,stage+'\n',{encoding:'ascii',flag:fs.constants.O_WRONLY|fs.constants.O_APPEND|fs.constants.O_NOFOLLOW});
        n++;
    };
}
module.exports={marker,allowed};
