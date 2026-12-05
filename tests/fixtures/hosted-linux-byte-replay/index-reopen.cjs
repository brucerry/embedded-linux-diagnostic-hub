'use strict';
const a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {createHash}=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
const indexPattern=/^\.catalog-[a-f0-9-]{36}\.sqlite$/;
const staleName='.catalog-afe00000-0000-4000-8000-000000000000.sqlite';
const idPattern=/^[a-zA-Z0-9_-]{1,128}$/;
const hex=/^[0-9a-f]{64}$/;
function ownedDirectory(p) {
    a.equal(path.resolve(p),p);
    const s=fs.lstatSync(p);
    a.ok(s.isDirectory()&&s.uid===process.getuid()&&(s.mode&0o077)===0);
    a.equal(fs.realpathSync(p),p);
    return s.ino.toString();
}
function rootOf(work) {
    ownedDirectory(path.dirname(work));
    ownedDirectory(work);
    const profile=path.join(work,'profile');
    ownedDirectory(profile);
    const root=path.join(profile,'captures-v1');
    ownedDirectory(root);
    return root;
}
function stableFile(p) {
    const fd=fs.openSync(p,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
    try {
        const pre=fs.fstatSync(fd);
        a.ok(pre.isFile()&&pre.uid===process.getuid()&&pre.nlink===1&&(pre.mode&0o077)===0&&pre.size<=4*1024**2);
        const bytes=fs.readFileSync(fd);
        const after=fs.fstatSync(fd);
        a.deepEqual([after.dev,after.ino,after.size,after.mtimeMs,after.ctimeMs],
            [pre.dev,pre.ino,bytes.length,pre.mtimeMs,pre.ctimeMs]);
        return createHash('sha256').update(bytes).digest('hex');
    } finally {fs.closeSync(fd);}
}
function snapshot(work,id) {
    a.match(id,idPattern);
    const root=rootOf(work), dir=path.join(root,id);
    ownedDirectory(dir);
    const entries=fs.readdirSync(dir).sort();
    a.ok(entries.length>=2&&entries.length<=12);
    a.ok(entries.includes('raw.jsonl'));
    a.ok(entries.every(n=>n==='raw.jsonl'||/^[a-zA-Z0-9_-]+\.json$/.test(n)));
    return Object.fromEntries(entries.map(n=>[n,stableFile(path.join(dir,n))]));
}
function indexes(work) {return fs.readdirSync(rootOf(work)).filter(n=>indexPattern.test(n)).sort();}
function seed(work,receipt,closure,expected) {
    a.match(expected,hex);
    a.equal(closure.noOwnedChildren,true);
    a.equal(closure.driverExit,0);
    a.equal(receipt.artifactSHA256,expected);
    a.equal(receipt.phase,'seed');
    for(const k of ['normalExit','mountReleased','chromiumSandboxEnabled']) a.equal(receipt[k],true);
    a.deepEqual(indexes(work),[]);
    a.deepEqual(snapshot(work,receipt.id),receipt.evidence);
    a.equal(ownedDirectory(path.join(work,'profile')),receipt.profileInode);
    return insertStale(work,receipt,expected,1);
}
function insertStale(work,receipt,expected,ordinal) {
    const stale=path.join(rootOf(work),staleName);
    fs.closeSync(fs.openSync(stale,'wx',0o600));
    const db=new DatabaseSync(stale);
    try {
        db.exec("PRAGMA user_version=99; CREATE TABLE unused(id INTEGER);");
        db.prepare("INSERT INTO unused VALUES (?)").run(ordinal);
        a.equal(db.prepare("PRAGMA user_version").get().user_version,99);
    } finally {db.close();}
    a.deepEqual(indexes(work),[staleName]);
    return {phase:'old-index-present',ordinal,artifactSHA256:expected,id:receipt.id,evidence:receipt.evidence,
        profileInode:receipt.profileInode,staleSHA256:stableFile(stale)};
}
function reseed(work,pre,reopened,closure,expected){
    a.equal(closure.driverExit,0);a.equal(closure.noOwnedChildren,true);
    a.equal(pre.ordinal,1);a.equal(pre.artifactSHA256,expected);
    a.equal(reopened.phase,'reopen');a.equal(reopened.ordinal,1);a.equal(reopened.artifactSHA256,expected);
    a.equal(reopened.profileInode,pre.profileInode);
    a.equal(reopened.bytesRead,1024*1024);
    for(const name of ['normalExit','mountReleased','chromiumSandboxEnabled','newIndexRemovedOnClose',
        'staleRemoved','oneNewIndex','contentUnchanged','profileReused']) a.equal(reopened[name],true);
    verifyClosed(work,pre);
    const next=insertStale(work,pre,expected,2);
    a.notEqual(next.staleSHA256,pre.staleSHA256);
    return next;
}
function preOpen(work,pre,expected) {
    a.ok([1,2].includes(pre.ordinal));
    a.match(expected,hex);
    a.equal(pre.phase,'old-index-present');
    a.equal(pre.artifactSHA256,expected);
    a.equal(ownedDirectory(path.join(work,'profile')),pre.profileInode);
    a.deepEqual(snapshot(work,pre.id),pre.evidence);
    a.deepEqual(indexes(work),[staleName]);
    a.equal(stableFile(path.join(rootOf(work),staleName)),pre.staleSHA256);
}
function verifyOpen(work,pre,ids) {
    a.deepEqual(ids,[pre.id]);
    const fresh=indexes(work);
    a.equal(fresh.length,1);
    a.notEqual(fresh[0],staleName);
    a.deepEqual(snapshot(work,pre.id),pre.evidence);
}
function verifyClosed(work,pre) {
    a.deepEqual(indexes(work),[]);
    a.deepEqual(snapshot(work,pre.id),pre.evidence);
    a.equal(ownedDirectory(path.join(work,'profile')),pre.profileInode);
}
module.exports={seed,reseed,preOpen,verifyOpen,verifyClosed,snapshot,ownedDirectory,indexes,staleName};
if(require.main===module) {
    const [work,receipt,closure,digest,prior]=process.argv.slice(2);
    const read=n=>JSON.parse(fs.readFileSync(n,'utf8'));
    const result=prior?reseed(work,read(prior),read(receipt),read(closure),digest):
        seed(work,read(receipt),read(closure),digest);
    process.stdout.write(JSON.stringify(result)+'\n');
}
