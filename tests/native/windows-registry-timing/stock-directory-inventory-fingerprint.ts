// Pure independent stock directory inventory fingerprint; no file/process/network.
// Physical holder and stock inspector must calculate this separately from their
// own actual held file inventories. Fingerprint alone is not physical custody.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
type FileRow = Readonly<{ kind: 'file'; path: string; bytes: number; sha256: string }>;
const VERSION = Buffer.from('HUB-STOCK-DIRECTORY-INVENTORY-V1\0','ascii');
export function stockDirectoryInventoryFingerprint(files: readonly FileRow[]) {
    assert.ok(Array.isArray(files) && files.length>0 && files.length<=20000);
    const folded=new Map<string,{path:string,dir:boolean}>();
    let total=0;
    const rows=files.map(file=>{
        assert.ok(file && Object.keys(file).sort().join(',')==='bytes,kind,path,sha256');
        assert.equal(file.kind,'file');
        assert.ok(typeof file.path==='string' && !file.path.startsWith('/') && !file.path.endsWith('/'));
        assert.ok(!/[\\\x00-\x1f\x7f<>:"|?*~]/.test(file.path));
        const parts=file.path.split('/');
        assert.ok(parts.length>0 && parts.length<=64);
        let prefix='';
        for(let i=0;i<parts.length;i++){
            const part=parts[i]!;
            assert.match(part,/^[\x20-\x7e]+$/);
            assert.ok(part.length>0 && part!=='.' && part!=='..' && part.toLowerCase()!=='.git');
            assert.ok(!part.startsWith(' ') && !part.endsWith(' ') && !part.endsWith('.'));
            const deviceStem=part.split('.')[0]!.trimEnd();
            assert.doesNotMatch(deviceStem,/^(?:con|prn|aux|nul|conin\$|conout\$|com[0-9]|lpt[0-9])$/i);
            prefix+=(i===0?'':'/')+part;
            const key=prefix.toLowerCase(), dir=i<parts.length-1;
            const prior=folded.get(key);
            if(prior)assert.ok(prior.path===prefix && prior.dir && dir);
            else folded.set(key,{path:prefix,dir});
        }
        const name=Buffer.from(file.path,'utf8');
        assert.ok(name.length>0 && name.length<=4096 && name.toString('utf8')===file.path);
        assert.ok(Number.isSafeInteger(file.bytes) && file.bytes>=0 && file.bytes<=2147483648);
        total+=file.bytes;assert.ok(total<=2147483648);
        assert.ok(typeof file.sha256==='string' && file.sha256.length===64);
        assert.match(file.sha256,/^[a-f0-9]{64}$/);
        return { name, bytes:file.bytes, sha:file.sha256 };
    });
    rows.sort((a,b)=>Buffer.compare(a.name,b.name));
    const h=createHash('sha256');h.update(VERSION);
    // Decimal byte length + NUL + exact UTF8 path + NUL + decimal byte count
    // + NUL + exact lowercase 64-character SHA256 + NUL. No ambiguity, no raw
    // names emitted. Independent physical holder uses the same canonical rule.
    for(const row of rows){
        h.update(Buffer.from(String(row.name.length)+'\0','ascii'));
        h.update(row.name);
        h.update(Buffer.from('\0'+String(row.bytes)+'\0'+row.sha+'\0','ascii'));
    }
    return Object.freeze({ count:rows.length, bytes:total, sha256:h.digest('hex') });
}
