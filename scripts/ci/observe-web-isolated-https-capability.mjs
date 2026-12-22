import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import * as fs from 'node:fs/promises';
import http from 'node:http';
import { openWebPairTlsBoundary } from '../lib/web-pair-tls-boundary.mjs';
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
    assert.match(route, /^https:\/\/127\.0\.0\.1:[1-9][0-9]{3,4}$/);
    return '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' +
        fixedBrowserTestCsp + '"><title>TLS capability only</title><button id="probe" data-target="' +
        route + '">Probe</button><output id="result"></output><script src="' + script + '"></script>';
}
const client = String.raw`
const button=document.querySelector('#probe');
const id='A'.repeat(32);
button.addEventListener('click',async()=>{
    const call=async(method,path,want)=>{
        const headers={Authorization:'Bearer public-capability-only'};
        if(method==='POST') headers['Content-Type']='application/json';
        const result=await fetch(button.dataset.target+path,{
            method,headers,credentials:'omit',...(method==='POST'?{body:'{}'}:{})
        });
        if(result.status!==want || await result.text()!=='owned-public-tls-capability') throw Error('fixed test result mismatch');
    };
    try {
        await call('GET','/api/health',200);
        await call('POST','/api/fingerprint',200);
        await call('POST','/api/sessions',201);
        await Promise.all([call('POST','/api/sessions/'+id+'/snapshot',200),call('POST','/api/sessions/'+id+'/clock',200)]);
        await call('DELETE','/api/sessions/'+id,200);
        document.querySelector('#result').textContent='expected';
    } catch { document.querySelector('#result').textContent='rejected'; }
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
    let boundary, exactOrigin;
    const status = new Map([
        ['GET /api/health',200], ['POST /api/fingerprint',200], ['POST /api/sessions',201],
        ['POST /api/sessions/'+'A'.repeat(32)+'/snapshot',200],
        ['POST /api/sessions/'+'A'.repeat(32)+'/clock',200],
        ['DELETE /api/sessions/'+'A'.repeat(32),200],
    ]);
    const observed = new Map();
    const backend = http.createServer((req,res) => {
        const method = req.method==='OPTIONS' ? req.headers['access-control-request-method'] : req.method;
        const route=method+' '+req.url;
        if (req.headers.origin!==exactOrigin || !status.has(route)) return response(res,403);
        const id=req.method==='OPTIONS' ? 'OPTIONS '+route : route;
        observed.set(id,(observed.get(id)??0)+1);
        req.resume();
        const cors={'Access-Control-Allow-Origin':exactOrigin,Vary:'Origin'};
        if(req.method==='OPTIONS') return response(res,204,'',{
            ...cors,'Access-Control-Allow-Methods':method,'Access-Control-Allow-Headers':'Authorization, Content-Type',
        });
        if(req.headers.authorization!=='Bearer public-capability-only') return response(res,401);
        return response(res,status.get(route),payload,cors);
    });
    const preview=http.createServer((req,res)=>{
        if(req.url==='/client.js') return response(res,200,client,{'Content-Type':'application/javascript'});
        if(req.url==='/') return response(res,200,document(boundary.url),{'Content-Type':'text/html; charset=utf-8'});
        return response(res,404);
    });
    const servers=[backend,preview];
    try {
        const [backendPort,previewPort]=await Promise.all(servers.map(binding));
        exactOrigin='http://127.0.0.1:'+previewPort;
        const allowed=new Set(['tls-protocol','listener-error','request-nonpass','await-listener-callback',
            'listener-callback-error','await-handler-socket-joins','prior-failure','assert-retirement']);
        boundary=await openWebPairTlsBoundary({
            ...await credentials('correct'),origin:exactOrigin,upstreamPort:backendPort,
            observeClose(value) { assert.ok(allowed.has(value)); console.log('TLS_CLOSE_PHASE='+value); },
        });
        await withBrowser(trusted,async(page)=>{
            phase='browser-stock-shaped-https';
            assert.ok((await page.goto(exactOrigin+'/',{timeout:5000})).ok());
            await page.locator('#probe').click({timeout:5000});
            await page.waitForFunction(()=>document.querySelector('#result')?.textContent==='expected',null,{timeout:18000});
            for(const item of status.keys()){
                assert.equal(observed.get(item),1);
                assert.equal(observed.get('OPTIONS '+item),1);
            }
            assert.equal(observed.size,12);
            phase='boundary-close-while-browser-alive';
            const result=await boundary.close();
            assert.deepEqual(result,{requests:12,rejected:0,sockets:0,handlers:0,closeCallbacks:1,
                credentialsRetained:false,releaseAcceptance:false});
            assert.equal(page.isClosed(),false);
            assert.equal(await page.title(),'TLS capability only');
            console.log('TLS_BOUNDARY_WHILE_BROWSER_ALIVE=ordinary-close PRODUCT_TEST=false');
        });
    } finally {
        if (boundary) await boundary.close().catch(()=>{});
        await Promise.all(servers.filter(s=>s.listening).map(closeServer));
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
