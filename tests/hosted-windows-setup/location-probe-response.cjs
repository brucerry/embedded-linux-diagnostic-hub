'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const equal = (a, b) =>
    typeof a === 'string' && typeof b === 'string' && a.toLowerCase() === b.toLowerCase();
function parseProbe(bytes, expected) {
    assert.ok(
        Buffer.isBuffer(bytes) &&
            bytes.length <= 65536 &&
            bytes.length >= 2 &&
            bytes.length % 2 === 0 &&
            bytes[0] === 255 &&
            bytes[1] === 254,
    );
    const lines = bytes.subarray(2).toString('utf16le').split('\r\n');
    assert.equal(lines.shift(), '[setup]');
    assert.equal(lines.pop(), '');
    const result = Object.create(null);
    for (const l of lines) {
        const m = /^([A-Za-z][A-Za-z0-9]*)=([^\x00-\x1f\x7f-\x9f]*)$/.exec(l);
        assert.ok(m && !Object.hasOwn(result, m[1]));
        result[m[1]] = m[2];
    }
    assert.equal(result.product, 'DiagnosticHub');
    if (result.ok === '0') {
        assert.deepEqual(Object.keys(result).sort(), ['message', 'ok', 'product']);
        return /^spawnSync powershell\.exe ENOENT$/.test(result.message)
            ? 'powershell-not-found'
            : 'worker-refused';
    }
    assert.equal(result.ok, '1');
    const keys = [
        'product',
        'ok',
        'root',
        'state',
        'installedVersion',
        'candidateVersion',
        'actions',
        'profile',
        'reviewToken',
        'options',
        'needsRepair',
        'caninstall',
        'canlaunch',
        'canrepair',
        'canupdate',
        'canrollback',
        'canfinalize',
        'canfinishremove',
        'startMenu',
        'desktop',
        'launch',
        'message',
    ];
    assert.deepEqual(Object.keys(result).sort(), keys.sort());
    assert.ok(equal(result.root, expected.root) && equal(result.profile, expected.profile));
    for (const [k, v] of Object.entries({
        state: 'new',
        installedVersion: '',
        candidateVersion: expected.version,
        actions: 'install',
        options: '[object Object]',
        needsRepair: 'false',
        caninstall: '1',
        canlaunch: '0',
        canrepair: '0',
        canupdate: '0',
        canrollback: '0',
        canfinalize: '0',
        canfinishremove: '0',
        startMenu: '1',
        desktop: '0',
        launch: '0',
        message: 'Ready for a new current-user installation.',
    }))
        assert.equal(result[k], v);
    assert.match(result.reviewToken, /^[a-f0-9]{64}$/);
    return 'new-probe-returned';
}
module.exports = { parseProbe };
