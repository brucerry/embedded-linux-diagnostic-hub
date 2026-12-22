import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import * as fs from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { chromium } from 'playwright';

const fixedBrowserTestCsp = "default-src 'self'; script-src 'self'; connect-src 'self' https: ws://127.0.0.1:5173; object-src 'none'; base-uri 'self'";
const payload = 'owned-public-tls-capability';
let phase = 'admission';
let privateRoot;

function native(cmd, args, cwd) {
    const observed = spawnSync(cmd, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'],
        encoding: 'utf8', maxBuffer: 32768, timeout: 8000 });
    assert.equal(observed.status, 0);
    assert.equal(observed.signal, null);
    assert.equal(observed.error, undefined);
    return observed.stdout;
}
const ordinary = (p) => Promise.all([once(p, 'exit'), once(p, 'close')]);
function document(route) {
    const script = '/client.js';
    assert.match(route, /^https?:\/\/127\.0\.0\.1:[1-9][0-9]{3,4}\/probe$/);
    return '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' +
        fixedBrowserTestCsp + '"><title>TLS capability only</title><button id="probe" data-target="' +
        route + '">Probe</button><output id="result"></output><script src="' + script + '"></script>';
}
const client = String.raw`
const button = document.querySelector('#probe');
button.addEventListener('click', async () => {
    try {
        const response = await fetch(button.dataset.target, {
            method:'POST', credentials:'omit',
            headers:{Authorization:'Bearer public-capability-only','Content-Type':'application/json'},
            body:'{}',
        });
        document.querySelector('#result').textContent =
            response.ok && await response.text() === 'owned-public-tls-capability' ? 'expected' : 'rejected';
    } catch {
        document.querySelector('#result').textContent = 'rejected';
    }
});
`;
async function binding(server) {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const a = server.address();
    assert.equal(a.address, '127.0.0.1');
    assert.ok(Number.isSafeInteger(a.port) && a.port >= 1024 && a.port <= 65535);
    return a.port;
}
function closeServer(server) {
    return new Promise((yes,no) => server.close((err) => err ? no(err) : yes()));
}
const response = (res, status, body = '', headers = {}) =>
    res.writeHead(status, { Connection:'close', 'Cache-Control':'no-store', ...headers }).end(body);

async function withBrowser(home, test) {
    const temp = path.join(home, 'tmp');
    await fs.mkdir(temp, { mode: 0o700 });
    const prior = process.env.TMPDIR;
    process.env.TMPDIR = temp;
    let browserServer;
    try {
        browserServer = await chromium.launchServer({
        headless: true, host: '127.0.0.1', chromiumSandbox: true, channel: 'chromium',
        env: {
            PATH: '/usr/bin:/bin', HOME: home, XDG_CONFIG_HOME: path.join(home, 'config'),
            XDG_DATA_HOME: path.join(home, 'data'), XDG_CACHE_HOME: path.join(home, 'cache'),
            TMPDIR: temp, LANG: 'C.UTF-8',
        },
        });
    } finally {
        if (prior === undefined) delete process.env.TMPDIR;
        else process.env.TMPDIR = prior;
    }
    const child = browserServer.process();
    const done = ordinary(child);
    void done.catch(() => {});
    let browser, context, page;
    let first;
    try {
        assert.ok(child.pid > 1 && child.exitCode === null && child.signalCode === null);
        assert.ok(child.spawnargs.every((arg) =>
            !/^--(?:no-sandbox|disable-setuid-sandbox|ignore-certificate-errors(?:-spki-list)?|disable-web-security|allow-insecure-localhost)(?:=|$)/.test(arg)));
        const profiles = child.spawnargs.filter((arg) => arg.startsWith('--user-data-dir='));
        assert.equal(profiles.length, 1);
        const profile = profiles[0].slice('--user-data-dir='.length);
        assert.ok(profile.startsWith(temp + '/'));
        assert.equal(await fs.realpath(profile), profile);
        const endpoint = new URL(browserServer.wsEndpoint());
        assert.equal(endpoint.protocol, 'ws:');
        assert.equal(endpoint.hostname, '127.0.0.1');
        browser = await chromium.connect(endpoint.toString());
        context = await browser.newContext();
        page = await context.newPage();
        await test(page);
    } catch (error) {
        first = error;
    } finally {
        for (const close of [page, context, browser, browserServer]) {
            if (!close) continue;
            try { await close.close(); } catch (error) { first ??= error; }
        }
        try { assert.deepEqual(await done, [[0, null], [0, null]]); }
        catch (error) { first ??= error; }
    }
    if (first !== undefined) throw first;
}

