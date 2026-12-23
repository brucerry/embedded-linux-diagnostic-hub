'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { terminalCategory, workerEnvironment } = require('./busy-only.cjs');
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
    assert.equal(classify({line:''}), 'native-busy-worker-witness-empty');
    for (const line of [positive, positive+'\n'+positive+'\n', positive+'\nprivate-path',
                        positive+'\r\n\r\n', refused+'\n/owned/path'])
        assert.equal(classify({line}), 'native-busy-worker-witness-other');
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

test('owned worker environment pins console-routing opt-out only', () => {
    const inherited = {
        WINDIR:'trusted', temp:'owned', localAppData:'owned',
        ELECTRON_NO_ATTACH_CONSOLE:'foreign', electron_no_attach_console:'lower',
        ELECTRON_RUN_AS_NODE:'1', NODE_OPTIONS:'unsafe',
        ELECTRON_ENABLE_LOGGING:'1', PATH:'foreign',
    };
    assert.deepEqual(workerEnvironment(inherited), {
        WINDIR:'trusted', temp:'owned', localAppData:'owned', ELECTRON_NO_ATTACH_CONSOLE:'1',
    });
    assert.equal(classify({line:'',stderr:true}), 'native-busy-worker-stderr');
    assert.equal(classify({line:'',exitCode:1,closeCode:1}), 'native-busy-worker-exit');
    assert.equal(classify({line:'',exitCode:0,closeCode:1}), 'native-busy-worker-retirement');
});
