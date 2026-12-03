import test from 'node:test';
import assert from 'node:assert/strict';
import {verify} from './check.mjs';

const expected={challenge:'a'.repeat(64),userSid:'S-1-5-21-11-22-33-1001',
    setupSHA256:'b'.repeat(64),appSHA256:'c'.repeat(64),payloadManifestSHA256:'d'.repeat(64)};
const token={userSid:expected.userSid,isElevated:false,hasAdministratorsSid:false,elevationType:1,integrityRid:8192};
const fixture={challenge:expected.challenge,source:'d883ccc7af6c95bd2510eda1b1bbe9ab91bee330',
    venue:'disposable-github-hosted-windows-x64',manifestSHA256:expected.payloadManifestSHA256,
    setup:{pid:321,createdFileTime:'134800000000000000',imageSHA256:expected.setupSHA256,token,exitCode:0},
    app:{pid:432,createdFileTime:'134800000200000000',imageSHA256:expected.appSHA256,token,exitCode:0},
    perUserInstallVerified:true,payloadInventoryVerified:true,ownedWindowReady:true,ownedProcessesRetired:true,releaseAcceptance:false};
test('plausible receipt validates shape, not real runner acceptance',()=>assert.equal(verify(expected,fixture).releaseAcceptance,false));
for(const [label,mutate,reason] of [
    ['stale nonce',r=>r.challenge='f'.repeat(64),/stale/],
    ['wrong Setup bytes',r=>r.setup.imageSHA256='f'.repeat(64),/wrong running image/],
    ['wrong app user',r=>r.app.token.userSid='S-1-5-21-11-22-33-1002',/wrong process account/],
    ['elevated app',r=>r.app.token.isElevated=true,/elevated token/],
    ['administrator group present even if filtered',r=>r.app.token.hasAdministratorsSid=true,/administrator membership/],
    ['split token',r=>r.setup.token.elevationType=3,/split or elevated/],
    ['high integrity',r=>r.app.token.integrityRid=12288,/non-medium/],
    ['helper left alive',r=>r.ownedProcessesRetired=false,/true/],
    ['release claim',r=>r.releaseAcceptance=true,/preflight cannot publish/],
]) test('refuses '+label,()=>{const r=JSON.parse(JSON.stringify(fixture)); mutate(r); assert.throws(()=>verify(expected,r),reason);});
