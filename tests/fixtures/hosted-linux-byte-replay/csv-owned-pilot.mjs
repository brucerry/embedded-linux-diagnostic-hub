import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const columns='capture_id,sequence,name,command,capture_state,reason,committed_bytes,observed_bytes,completed_observations,partial_observation,receive_clock,record_started_utc,finalized_or_recovered_utc,observation,received_utc,stream,observation_offset,observation_bytes,raw_base64_prefixed,transformedFields,outcome_json_base64_prefixed,export_scope'.split(',');
const sha=(bytes)=>createHash('sha256').update(bytes).digest('hex');
function parse(bytes) {
    assert(Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<=8*1024**2);
    const s=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
    const rows=[];let row=[], value='', mode='start';
    const cell=()=>{assert(row.length<columns.length&&value.length<=65536);row.push(value);value='';mode='start';};
    for(let i=0;i<s.length;i++){
        const c=s[i];
        if(mode==='quote') {
            if(c!=='"') value+=c;
            else if(s[i+1]==='"'){value+='"';i++;}
            else mode='closed';
            continue;
        }
        if(c===','){cell();continue;}
        if(c==='\r'){
            assert.equal(s[++i],'\n');cell();
            assert.equal(row.length,columns.length);assert(rows.length<4096);
            rows.push(row);row=[];continue;
        }
        assert(c!=='\n'&&mode!=='closed');
        if(c==='"'){assert.equal(mode,'start');mode='quote';}
        else {value+=c;mode='bare';}
    }
    assert(mode==='start'&&row.length===0&&value==='');
    return rows;
}
const number=(v)=>{assert.match(v,/^(0|[1-9][0-9]{0,8})$/);return Number(v);};
export function verifyOwnedCsv(bytes, selected) {
    assert.match(selected.id,/^[a-zA-Z0-9_-]{1,128}$/);
    assert.match(selected.sha256,/^[a-f0-9]{64}$/);
    assert(Number.isSafeInteger(selected.bytes)&&selected.bytes>0&&selected.bytes<=2*1024**2);
    const [header,...rows]=parse(bytes);
    assert.deepEqual(header,columns);assert(rows.length>0);
    const count=createHash('sha256');let last=-1,ofs=0,total=0,seen=0,observations=0;
    for(const r of rows){
        assert.equal(r[0],selected.id);assert.equal(r[4],'complete');assert.equal(number(r[6]),selected.bytes);
        assert.equal(r[9],'false');assert.equal(r[15],'serial');
        const observation=number(r[13]), expected=number(r[17]), offset=number(r[16]);
        if(observation!==last){
            assert.equal(ofs,total); if(last!==-1)assert.equal(observation,last+1);
            observations++;last=observation;ofs=0;total=expected;
        } else assert.equal(expected,total);
        assert.equal(offset,ofs);
        assert(r[18].startsWith('base64:'));
        const base=r[18].slice('base64:'.length), chunk=Buffer.from(base,'base64');
        assert(chunk.length>0&&chunk.toString('base64')===base);
        ofs+=chunk.length;assert(ofs<=total);
        seen+=chunk.length;assert(seen<=selected.bytes);
        count.update(chunk);
    }
    assert.equal(ofs,total);assert.equal(seen,selected.bytes);
    for(const r of rows)assert.equal(number(r[8]),observations);
    assert.equal(count.digest('hex'),selected.sha256);
    return {format:'csv',rawBytes:seen,observations,fileSHA256:sha(bytes),rawSHA256:selected.sha256,fullMemoryQualification:false};
}
