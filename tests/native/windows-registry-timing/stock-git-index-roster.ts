// Pure SHA-1 Git index v2/v3 roster and tree verification, no disk/process/network.
// The expected HEAD/commit tree must be independently trusted, never selected
// from the index. A caller must still physically bind every actual tracked file,
// all ancestors, detached HEAD/index, and untracked-source/output constraints.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
export type GitIndexRosterFile = Readonly<{
    name: string;
    mode: '100644' | '100755';
    oid: string;
}>;
const MAX_INDEX = 16 * 1024 * 1024;
const MAX_FILES = 20000;
const MAX_PATH_BYTES = 4096;
const MAX_DEPTH = 64;
const sha = (raw: Buffer) => createHash('sha1').update(raw).digest('hex');
function oid(raw: Buffer): string {
    assert.equal(raw.length, 20);
    const value = raw.toString('hex');
    assert.notEqual(value, '0'.repeat(40));
    return value;
}
function expectedOID(value: string) {
    assert.equal(value.length,40);
    assert.match(value, /^[a-f0-9]{40}$/);
    assert.notEqual(value, '0'.repeat(40));
}
function gitObjectHash(type: 'tree', data: Buffer): string {
    return createHash('sha1').update(Buffer.from(type+' '+data.length+'\0','ascii')).update(data).digest('hex');
}
function windowsOrdinaryComponent(name: string) {
    // Deliberately narrow ASCII Windows checkout names only. Reject Unicode or
    // alias ambiguity rather than claiming a safe physical source path.
    assert.match(name, /^[\x20-\x7e]+$/);
    assert.ok(!name.startsWith(' '));
    assert.ok(name !== '.' && name !== '..' && name.toLowerCase() !== '.git');
    assert.ok(!/[<>:"\\/|?*~]/.test(name) && !name.endsWith('.') && !name.endsWith(' '));
    const deviceStem=name.split('.')[0]!.trimEnd();
    assert.ok(!/^(?:con|prn|aux|nul|conin\$|conout\$|com[1-9]|lpt[1-9])$/i.test(deviceStem));
}
type FileEntry = { kind: 'file'; component: string; file: GitIndexRosterFile };
type DirEntry = { kind: 'dir'; component: string; children: Map<string, Entry> };
type Entry = FileEntry | DirEntry;
function addFile(root: DirEntry, file: GitIndexRosterFile) {
    const parts = file.name.split('/');
    assert.ok(parts.length > 0 && parts.length <= MAX_DEPTH);
    let dir = root;
    for (let i = 0; i < parts.length; i++) {
        const part = parts[i]!;
        windowsOrdinaryComponent(part);
        const key = part.toLowerCase();
        const existing = dir.children.get(key);
        if (i === parts.length-1) {
            assert.equal(existing, undefined);
            dir.children.set(key, { kind:'file', component:part, file });
        } else if (existing) {
            assert.ok(existing.kind === 'dir');
            assert.equal(existing.component, part);
            dir = existing;
        } else {
            const child: DirEntry = { kind:'dir', component:part, children:new Map() };
            dir.children.set(key, child);
            dir = child;
        }
    }
}
function materializeTree(dir: DirEntry): string {
    // Git base-name order: directory comparisons use a trailing slash,
    // ordinary files use their exact name and implicit NUL terminator.
    const order = [...dir.children.values()].sort((a,b)=>Buffer.compare(
        Buffer.from(a.component+(a.kind==='dir' ? '/' : ''),'ascii'),
        Buffer.from(b.component+(b.kind==='dir' ? '/' : ''),'ascii'),
    ));
    const rows = order.map(entry => {
        const mode = entry.kind==='dir' ? '40000' : entry.file.mode;
        const object = entry.kind==='dir' ? materializeTree(entry) : entry.file.oid;
        return Buffer.concat([Buffer.from(mode+' '+entry.component+'\0','ascii'),Buffer.from(object,'hex')]);
    });
    return gitObjectHash('tree',Buffer.concat(rows));
}
export function verifiedGitIndexRoster(
    index: Buffer,
    detachedHead: Buffer,
    expectedCommit: string,
    expectedTree: string,
): readonly GitIndexRosterFile[] {
    expectedOID(expectedCommit);expectedOID(expectedTree);
    assert.ok(Buffer.isBuffer(detachedHead) && detachedHead.length>=41 && detachedHead.length<=42);
    assert.ok(detachedHead.equals(Buffer.from(expectedCommit+'\n','ascii')) ||
              detachedHead.equals(Buffer.from(expectedCommit+'\r\n','ascii')));
    assert.ok(Buffer.isBuffer(index) && index.length>=12+62+2+20 && index.length<=MAX_INDEX);
    const end=index.length-20;
    assert.equal(sha(index.subarray(0,end)),index.subarray(end).toString('hex'));
    assert.ok(index.subarray(0,4).equals(Buffer.from('DIRC','ascii')));
    const version=index.readUInt32BE(4);
    assert.ok(version===2 || version===3);
    const count=index.readUInt32BE(8);
    assert.ok(count>0 && count<=MAX_FILES);
    const root:DirEntry={kind:'dir',component:'',children:new Map()};
    const result:GitIndexRosterFile[]=[];
    let at=12;
    let previous:Buffer|undefined;
    // Git index v2/v3 ordinary SHA-1 entry header is 62 bytes.
    // Reject assume-valid/extended/merge stages: no sparse/split/intent-to-add.
    for(let i=0;i<count;i++){
        const start=at;
        assert.ok(start+62<end);
        const mode=index.readUInt32BE(start+24);
        assert.ok(mode===0x81a4 || mode===0x81ed); // 0100644 / 0100755
        const fileOID=oid(index.subarray(start+40,start+60));
        const flags=index.readUInt16BE(start+60);
        assert.equal(flags&0xf000,0);
        const nameStart=start+62;
        const nul=index.indexOf(0,nameStart);
        assert.ok(nul>=nameStart+1 && nul<end && nul-nameStart<=MAX_PATH_BYTES);
        const raw=index.subarray(nameStart,nul);
        const nameLength=flags&0x0fff;
        assert.ok(nameLength===Math.min(raw.length,0x0fff));
        assert.ok(raw.every(byte=>byte>=0x20 && byte<=0x7e));
        assert.ok(previous===undefined || Buffer.compare(previous,raw)<0);
        previous=Buffer.from(raw);
        const name=raw.toString('ascii');
        const padded=Math.ceil((62+raw.length+1)/8)*8;
        const next=start+padded;
        assert.ok(next>nul && next<=end && index.subarray(nul,next).every(byte=>byte===0));
        const row: GitIndexRosterFile = Object.freeze({name,mode:mode===0x81a4?'100644':'100755',oid:fileOID});
        addFile(root,row);
        result.push(row);
        at=next;
    }
    // Optional uppercase extensions have no authority: the tree is independently
    // reconstructed from all exact entries. Required lower-case split/sparse or
    // unknown required extensions are refused. No unparsed trailing bytes.
    const extensions=new Set<string>();
    while(at<end){
        assert.ok(at+8<=end);
        const signature=index.subarray(at,at+4).toString('latin1');
        assert.match(signature,/^[A-Z][A-Za-z0-9]{3}$/);
        assert.ok(!extensions.has(signature));
        extensions.add(signature);
        assert.ok(extensions.size<=32);
        const size=index.readUInt32BE(at+4);
        assert.ok(size<=end-at-8);
        at+=8+size;
    }
    assert.equal(at,end);
    assert.equal(materializeTree(root),expectedTree);
    return Object.freeze(result);
}