async function main() {
    assert.ok(process.getuid() > 0 && process.getuid() === Number(process.env.RUNNER_UID));
    assert.equal(await fs.readlink('/proc/self/ns/net'), process.env.CONFIGURED_NET_NS);
    assert.notEqual(process.env.CONFIGURED_NET_NS, process.env.HOST_NET_NS);
    const temp = await fs.realpath(process.env.RUNNER_TEMP);
    assert.equal(temp, process.env.RUNNER_TEMP);
    const isOwner = await fs.stat(temp);
    assert.equal(isOwner.uid, process.getuid());
    assert.equal(isOwner.mode & 0o022, 0);
    const root = await fs.mkdtemp(path.join(temp, 'hub-tls-capability-'));
    await fs.chmod(root, 0o700);
    privateRoot = root;
    const trusted = path.join(root, 'trusted'), empty = path.join(root, 'empty');
    await fs.mkdir(trusted, { mode: 0o700 });
    await fs.mkdir(empty, { mode: 0o700 });

    phase = 'scoped-certificate-preparation';
    const certutil = await fs.realpath(process.env.HUB_PRIVATE_CERTUTIL);
    assert.ok(certutil === '/usr/bin/certutil' || certutil.startsWith(temp + '/hub-nss-tools/'));
    const openssl = await fs.realpath('/usr/bin/openssl');
    const extra = ['-days','1','-sha256'];
    native(openssl, ['req','-x509','-newkey','rsa:2048','-nodes', ...extra,
        '-subj','/CN=Ephemeral isolated Chromium capability root',
        '-addext','basicConstraints=critical,CA:TRUE,pathlen:0',
        '-addext','keyUsage=critical,keyCertSign,cRLSign',
        '-keyout','root.key','-out','root.pem'], root);
    for (const [label,san] of [['correct','IP:127.0.0.1'],['wrong','DNS:negative.invalid']]) {
        await fs.writeFile(path.join(root,label + '.ext'),
            'basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nsubjectAltName=' + san + '\n',
            { flag:'wx', mode:0o600 });
        native(openssl, ['req','-new','-newkey','rsa:2048','-nodes',
            '-subj','/CN=Ephemeral loopback endpoint','-keyout',label+'.key','-out',label+'.csr'], root);
        native(openssl, ['x509','-req','-in',label+'.csr','-CA','root.pem','-CAkey','root.key',
            '-set_serial','0x'+randomBytes(16).toString('hex'),...extra,
            '-extfile',label+'.ext','-out',label+'.pem'], root);
    }
    native(openssl, ['verify','-CAfile','root.pem','-verify_ip','127.0.0.1','correct.pem'], root);
    for (const home of [trusted, empty]) {
        const parent = path.join(home, '.pki'), db = path.join(parent, 'nssdb');
        await fs.mkdir(parent, {mode:0o700});
        await fs.mkdir(db, {mode:0o700});
        native(certutil,['-N','--empty-password','-d','sql:'+db],root);
        if (home === trusted)
            native(certutil,['-A','-d','sql:'+db,'-n','owned-capability-root','-t','C,,','-i',path.join(root,'root.pem')],root);
        const rows = native(certutil,['-L','-d','sql:'+db],root);
        assert.equal(rows.includes('owned-capability-root'),home === trusted);
    }
    const credentials = async (label) => ({
        key: await fs.readFile(path.join(root, label + '.key')),
        cert: await fs.readFile(path.join(root, label + '.pem')),
    });
    let exactOrigin, routes, goodOptions=0, badOptions=0, posts=0, wrongTLSRequests=0, plaintextRequests=0;
    const valid = https.createServer(await credentials('correct'), (req,res) => {
        if (req.url === '/cert-check' && req.method === 'GET') return response(res,200,'cert-ok');
        if (req.url !== '/probe') return response(res,404);
        if (req.headers.origin !== exactOrigin) {
            if (req.method === 'OPTIONS') badOptions++;
            return response(res,403);
        }
        if (req.method === 'OPTIONS') {
            goodOptions++;
            if (req.headers['access-control-request-method'] !== 'POST' ||
                req.headers['access-control-request-headers'] !== 'authorization,content-type')
                return response(res,400);
            return response(res,204,'',{
                'Access-Control-Allow-Origin': exactOrigin, 'Access-Control-Allow-Methods':'POST',
                'Access-Control-Allow-Headers':'Authorization, Content-Type', Vary:'Origin',
            });
        }
        if (req.method !== 'POST' || req.headers.authorization !== 'Bearer public-capability-only')
            return response(res,400);
        posts++;
        req.resume();
        return response(res,200,payload,{'Access-Control-Allow-Origin':exactOrigin,Vary:'Origin'});
    });
    const wrong = https.createServer(await credentials('wrong'), (_req,res) => {
        wrongTLSRequests++;
        return response(res,200,payload);
    });
    const plaintext = http.createServer((_req,res) => {
        plaintextRequests++;
        return response(res,200,payload);
    });
    const preview = () => http.createServer((req,res) => {
        if (req.url === '/client.js') return response(res,200,client,{'Content-Type':'application/javascript'});
        const route = routes.get(req.url);
        if (!route) return response(res,404);
        return response(res,200,document(route),{'Content-Type':'text/html; charset=utf-8'});
    });
    const pageOrigin = preview(), wrongOrigin = preview();
    const servers = [valid,wrong,plaintext,pageOrigin,wrongOrigin];
    try {
        phase = 'private-listeners';
        const [port,wrongPort,plainPort,pagePort,wrongPagePort] = await Promise.all(servers.map(binding));
        exactOrigin = 'http://127.0.0.1:' + pagePort;
        const wrongSite = 'http://127.0.0.1:' + wrongPagePort;
        const rightTls = 'https://127.0.0.1:' + port;
        const wrongTls = 'https://127.0.0.1:' + wrongPort;
        routes = new Map([
            ['/trusted',rightTls+'/probe'], ['/plaintext','http://127.0.0.1:'+plainPort+'/probe'],
        ]);
        const check = async (page, url, wanted) => {
            assert.ok((await page.goto(url, {timeout:5000})).ok());
            await page.locator('#probe').click({timeout:5000});
            await page.waitForFunction((value) =>
                document.querySelector('#result')?.textContent === value,wanted,{timeout:5000});
        };
        await withBrowser(trusted, async (page) => {
            phase = 'chromium-trusted-ip-and-exact-origin';
            await check(page,exactOrigin+'/trusted','expected');
            assert.deepEqual([goodOptions,posts],[1,1]);
            phase = 'chromium-wrong-origin-refusal';
            await check(page,wrongSite+'/trusted','rejected');
            assert.deepEqual([badOptions,posts],[1,1]);
            phase = 'chromium-plaintext-csp-refusal';
            await check(page,exactOrigin+'/plaintext','rejected');
            assert.equal(plaintextRequests,0);
            phase = 'chromium-wrong-hostname-refusal';
            await assert.rejects(page.goto(wrongTls+'/cert-check',{timeout:5000}),
                /ERR_CERT_COMMON_NAME_INVALID/);
            assert.equal(wrongTLSRequests,0);
        });
        await withBrowser(empty, async (page) => {
            phase = 'chromium-untrusted-ca-refusal';
            await assert.rejects(page.goto(rightTls+'/cert-check',{timeout:5000}),
                /ERR_CERT_AUTHORITY_INVALID/);
        });
        phase = 'private-listener-ordinary-close';
    } finally {
        await Promise.all(servers.filter((s)=>s.listening).map(closeServer));
    }

}

let failed = false;
try {
    await main();
} catch {
    failed = true;
    console.error('WEB_ISOLATED_HTTPS_CAPABILITY=failed PHASE=' + phase);
} finally {
    if (privateRoot) {
        try {
            assert.equal(await fs.realpath(privateRoot), privateRoot);
            assert.equal((await fs.lstat(privateRoot)).uid, process.getuid());
            // Explicit key/CSR/certificate cleanup applies even on a failed capability check.
            // It does not signal browsers, fabricate retirement, or touch inherited trust.
            for (const leaf of ['root.key','root.pem','correct.key','correct.csr','correct.pem','correct.ext',
                'wrong.key','wrong.csr','wrong.pem','wrong.ext'])
                try { await fs.unlink(path.join(privateRoot,leaf)); }
                catch (error) { if (error.code !== 'ENOENT') throw error; }
            if (!failed) await fs.rm(privateRoot,{ recursive:true, force:false });
        } catch {
            failed = true;
            console.error('WEB_ISOLATED_HTTPS_CAPABILITY=failed PHASE=private-input-cleanup');
        }
    }
}
if (failed) process.exitCode = 1;
else console.log('WEB_ISOLATED_HTTPS_CAPABILITY=passed PRODUCT_TEST=false');
