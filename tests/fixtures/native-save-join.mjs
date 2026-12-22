import assert from 'node:assert/strict';

// Diagnostic ordering only. All ports must be owned by trusted test main.
export function createNativeSaveJoin(readLive) {
    let first;
    let id;
    let saved = false;
    let poisoned = false;
    let checking = false;
    let finished = false;
    function same(live, expected) {
        for (const k of ['owner','frame','host','profile']) {
            assert.ok(expected[k] && typeof expected[k] === 'object');
            assert.equal(live[k],expected[k],k);
        }
    }
    function idle() {
        const live=readLive();
        same(live,first);
        assert.deepEqual([live.router,live.registry,live.readers,live.writers,live.pins],
            ['idle','idle',0,0,0]);
    }
    function usable() {assert.ok(!poisoned && !checking && !finished);}
    return Object.freeze({
        admitted(request, identity) {
            usable();
            try {
                assert.equal(id,undefined);
                assert.equal(request.format,'json');
                assert.ok(Number.isSafeInteger(request.id) && request.id>0);
                const live=readLive();
                same(live,identity);
                assert.equal(live.router,'active');
                first=Object.freeze({...identity});
                id=request.id;
            } catch(error) {poisoned=true;throw error;}
        },
        settled(result, requestId) {
            usable();
            try {
                assert.ok(id!==undefined && !saved);
                assert.equal(requestId,id);
                assert.equal(result,'saved');
                idle();
                saved=true;
            } catch(error) {poisoned=true;throw error;}
        },
        async finish(checkFile) {
            usable();checking=true;
            try {
                assert.ok(saved);
                idle();
                await checkFile();
                idle();
                finished=true;
                return Object.freeze({requestId:id, diagnostic:true, measuredCoverage:false});
            } catch(error) {poisoned=true;throw error;}
            finally {checking=false;}
        },
    });
}
