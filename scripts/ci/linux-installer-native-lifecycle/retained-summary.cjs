'use strict';
const assert=require('node:assert/strict');
const crypto=require('node:crypto');

function retainedWitness(custody) {
    const b=custody?.backend?.backend, t=custody?.backend?.transaction;
    const allow=(x,xs)=>typeof x==='string'&&xs.includes(x)?x:'unobserved';
    return {
        code:allow(b?.code,['NATIVE_DEADLINE','NATIVE_IO_UNKNOWN','NATIVE_REFUSAL','NATIVE_REVIEW_CHANGED','NATIVE_DIRECTORY_IDENTITY','NATIVE_PAYLOAD_CHECKSUM','NATIVE_PARENT_CHANGED','NATIVE_SPACE']),
        operation:allow(b?.pending,['hash-read','copy-read','copy-write','canonical-fd','file-sync','parent-sync','lstat','fstat','open','write']),
        effect:allow(t?.pending,['journal','stage','move','release','observe','reserve']),
        phase:allow(t?.phase,['copying','prepared','old-retained','candidate-active']),
    };
}

function projection(source) {
    assert.equal(crypto.createHash('sha256').update(source).digest('hex'),'f56412d4874ee73bf19898bad8be6fcc05fd5c9887c71524d62469f824002c76');
    const anchor='setInterval(() => {}, 6e4);\n\t\ttry {\n\t\t\tprocess.stdout.write("Linux setup stopped with retained unresolved ownership.';
    let text=source.toString('utf8');
    assert.equal(text.split(anchor).length,2,'retained keeper anchor must appear exactly once');
    return text.replace(anchor,()=>anchor.replace('\n\t\ttry {','\n\t\ttry { process.stdout.write("HUB_RETAINED "+JSON.stringify(('+retainedWitness.toString()+')(custody))+"\\n"); } catch {}\n\t\ttry {'));
}

module.exports={retainedWitness,projection};
