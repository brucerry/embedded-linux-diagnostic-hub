'use strict';
const a=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {randomBytes,createHash}=require('node:crypto');
const {execFile}=require('node:child_process');
const {promisify}=require('node:util');
const run=promisify(execFile);
const {openPeer}=require('./console-cancel-peer.cjs');
const {prepare}=require('./console-cancel-prepare.cjs');
const {drive}=require('./console-cancel-cutoff.cjs');
const {verifyRetained}=require('./console-cancel-retained.cjs');
function readOwned(file) {
    const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
    try {
        const before=fs.fstatSync(fd);
        a.ok(before.isFile()&&before.uid===process.getuid()&&before.nlink===1&&before.size>0&&before.size<=256*1024);
        const bytes=Buffer.alloc(before.size);
        let n=0;
        while(n<bytes.length){const k=fs.readSync(fd,bytes,n,bytes.length-n,n);a.ok(k>0);n+=k;}
        const after=fs.fstatSync(fd);
        a.deepEqual([after.size,after.mtimeMs,after.ctimeMs],[n,before.mtimeMs,before.ctimeMs]);
        return bytes;
    }finally{fs.closeSync(fd);}
}
async function runArm({page,expect,identity,work,env,root,arm,mark}) {
    a.equal(new URL(page.url()).protocol,'app:');
    a.ok(['control','cancel'].includes(arm));
    a.equal(fs.realpathSync(work),work);
    const state=fs.lstatSync(work);a.ok(state.isDirectory()&&state.uid===process.getuid()&&(state.mode&0o777)===0o700);
    mark('peer-listen');
    const peer=await openPeer(require(path.join(root,'node_modules/ssh2')),{nativeUi:true});
    try{
        const flow=await prepare(page,expect,peer,mark);
        mark('automation-arm');
        peer.arm();
        await flow.getByRole('button',{name:'Run once',exact:true}).click();
        const timing=await drive(page,expect,peer,arm,mark);
        mark('retained-card');
        const section=flow.getByRole('region',{name:'Stored SSH console results',exact:true});
        await expect(section.locator('.console-result-card')).toHaveCount(1);
        const output=path.join(work,'capture-1.json');
        a.ok(!fs.existsSync(output));
        mark('save-request');
        await section.getByRole('button',{name:'Export console evidence',exact:true}).click();
        await run('/usr/bin/python3',['-IB',path.join(__dirname,'display-guard.py'),'--check-only'],
            {env,timeout:7000,maxBuffer:8192});
        await run('/usr/bin/python3',['-IB',path.join(__dirname,'save-dialog.py'),String(identity.mainPid),output,'save','console'],
            {env:{...env,HUB_TEST_WORK:path.dirname(work),HUB_ROUNDTRIP_ROOT:path.dirname(work)},timeout:12000,maxBuffer:8192});
        await expect(section.getByText('Export saved.',{exact:true})).toBeVisible({timeout:15000});
        mark('retained-projection');
        const bytes=readOwned(output);
        const retained=verifyRetained(JSON.parse(bytes),arm,'127.0.0.1:'+peer.port);
        const final=peer.events();
        a.deepEqual(final.map(e=>e.name),timing.serverEvents);
        return {arm,session:randomBytes(16).toString('hex'),...timing,...retained,reportSHA:createHash('sha256').update(bytes).digest('hex')};
    }finally{await peer.close();}
}
module.exports={runArm,readOwned};
