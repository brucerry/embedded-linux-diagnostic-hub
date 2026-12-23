'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { terminalCategory } = require('./busy-only.cjs');
const positive = 'HUB_PACKAGED_WIN32_BUSY_OBSERVER positive=owned negative=unseen releaseAcceptance=false';
const refused = 'HUB_PACKAGED_WIN32_BUSY_OBSERVER_REFUSED releaseAcceptance=false';
const finished = {
    late:false, spawnError:false, streamError:false, stderr:false, overflow:false,
    exitCode:0, exitSignal:null, closeCode:0, closeSignal:null, line:positive+'\r\n',
};
const classify = (detail) => terminalCategory({ ...finished, ...detail });
test('only existing exact, clean zero results pass', () => {
    assert.equal(classify({}), null);
    assert.equal(classify({line:positive+'\n'}), null);
    for (const line of ['', positive, positive+'\n'+positive+'\n', positive+'\nprivate-path',
                        positive+'\r\n\r\n', refused+'\n/owned/path'])
        assert.equal(classify({line}), 'native-busy-worker-witness');
});
test('finite path distinguishes protected worker refusal from launch/transport/terminal', () => {
    for (const [d, expected] of [
        [{late:true},'deadline'],
        [{spawnError:true},'launch-event'],
        [{streamError:true},'stream'],
        [{stderr:true},'stderr'],
        [{overflow:true},'output-bound'],
        [{exitCode:undefined},'retirement'],
        [{exitCode:0,closeCode:1},'retirement'],
        [{exitSignal:'SIGTERM'},'retirement'],
        [{closeSignal:'SIGTERM'},'retirement'],
        [{exitCode:1,closeCode:1},'exit'],
        [{line:refused+'\n'},'refused'],
        [{line:refused+'\r\n',exitCode:1,closeCode:1},'refused'],
        [{line:refused+'\n',exitCode:0,closeCode:1},'retirement'],
        [{line:refused+'\nsecret',exitCode:1,closeCode:1},'exit'],
    ]) assert.equal(classify(d),'native-busy-worker-'+expected);
});
