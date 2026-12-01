/** Produce a read-only handoff record for exact tagged Linux bytes, never a publication decision. */
import {createHash} from 'node:crypto';
import {constants} from 'node:fs';
import {open,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {linuxBuildClosed,assertPublishedLinuxMetadataMode} from '../../lib/linux-build-record.mjs';
import {inspectLinuxReleaseSource} from './release-source-fence.mjs';

const hex=(s,n)=>typeof s==='string' && s.length===n && /^[a-f0-9]+$/.test(s);
const hash=b=>createHash('sha256').update(b).digest('hex');
const refuse=(x,why)=>{if(!x)throw Error(why);};

// Split shape verification from Git/package IO so the receipt boundary can be tested in memory.
export function validateProducerReceipt(raw,expected,env) {
    refuse(Buffer.isBuffer(raw) && raw.length>0 && raw.length<=65536 && hex(expected,64) && hash(raw)===expected,
        'LINUX_PRODUCER_RECEIPT_HASH');
    const value=JSON.parse(raw);
    assertPublishedLinuxMetadataMode(value);
    linuxBuildClosed(value,['schema','kind','version','commit','tree','runId','runAttempt','planSHA256','assets']);
    refuse(value.schema===1 && value.kind==='linux-tagged-producer-receipt','LINUX_PRODUCER_RECEIPT_KIND');
    refuse(env.GITHUB_REF_TYPE==='tag' && /^v\d+\.\d+\.\d+$/.test(env.GITHUB_REF_NAME ?? '') &&
           env.GITHUB_REF_NAME==='v'+value.version && hex(value.commit,40) && hex(value.tree,40) &&
           value.commit===env.GITHUB_SHA && /^\d+$/.test(value.runId) && /^\d+$/.test(value.runAttempt) &&
           value.runId===env.GITHUB_RUN_ID && value.runAttempt===env.GITHUB_RUN_ATTEMPT && hex(value.planSHA256,64),
           'LINUX_PRODUCER_RECEIPT_SOURCE');
    const names=['Diagnostic-Hub-linux-x64.AppImage','Diagnostic-Hub-linux-x64.tar.gz'];
    linuxBuildClosed(value.assets,names);
    refuse(names.every(name=>hex(value.assets[name],64)),'LINUX_PRODUCER_RECEIPT_ASSETS');
    return value;
}

async function readBounded(file) {
    const f=await open(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
    try {
        const s=await f.stat();
        refuse(s.isFile() && s.nlink===1 && s.size>0 && s.size<=65536,'LINUX_PRODUCER_INPUT_TYPE');
        const bytes=await f.readFile();
        refuse(bytes.length===s.size,'LINUX_PRODUCER_INPUT_TYPE');
        return bytes;
    } finally {await f.close();}
}

export async function recordTaggedSource({root,releaseDir,planFile,receiptFile,receiptSHA256,out,env}) {
    // Reject the private or wrong-source receipt before reading package paths or producing a record.
    const receipt=validateProducerReceipt(await readBounded(receiptFile),receiptSHA256,env);
    const verified=await inspectLinuxReleaseSource({root,releaseDir,planFile,planSHA256:receipt.planSHA256,env});
    refuse(receipt.commit===verified.commit && receipt.tree===verified.tree &&
           receipt.version===verified.version,'LINUX_PRODUCER_RECEIPT_BINDING');
    const bytes=await readBounded(planFile);
    const plan=JSON.parse(bytes);
    refuse(hash(bytes)===receipt.planSHA256 &&
        Object.keys(receipt.assets).every(name=>receipt.assets[name]===plan.assets[name]),'LINUX_PRODUCER_RECEIPT_BINDING');
    const record={schema:1,kind:'linux-tagged-source-handoff',...verified,producerReceiptSHA256:receiptSHA256,
        runId:receipt.runId,runAttempt:receipt.runAttempt,assets:receipt.assets};
    await writeFile(out,JSON.stringify(record,null,2)+'\n',{flag:'wx',mode:0o600});
    return record;
}

if (process.argv[1] && import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href) {
    const [releaseDir,planFile,receiptFile,receiptSHA256,out]=process.argv.slice(2);
    if(process.argv.length!==7)throw Error('LINUX_PRODUCER_COMMAND');
    await recordTaggedSource({root:process.cwd(),releaseDir,planFile,receiptFile,receiptSHA256,out,env:process.env});
    console.log('Source handoff recorded. Publication remains disabled.');
}
