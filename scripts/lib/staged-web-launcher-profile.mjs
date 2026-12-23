import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {consumeFinalWebStartupEvidence} from './final-web-startup-evidence.mjs';
import {verifyFinalWebStartupCase} from './final-web-startup-producer.mjs';

const engines=Object.freeze(['chromium','firefox','webkit']);
const caseIds=Object.freeze(['web-archive-source-integrity',...engines.map(e=>'web-'+e),'web-product-resource-qualification']);
const hash=x=>createHash('sha256').update(x).digest('hex');
const webBuild='web/web-build.json';
const evidenceNames=Object.freeze([webBuild,...engines.flatMap(e=>['startup','direct-browser','namespace-retirement'].map(r=>'web/'+e+'-'+r+'.json'))]);
const capFor=name=>name===webBuild?16*1024**2:name.endsWith('-startup.json')?1024**2:128*1024;
const canonical=x=>Buffer.from(JSON.stringify(x)+'\n');
function keys(x,n){assert.ok(x&&typeof x==='object'&&!Array.isArray(x));assert.deepEqual(Object.keys(x).sort(),[...n].sort());}
function digest(x){assert.match(x,/^[a-f0-9]{64}$/);}
function service(x){assert.match(x,/^[1-9][0-9]{0,31}$/);}
function record(x,name,limit,key='name'){keys(x,[key,'bytes','sha256']);assert.equal(x[key],name);assert.ok(Number.isSafeInteger(x.bytes)&&x.bytes>0&&x.bytes<=limit);digest(x.sha256);}

/** Diagnostic replay only. The caller must select the job, artifact and evidence
 * references independently and supply bounded stable bytes from a private owned
 * root. Input metadata and this callback are not authenticated by this function.
 * A direct startup child is not a later soak actor, loader proof, or release pass.
 */
