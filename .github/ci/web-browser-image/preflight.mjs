import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const entries = new Map([
    ['chromium-1243', 'chrome-linux64/chrome'],
    ['chromium_headless_shell-1243', 'chrome-headless-shell-linux64/chrome-headless-shell'],
    ['firefox-1543', 'firefox/firefox'],
    ['webkit-2359', 'pw_run.sh'],
]);

export function verifyProc(uid, euid, status, info) {
    assert(uid > 0 && uid === euid, 'expected unprivileged nonroot');
    const fields = new Map();
    for (const line of status.split('\n')) {
        const match = /^(CapEff|CapPrm|CapAmb|NoNewPrivs|Seccomp):\s*(\S+)\s*$/.exec(line);
        if (!match) continue;
        assert(!fields.has(match[1]), 'duplicate status field');
        fields.set(match[1], match[2]);
    }
    for (const key of ['CapEff', 'CapPrm', 'CapAmb']) {
        assert(/^0+$/.test(fields.get(key) ?? ''), key + ' not zero');
    }
    assert.equal(fields.get('NoNewPrivs'), '1', 'no-new-privileges absent');
    assert.equal(fields.get('Seccomp'), '2', 'seccomp filter absent');

    const mounts = new Map();
    for (const line of info.trimEnd().split('\n')) {
        const pair = line.split(' - ');
        const left = pair[0].split(' ');
        assert(pair.length === 2 && left.length >= 6 && pair[1].split(' ').length >= 3, 'invalid mountinfo');
        const point = left[4].replace(/\\([0-7]{3})/g, (_, octal) => String.fromCharCode(parseInt(octal, 8)));
        if (point !== '/' && point !== '/ms-playwright' && !point.startsWith('/ms-playwright/')) continue;
        assert(!mounts.has(point), 'ambiguous browser mount');
        const flags = left[5].split(',');
        assert(flags.includes('ro') !== flags.includes('rw'), 'ambiguous mount mode');
        mounts.set(point, flags.includes('ro'));
    }
    assert(mounts.has('/') && (mounts.get('/ms-playwright') ?? mounts.get('/')), 'browser root writable');
    for (const [point, readonly] of mounts) {
        if (point.startsWith('/ms-playwright/')) assert(readonly, 'browser submount writable');
    }
}

export function verifyLayout(root) {
    assert.equal(fs.realpathSync(root), root, 'redirected browser root');
    for (const child of fs.readdirSync(root)) {
        if (/^(chromium-|chromium_headless_shell-|firefox-|webkit-)/.test(child)) {
            assert(entries.has(child), 'mixed browser revisions');
        }
    }
    for (const [name, relative] of entries) {
        const parts = [name, ...relative.split('/')];
        let current = root;
        for (const [index, part] of parts.entries()) {
            current = path.join(current, part);
            const stat = fs.lstatSync(current);
            if (index === parts.length - 1) {
                assert(stat.isFile(), 'entrypoint not a regular file');
                fs.accessSync(current, fs.constants.X_OK);
            } else {
                assert(stat.isDirectory(), 'redirected browser entrypoint');
            }
        }
    }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    verifyProc(process.getuid(), process.geteuid(), fs.readFileSync('/proc/self/status', 'utf8'),
        fs.readFileSync('/proc/self/mountinfo', 'utf8'));
    verifyLayout('/ms-playwright');
    console.log('pinned_browser_image_preflight_only_complete');
}
