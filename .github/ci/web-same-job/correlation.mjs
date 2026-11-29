import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

export function createDocumentLedger(expectedSHA256) {
    assert.match(expectedSHA256, /^[0-9a-f]{64}$/);
    const rows = [];
    const epoch = randomBytes(16).toString('hex');
    return {
        issue({method,path,sha256}) {
            assert.equal(method,'GET');
            assert.equal(path,'index.html');
            assert.equal(sha256,expectedSHA256);
            assert.ok(rows.length < 2, 'unexpected top-level document count');
            const id = epoch + '-' + (rows.length + 1);
            const row = {id,sha256,completed:false};
            rows.push(row);
            return {id, finish() { assert.equal(row.completed,false); row.completed=true; }};
        },
        read() { return rows.map(row=>({...row})); },
    };
}

export function verifyDirectDocumentResponses(responses, rows, selectedSHA256) {
    assert.match(selectedSHA256, /^[0-9a-f]{64}$/);
    assert.equal(responses.length,2);
    assert.equal(rows.length,2);
    assert.notEqual(rows[0].id, rows[1].id, 'one host response cannot satisfy two navigations');
    for (let i=0;i<2;i++) {
        const report = responses[i], row=rows[i];
        assert.equal(report.fromServiceWorker,false, 'worker response is not direct delivery');
        assert.equal(row.completed,true, 'host response did not finish');
        assert.match(row.id, /^[0-9a-f]{32}-[12]$/);
        assert.equal(report.hostResponseId,row.id, 'host response ID mismatch');
        assert.equal(row.sha256,selectedSHA256);
        assert.equal(report.sha256,selectedSHA256);
    }
    return {scope:'direct-document-delivery-consistent', nativeRunAuthenticated:false, releaseAcceptance:false};
}
