import {verifyDirectDocumentResponses} from './correlation.mjs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const digest = (x) => createHash('sha256').update(x).digest('hex');

export async function readReloadDocument(page, initialResponse, selected, host) {
    // A separately admitted caller must own the page and contain the browser.
    assert.ok(Number.isSafeInteger(selected.documentBytes) && selected.documentBytes > 0 && selected.documentBytes <= 1048576);
    assert.match(selected.documentSHA256, /^[0-9a-f]{64}$/);
    const frame = page.mainFrame();
    function nav(response) {
        assert.ok(response, 'missing network navigation response');
        assert.equal(response.status(), 200);
        assert.equal(response.url(), selected.url);
        const request = response.request();
        assert.ok(request.isNavigationRequest(), 'not a navigation');
        assert.equal(request.frame(), frame, 'wrong navigation frame');
        assert.equal(request.redirectedFrom(), null, 'redirected navigation');
        assert.equal(request.method(), 'GET');
        assert.equal(request.resourceType(), 'document');
        return request;
    }
    async function verifyBody(response) {
        const data = await response.body();
        assert.ok(Buffer.isBuffer(data) && data.length === selected.documentBytes);
        assert.equal(response.fromServiceWorker(), false, 'worker response is not direct delivery');
        const sha256 = digest(data);
        assert.equal(sha256, selected.documentSHA256, 'wrong document bytes');
        return {sha256, fromServiceWorker: false,
            hostResponseId: await response.headerValue('x-hub-document-response')};
    }
    const original = nav(initialResponse);
    const first = await verifyBody(initialResponse);
    assert.equal(page.isClosed(), false);
    const successor = await page.reload({waitUntil:'load',timeout:15000});
    const fresh = nav(successor);
    assert.notEqual(fresh, original, 'no distinct document request');
    assert.notEqual(successor, initialResponse, 'replayed response');
    const second = await verifyBody(successor);
    assert.equal(page.mainFrame(), frame);
    assert.equal(page.url(), selected.url);
    assert.equal(page.isClosed(), false);
    const correlated = verifyDirectDocumentResponses([first, second], host.readDocumentResponses(), selected.documentSHA256);
    return {...correlated,distinctNavigationRequests:true, documentSHA256:selected.documentSHA256,
        controlsObserved:false, browserRetirement:'not_observed', releaseAcceptance:false};
}