export async function inspectStagedWebLauncherProfile(rawEvidenceIndex,rawSelection,readBytes){
    try{
        // This is deliberately a projected evidence index, not a full producer
        // receipt. An adapter must validate a full envelope before projecting.
        // Bounds and exact nested scalar shapes precede any deep clone.
        keys(rawEvidenceIndex,['scope','browserVersions','cases']);
        assert.equal(rawEvidenceIndex.scope,'web');
        keys(rawEvidenceIndex.browserVersions,engines);
        assert.ok(Array.isArray(rawEvidenceIndex.cases)&&rawEvidenceIndex.cases.length===caseIds.length);
        const caseSet=new Set(),refSet=new Set();
        for(const row of rawEvidenceIndex.cases){
            keys(row,['id','evidence']);
            assert.ok(caseIds.includes(row.id)&&!caseSet.has(row.id));caseSet.add(row.id);
            assert.ok(Array.isArray(row.evidence)&&row.evidence.length<=evidenceNames.length);
            for(const e of row.evidence){
                assert.ok(evidenceNames.includes(e?.path)&&!refSet.has(e.path));
                record(e,e.path,capFor(e.path),'path');refSet.add(e.path);
            }
        }
        assert.equal(refSet.size,evidenceNames.length);
        let selected=rawSelection;
        keys(selected,['context','observer','archive','checksum','evidence','browserVersions']);
        let c=selected.context,o=selected.observer;
        keys(c,['scope','version','sourceCommit','sourceTree','runId','runAttempt','jobKey']);
        assert.equal(c.scope,'web');assert.match(c.version,/^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-[A-Za-z0-9.-]+)?$/);assert.ok(c.version.length<=160);
        for(const k of ['sourceCommit','sourceTree'])assert.match(c[k],/^[a-f0-9]{40}$/);
        service(c.runId);service(c.runAttempt);assert.match(c.jobKey,/^[A-Za-z0-9_-]{1,100}$/);
        keys(o,['runId','runAttempt','jobId','toolingCommit']);service(o.jobId);
        assert.equal(o.runId,c.runId);assert.equal(o.runAttempt,c.runAttempt);assert.equal(o.toolingCommit,c.sourceCommit);
        const archiveName='Diagnostic-Hub-Web-'+c.version+'.zip';
        record(selected.archive,archiveName,128*1024**2);record(selected.checksum,archiveName+'.sha256',1024);
        assert.ok(Array.isArray(selected.evidence)&&selected.evidence.length===evidenceNames.length);
        let map=new Map();
        for(const e of selected.evidence){assert.ok(evidenceNames.includes(e.path)&&!map.has(e.path));record(e,e.path,capFor(e.path),'path');map.set(e.path,e);}
        keys(selected.browserVersions,engines);
        for(const engine of engines){
            const v=selected.browserVersions[engine],reported=rawEvidenceIndex.browserVersions[engine];
            assert.ok(typeof v==='string'&&v.length>0&&v.length<=256);
            assert.equal(reported,v);
        }
        // No await occurred before these bounded snapshots.
        const receipt=structuredClone(rawEvidenceIndex);
        selected=structuredClone(selected);c=selected.context;o=selected.observer;map=new Map(selected.evidence.map(e=>[e.path,e]));
        const refs=receipt.cases.flatMap(x=>x.evidence);
        for(const [name,ref] of map){const actual=refs.filter(x=>x.path===name);assert.equal(actual.length,1);assert.deepEqual(actual[0],ref);}
        const cache=new Map();
        async function read(ref,name,maximum){
            const b=await readBytes(name,maximum);
            assert.ok(Buffer.isBuffer(b)&&b.length===ref.bytes&&b.length<=maximum);
            assert.equal(hash(b),ref.sha256);
            const copy=Buffer.from(b);assert.equal(hash(copy),ref.sha256);return copy;
        }
        const archiveBytes=await read(selected.archive,archiveName,128*1024**2),
            checksumBytes=await read(selected.checksum,archiveName+'.sha256',1024);
        for(const name of evidenceNames){
            const bytes=await read(map.get(name),name,capFor(name));
            const parsed=JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes));
            assert.ok(canonical(parsed).equals(bytes));
            cache.set(name,{bytes,parsed});
        }
        const input={archiveBytes,checksumBytes,buildRecordBytes:cache.get(webBuild).bytes,context:c,observer:o};
        const expected={scope:'web',version:c.version,sourceCommit:c.sourceCommit,sourceTree:c.sourceTree,
            runId:c.runId,runAttempt:c.runAttempt,artifacts:[selected.archive,selected.checksum],
            webObserverJob:{repository:'brucerry/embedded-linux-diagnostic-hub',runId:c.runId,runAttempt:c.runAttempt,jobId:o.jobId,jobKey:c.jobKey,sourceCommit:c.sourceCommit}};
        const result=await consumeFinalWebStartupEvidence(receipt,expected,async(name,maximum)=>{
            const item=cache.get(name);assert.ok(item&&item.bytes.length<=maximum);return structuredClone(item.parsed);
        },async(engine,wrapped)=>{
            const item=cache.get('web/'+engine+'-startup.json');assert.deepEqual(wrapped,item.parsed);
            const replay=verifyFinalWebStartupCase(item.bytes,input,selected.browserVersions[engine],engine);
            assert.equal(replay.status,'artifact-bound-startup-only');assert.equal(replay.releaseAcceptance,false);
            return structuredClone(wrapped.observation);
        });
        assert.deepEqual(result,{status:'startup-and-pid1-retirement-correlated-unqualified',observedRetirementEngines:[...engines],jobAttribution:'matched-independent-job-selection',releaseAcceptance:false});
        const launchers=engines.map(engine=>{
            const executable=cache.get('web/'+engine+'-direct-browser.json').parsed.directBrowser.executable;
            digest(executable.sha256);assert.ok(Number.isSafeInteger(executable.bytes)&&executable.bytes>0);
            return Object.freeze({engine,namedExecutableSHA256:executable.sha256,bytes:executable.bytes});
        });
        return Object.freeze({status:'direct-web-startup-launchers-correlated-unqualified',launchers:Object.freeze(launchers),browserVersions:'sdk-reported-matched-selection',issuerProvenance:'unverified',loadedImageProvenance:'unverified',soakIdentity:'unverified',releaseAcceptance:false});
    }catch{
        return Object.freeze({status:'web-launcher-evidence-refused-unqualified',releaseAcceptance:false});
    }
}
