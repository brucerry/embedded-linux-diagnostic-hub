'use strict';
const assert = require('node:assert/strict');

function createLifetimeLedger({main, renderer}) {
    function validate(p) {
        assert.ok(p && Number.isSafeInteger(p.pid) && p.pid > 1);
        assert.match(String(p.start), /^[1-9][0-9]{0,23}$/);
        return `${p.pid}:${p.start}`;
    }
    const lifetime = [validate(main),validate(renderer)];
    assert.notEqual(main.pid,renderer.pid);
    let stage = 0, oldGeneration = '';
    const names = ['connected','server-loss','reconnected','disconnected'];
    return {
        record(name,sample) {
            assert.ok(stage < names.length && name === names[stage],'unexpected stage');
            assert.deepEqual([validate(sample.main),validate(sample.renderer)],lifetime,
                'main or renderer lifetime changed');
            assert.equal(sample.frameNavigations,0,'renderer navigated');
            assert.equal(sample.urlProtocol,'app:');
            const g = sample.generation;
            assert.equal(typeof g,'string');
            if (stage === 0 || stage === 2) {
                assert.ok(g.length > 0 && g.length <= 128,'missing or invalid SSH generation');
                if(stage===2) assert.notEqual(g,oldGeneration,'stale SSH generation');
                else oldGeneration=g;
            } else assert.equal(g,'','native SSH generation was not cleared');
            stage++;
        },
        finish() {
            assert.equal(stage,names.length,'incomplete native generation sequence');
            return {distinctGenerations:true,sameMainRendererLifetime:true,mainFrameNavigations:0};
        }
    };
}

function observeProductionPreload(app,page,procSample,initial) {
    const ledger=createLifetimeLedger(initial);
    let frameNavigations=0;
    const navigation=frame=>{ if(frame===page.mainFrame()) frameNavigations++; };
    page.on('framenavigated',navigation);
    return {
        async record(stage) {
            const [mainPid,rendererPid] = await app.evaluate(({BrowserWindow})=>{
                const matches=BrowserWindow.getAllWindows();
                if(matches.length!==1) throw Error('Expected one owned AppImage window');
                return [process.pid,matches[0].webContents.getOSProcessId()];
            });
            const generation=await page.evaluate(()=>{
                if(typeof window.diagnosticHub?.automationConnection!=='function')
                    throw Error('Production preload contract absent');
                return window.diagnosticHub.automationConnection();
            });
            const main={pid:mainPid,start:procSample(mainPid).start};
            const renderer={pid:rendererPid,start:procSample(rendererPid).start};
            ledger.record(stage,{main,renderer,frameNavigations,generation,urlProtocol:new URL(page.url()).protocol});
        },
        finish() {
            assert.equal(frameNavigations,0,'renderer navigated');
            return ledger.finish();
        },
        dispose() { page.off('framenavigated',navigation); }
    };
}
module.exports={createLifetimeLedger,observeProductionPreload};
