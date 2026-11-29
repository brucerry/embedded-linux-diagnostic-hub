import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {parseWebArchiveBuildRecord,readStableArtifactFile} from '../../../scripts/lib/web-archive-producer.mjs';
import {openWebArchiveBytes} from '../../../scripts/lib/inner-archive-inspection.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const exactPins = JSON.parse(await fs.readFile(new URL('./startup-pins.json',import.meta.url),'utf8'));

export function selectStartup(archive, record) {
    assert.equal(exactPins.length,16);
    assert.equal(new Set(exactPins.map(r=>r.path)).size,16);
    const opened = openWebArchiveBytes(archive, record);
    try {
        const files = exactPins.map(row => {
            assert.match(row.path,/^(?:index\.html|app-icon\.(?:ico|png|svg)|assets\/[A-Za-z0-9_-]+\.(?:js|css))$/);
            const bytes = opened.read(row.path);
            assert.equal(bytes.length,row.bytes);
            assert.equal(sha(bytes),row.sha256);
            return {row,bytes};
        });
        return {archiveSHA256:opened.inspection().archiveSHA256,files};
    } finally {
        opened.releaseBytes();
    }
}

async function main([root,tree,out]) {
    assert(process.argv.length===5 && process.env.GITHUB_ACTIONS==='true');
    assert.equal(out,path.resolve(out));
    const expected = {scope:'web',version:'0.6.0',sourceCommit:process.env.GITHUB_SHA,
        sourceTree:tree,runId:process.env.GITHUB_RUN_ID,runAttempt:process.env.GITHUB_RUN_ATTEMPT,jobKey:process.env.GITHUB_JOB};
    const read = async (name,cap)=>(await readStableArtifactFile(root,name,cap,fs)).bytes;
    const record=parseWebArchiveBuildRecord(await read('web-build.json',16*1024**2),expected);
    assert.equal(record.releaseAcceptance,false);
    const sidecar=await read(record.archive.name+'.sha256',1024);
    assert.equal(sidecar.toString('ascii'),record.archive.sha256+'  '+record.archive.name+'\n');
    assert.equal(sha(sidecar),record.checksum.sha256);
    const selected=selectStartup(await read(record.archive.name,128*1024**2),record);
    await fs.mkdir(out,{mode:0o700});
    await fs.mkdir(path.join(out,'members/assets'),{recursive:true,mode:0o700});
    for(const {row,bytes} of selected.files) {
        await fs.writeFile(path.join(out,'members',row.path),bytes,{flag:'wx',mode:0o400});
    }
    await fs.writeFile(path.join(out,'selected.json'),JSON.stringify({tag:'v0.6.0-hosted-diagnostic',
        sourceCommit:expected.sourceCommit, archiveSHA256:selected.archiveSHA256,
        files:selected.files.map(f=>f.row),releaseAcceptance:false})+'\n',{flag:'wx',mode:0o400});
    console.log('same_job_exact_zip_startup_subset_prepared');
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
