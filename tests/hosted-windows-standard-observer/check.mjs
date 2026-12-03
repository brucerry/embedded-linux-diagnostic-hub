import assert from 'node:assert/strict';

const usual = /^S-1-5-21-(?:\d+-){3}\d+$/;
const sha = /^[a-f0-9]{64}$/;
export function verify(expected, receipt) {
    assert.match(expected.challenge, sha, 'challenge must be selected before launch');
    assert.match(expected.userSid, usual, 'require owned standard-user account SID');
    assert.match(expected.setupSHA256, sha, 'setup digest');
    assert.match(expected.appSHA256, sha, 'installed app digest');
    assert.match(expected.payloadManifestSHA256, sha, 'payload manifest digest');
    assert.equal(receipt.challenge, expected.challenge, 'stale receipt');
    assert.equal(receipt.source, 'd883ccc7af6c95bd2510eda1b1bbe9ab91bee330', 'wrong source');
    assert.equal(receipt.venue, 'disposable-github-hosted-windows-x64');
    assert.equal(receipt.manifestSHA256,expected.payloadManifestSHA256);
    for (const [name,digest] of [['setup',expected.setupSHA256],['app',expected.appSHA256]]) {
        const x=receipt[name];
        assert.ok(Number.isSafeInteger(x.pid)&&x.pid>0, 'process PID');
        assert.match(x.createdFileTime,/^[1-9][0-9]{15,19}$/, 'process creation identity');
        assert.equal(x.imageSHA256,digest,'wrong running image');
        assert.equal(x.token.userSid,expected.userSid,'wrong process account');
        assert.equal(x.token.isElevated,false,'elevated token');
        assert.equal(x.token.hasAdministratorsSid,false,'administrator membership, including deny-only');
        assert.equal(x.token.elevationType,1,'split or elevated token type');
        assert.equal(x.token.integrityRid,8192,'non-medium integrity');
        assert.equal(x.exitCode,0,'unclean exit');
    }
    assert.notEqual(receipt.setup.pid,receipt.app.pid,'process identity reused');
    assert.ok(BigInt(receipt.app.createdFileTime)>BigInt(receipt.setup.createdFileTime),'desktop app launch must follow Setup');
    assert.equal(receipt.perUserInstallVerified,true);
    assert.equal(receipt.payloadInventoryVerified,true);
    assert.equal(receipt.ownedWindowReady,true);
    assert.equal(receipt.ownedProcessesRetired,true);
    assert.equal(receipt.releaseAcceptance,false,'preflight cannot publish or qualify release');
    return {source:receipt.source,setupAndAppStandardUser:true,releaseAcceptance:false};
}
