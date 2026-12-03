'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {homedir}=require('node:os');
const {createHash}=require('node:crypto');
const isId=id=>typeof id==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id);

function ownedLayout({ root, lane, profile, mode, displayedProfile }) {
    assert.notEqual(process.getuid(),0);
    assert.ok(mode==='normal'||mode==='forced');
    const scratch=path.dirname(root);
    assert.equal(path.dirname(scratch),homedir());
    assert.match(path.basename(scratch),/^\.hx\.[A-Za-z0-9]{8}$/);
    assert.match(path.basename(root),/^session\.[A-Za-z0-9]{8}$/);
    assert.equal(path.dirname(lane),root);
    assert.match(path.basename(lane),new RegExp('^'+mode+'\\.[A-Za-z0-9]{8}$'));
    assert.equal(profile,path.join(lane,'profile'));
    assert.equal(displayedProfile,profile);
    for(const p of [scratch,root,lane,profile]){
        const st=fs.lstatSync(p);
        assert.equal(fs.realpathSync(p),p);
        assert.ok(st.isDirectory()&&st.uid===process.getuid()&&(st.mode&0o777)===0o700);
    }
}

function exportHash(lane,output,id) {
    assert.equal(path.dirname(output),lane);
    assert.match(path.basename(output),/^capture-[1-6]\.json$/);
    const fd=fs.openSync(output,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
    try {
        const st=fs.fstatSync(fd);
        assert.ok(st.isFile()&&st.uid===process.getuid()&&st.size>0&&st.size<=96*1024*1024);
        const buf=Buffer.alloc(st.size+1);
        assert.equal(fs.readSync(fd,buf,0,buf.length,0),st.size);
        const data=buf.subarray(0,st.size);
        const [record,...extra]=JSON.parse(data).captures;
        assert.equal(extra.length,0);
        assert.equal(record.capture.header.id,id);
        assert.equal(record.capture.state,'complete');
        assert.equal(record.capture.shellClosed,true);
        return createHash('sha256').update(data).digest('hex');
    } finally { fs.closeSync(fd); }
}

async function clearOwnedCapture({ root,lane,profile,mode,app,results,expect,list,id,output, trace=()=>{} }) {
    trace('cleanup_profile');
    assert.ok(isId(id));
    const verifyProfile=async()=>ownedLayout({root,lane,profile,mode,
        displayedProfile:await app.evaluate(({app})=>app.getPath('userData'))});
    const checkCatalog=async()=>{
        const [capture,...extra]=await list();
        assert.equal(extra.length,0);
        assert.equal(capture?.header.id,id);
        assert.equal(capture.state,'complete');
        assert.equal(capture.shellClosed,true);
    };
    await verifyProfile();
    trace('cleanup_catalog');
    await checkCatalog();
    trace('cleanup_before_export');
    const before=exportHash(lane,output,id);
    trace('cleanup_selection');
    await results.getByRole('checkbox',{name:'Select console flow '+id,exact:true}).check({timeout:4000});
    trace('cleanup_open_confirmation');
    await results.getByRole('button',{name:'Clear selected console flows',exact:true}).click({timeout:4000});
    const confirm=results.getByRole('group',{name:'Confirm console capture deletion',exact:true});
    await expect(confirm).toContainText('1 selected console flows',{timeout:4000});
    await verifyProfile();
    await checkCatalog();
    trace('cleanup_confirm_click');
    await confirm.getByRole('button',{name:'Delete selected console flows',exact:true}).click({timeout:4000});
    trace('cleanup_ack');
    await expect(confirm).toHaveCount(0,{timeout:9000});
    await expect(results.getByText('Deleted 1 retained console flow.',{exact:true})).toBeVisible({timeout:9000});
    trace('cleanup_empty_catalog');
    assert.deepEqual(await list(),[]);
    await expect(results.locator('.console-result-card')).toHaveCount(0,{timeout:9000});
    trace('cleanup_after_export');
    assert.equal(exportHash(lane,output,id),before);
    return {removedId:id,retained:0,unchangedExportSHA256:before};
}
module.exports={ownedLayout,exportHash,clearOwnedCapture};
