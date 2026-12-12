import assert from 'node:assert/strict';
const needed=['qualification-harness','electron-main','electron-renderer'];
export function validateDiagnosticSnapshots(items,scope='paired'){
    assert.ok(['paired','ordinary','composed-quota'].includes(scope));
    assert.equal(items.length,{paired:3,ordinary:7,'composed-quota':2}[scope]);
    const identity=new Map();
    let last=-1, owner;
    const snapshots=[];
    for(const [i,s] of items.entries()){
        assert.equal(s.ordinal,i);
        assert.ok(Number.isFinite(s.ms)&&s.ms>=0&&s.ms>last);
        last=s.ms;
        assert.ok(Array.isArray(s.rows)&&s.rows.length>=3&&s.rows.length<=64);
        const observed=new Map(), sameMoment=new Set();
        for(const d of s.rows){
            assert.ok(Number.isSafeInteger(d.pid)&&d.pid>1&&typeof d.created==='string'&&
                d.created.length>0&&d.created.length<=96&&typeof d.role==='string'&&
                d.role.length>0&&d.role.length<=48&&['running','terminated'].includes(d.state));
            const id=d.pid+'/'+d.created;
            assert.ok(!sameMoment.has(id),'duplicate process identity');
            sameMoment.add(id);
            if(identity.has(id))assert.equal(identity.get(id),d.role,'process role changed');
            else identity.set(id,d.role);
            if(d.state!=='running'||!needed.includes(d.role))continue;
            assert.ok(Number.isSafeInteger(d.rssBytes)&&d.rssBytes>0,'required RSS not observed');
            assert.ok(!observed.has(d.role),'duplicate required role');
            observed.set(d.role,id);
        }
        assert.ok(needed.every(k=>observed.has(k)),'missing required live role');
        if(i===0)owner=observed.get('electron-main');
        else assert.equal(observed.get('electron-main'),owner,'main instance changed mid-cycle');
        snapshots.push(Object.freeze({ordinal:i,roleCount:observed.size}));
    }
    return Object.freeze({scope:scope+'-checkpoints-test-build-only',snapshots,releaseAccepted:false});
}
