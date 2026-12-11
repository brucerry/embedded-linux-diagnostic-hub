import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
const here=path.dirname(fileURLToPath(import.meta.url));
const oldRoot='/workspace/shared/recover-1717.IoRYHN/hub';
const repo=process.env.HUB_SHORT_SOURCE??oldRoot;
assert.ok(path.isAbsolute(repo));
const scratch=process.env.HUB_SHORT_WORK??tmpdir();
assert.ok(path.isAbsolute(scratch));
const stage=await mkdtemp(path.join(scratch,'hub-short-ssh-portable.'));
const sha=x=>createHash('sha256').update(x).digest('hex');
const sources={
    'private-ssh-renderer.mjs':'515eb491dca04dc1c790bb68b3770295a148930cec723f3bfbe88ee07c7df8f3',
    'assemble-private-ssh-app.mjs':'f7ddf13afa6eb7dcae22861883b97680f003444171b55a3767a8fe95f155722c',
    'private-linux-ui-launch.mjs':'9b1e966880f651593976b3c90845d6bed2828137cc8624180c7dae6bce3b6487',
    'native-ack-snapshot-bundle.mjs':'93638f3ee38815c80d13ea4ab98645065f4cca031f6afc4c864c5a3bb436c69d',
    'native-ack-witness.mjs':'b4e0eaaf9450807342f524fe3c1216a7d0b231a6c8ca85b15548f275ae19f6d0',
    'native-loss-ui-append.ts':'8210d6a2ca9914854164efbf9cb25faa68a9a41190b4368844841ee5f8a18279',
    'native-loss-runner.mjs':'ea61ca8f7b941f6edb7474b49920bc60ede99f2cdfa1faeec451f6a195564262',
    'native-loss-drop-gate.mjs':'28409b44eaa340cf1aa5cb499fb20800247ecdd46775137ef0ad7447094422e7',
    'private-ui-target.ts':'fc104264a91a3b4fb428975c22e5d5ea03cdfb2187dca8c45e87463e844280cd',
    'prefix-target.ts':'de1bb24e614c1b307ec5e9630c923f07a9446a38eb6e9abd8a28e4f64b805704',
    'strict-loss.mjs':'ce4754dd1a9f701b6baca367daab87c27f389e5a6f730de1e266908a69e80393',
};
for(const [file,expected] of Object.entries(sources)){
    let src=await readFile(path.join(here,file),'utf8');
    assert.equal(sha(src),expected,file);
    if(file==='prefix-target.ts'){
        src=src.replaceAll(oldRoot,repo);
        src=src.replace("from 'ssh2'",'from '+JSON.stringify(path.join(repo,'node_modules/ssh2/lib/index.js')));
    }else{
        src=src.replaceAll("'"+oldRoot+"'",JSON.stringify(repo));
    }
    if(file==='private-ssh-renderer.mjs')src=src.replace("'/workspace/shared/hub-short-ssh-renderer.'",JSON.stringify(path.join(stage,'renderer.')));
    if(file==='assemble-private-ssh-app.mjs')src=src
        .replace("'/workspace/shared/hub-short-ssh-renderer.wQiFtD'","required('HUB_SHORT_RENDERER')")
        .replace("'/workspace/shared/hub-short-ssh-app.'",JSON.stringify(path.join(stage,'app.')))
        .replace("assert.equal(sha(await readFile(path.join(renderer,'index.html'))),pins.ui);","assert.equal(sha(await readFile(path.join(renderer,'index.html'))),required('HUB_SHORT_RENDERER_SHA'));");
    if(file==='private-linux-ui-launch.mjs')src=src
        .replace("'/workspace/shared/hub-short-ssh-app.q4P99g'","required('HUB_SHORT_BUILT_APP')")
        .replace("'fc12b3ba1f71b20c1828a3fae43900820dbee453745caca390e39aad8a224fb1'","required('HUB_SHORT_RECEIPT_SHA')");
    if(/HUB_SHORT_(RENDERER|BUILT_APP)/.test(src))src+="\nfunction required(name){const value=process.env[name];assert.ok(value,name+' is required');return value;}\n";
    await writeFile(path.join(stage,file),src,{mode:0o600,flag:'wx'});
}
console.log(stage);
