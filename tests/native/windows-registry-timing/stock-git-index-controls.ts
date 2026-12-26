// Pure synthetic controls; no repository, Git child, file or native effects.
// Expected blob/tree IDs separately derived from fixed synthetic Git object bytes.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { verifiedGitIndexRoster, type GitIndexRosterFile } from './stock-git-index-roster.ts';
const commit='1234567890abcdef1234567890abcdef12345678';
const tree='27f20d415b314463dd835f3590d3aa3143fde8dd';
const rows: GitIndexRosterFile[]=[
    {
        "name": "README.md",
        "mode": "100644",
        "oid": "ce013625030ba8dba906f756967f9e9ca394464a"
    },
    {
        "name": "scripts/a.sh",
        "mode": "100755",
        "oid": "039e4d0069c5c26909f86c505b9de66182e6d1f3"
    },
    {
        "name": "scripts/b.txt",
        "mode": "100644",
        "oid": "1269488f7fb1f4b56a8c0e5eb48cecbfadfa9219"
    }
];
const head=Buffer.from(commit+'\n','ascii');
function checksum(content:Buffer){return Buffer.concat([content,createHash('sha1').update(content).digest()]);}
function fixture(files:readonly GitIndexRosterFile[],version=2,extension?:Buffer){
    const header=Buffer.alloc(12);header.write('DIRC','ascii');header.writeUInt32BE(version,4);header.writeUInt32BE(files.length,8);
    const entries=files.map(row=>{
        const name=Buffer.from(row.name,'ascii'),entry=Buffer.alloc(Math.ceil((62+name.length+1)/8)*8);
        entry.writeUInt32BE(row.mode==='100644'?0x81a4:0x81ed,24);
        Buffer.from(row.oid,'hex').copy(entry,40);
        entry.writeUInt16BE(Math.min(name.length,0xfff),60);
        name.copy(entry,62);
        return entry;
    });
    return checksum(Buffer.concat([header,...entries,...(extension?[extension]:[])]));
}
function extension(name:string,data:Buffer){
    const header=Buffer.alloc(8);header.write(name,'ascii');header.writeUInt32BE(data.length,4);
    return Buffer.concat([header,data]);
}
const good=fixture(rows);
assert.deepEqual(verifiedGitIndexRoster(good,head,commit,tree),rows);
assert.deepEqual(verifiedGitIndexRoster(fixture(rows,3),Buffer.from(commit+'\r\n'),commit,tree),rows);
assert.deepEqual(verifiedGitIndexRoster(fixture(rows,2,extension('TREE',Buffer.from('ignored'))),head,commit,tree),rows);
assert.throws(()=>verifiedGitIndexRoster(good,Buffer.from('ref: refs/heads/main\n'),commit,tree));
assert.throws(()=>verifiedGitIndexRoster(good,head,commit,'f'.repeat(40)));
assert.throws(()=>verifiedGitIndexRoster(fixture(rows,4),head,commit,tree));
assert.throws(()=>verifiedGitIndexRoster(fixture(rows,2,extension('link',Buffer.alloc(0))),head,commit,tree));
assert.throws(()=>verifiedGitIndexRoster(fixture([...rows].reverse()),head,commit,tree));
assert.throws(()=>verifiedGitIndexRoster(fixture([...rows,{name:'scripts/B.txt',mode:'100644',oid:rows[2]!.oid}].sort((a,b)=>Buffer.compare(Buffer.from(a.name),Buffer.from(b.name)))),head,commit,tree));
assert.throws(()=>verifiedGitIndexRoster(fixture([{name:'../README.md',mode:'100644',oid:rows[0]!.oid},...rows.slice(1)]),head,commit,tree));
assert.throws(()=>verifiedGitIndexRoster(fixture([{name:'CONIN$',mode:'100644',oid:rows[0]!.oid},...rows.slice(1)]),head,commit,tree));
// Match independent exact malicious-name trees: refusal cannot be attributed
// merely to a different expected tree digest.
assert.throws(()=>verifiedGitIndexRoster(fixture([{name:'PROGRA~1/file',mode:'100644',oid:rows[0]!.oid}]),head,commit,'13e36706228bc6dc937ed5c07100093c9d191868'));
assert.throws(()=>verifiedGitIndexRoster(fixture([{name:'CON .txt',mode:'100644',oid:rows[0]!.oid}]),head,commit,'cc1ea9e14683aa4811f740d42210c4e024ad8279'));
const stage=Buffer.from(good.subarray(0,-20));stage.writeUInt16BE(stage.readUInt16BE(12+60)|0x1000,12+60);
assert.throws(()=>verifiedGitIndexRoster(checksum(stage),head,commit,tree));
const symlink=Buffer.from(good.subarray(0,-20));symlink.writeUInt32BE(0xa000,12+24);
assert.throws(()=>verifiedGitIndexRoster(checksum(symlink),head,commit,tree));
const padding=Buffer.from(good.subarray(0,-20));padding[12+62+rows[0]!.name.length]=1;
assert.throws(()=>verifiedGitIndexRoster(checksum(padding),head,commit,tree));
const tampered=Buffer.from(good);tampered[20]=1;
assert.throws(()=>verifiedGitIndexRoster(tampered,head,commit,tree));
assert.throws(()=>verifiedGitIndexRoster(good.subarray(0,-1),head,commit,tree));
