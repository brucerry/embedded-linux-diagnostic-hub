'use strict';
// Schema-only probe check, independent of process/dispatch proof. No raw data
// may leave the diagnostic parent. Windows no-reparse/native custody remains a prerequisite.
const fs=require('node:fs');const path=require('node:path');const {read}=require('./location-prebind.cjs');
const eq=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.toLowerCase()===b.toLowerCase();
function fields(bytes,max){if(!Buffer.isBuffer(bytes)||bytes.length<2||bytes.length>max||bytes.length%2||bytes[0]!==255||bytes[1]!==254)throw Error('ini-format');const text=new TextDecoder('utf-16le',{fatal:true}).decode(bytes.subarray(2));const lines=text.split('\r\n');if(lines.shift()!=='[setup]'||lines.pop()!=='')throw Error('ini-shape');const out=Object.create(null);for(const line of lines){const m=/^([A-Za-z][A-Za-z0-9]*)=([^\x00-\x1f\x7f-\x9f]*)$/.exec(line);if(!m||Object.hasOwn(out,m[1]))throw Error('ini-field');out[m[1]]=m[2];}return out;}
function exactKeys(obj,keys){if(Object.keys(obj).sort().join(',')!==[...keys].sort().join(','))throw Error('ini-keys');}
function checkRequest(bytes,expected){const x=fields(bytes,16384);exactKeys(x,['operation','root','token','consent','startMenu','desktop','launch','uninstaller']);if(!eq(x.root,expected.root)||!eq(x.uninstaller,path.win32.join(expected.namespace,'Uninstall Diagnostic Hub.exe')))throw Error('request-destination');for(const [k,v] of Object.entries({operation:'probe',token:'',consent:'0',startMenu:'1',desktop:'0',launch:'0'}))if(x[k]!==v)throw Error('request-choice');return true;}
function missing(p){try{fs.lstatSync(p);return false;}catch(e){if(e.code==='ENOENT')return true;throw Error('namespace-unverified');}}
function assertFreshChannel(namespace,target){for(const p of [path.join(namespace,'setup-request.ini'),path.join(namespace,'setup-response.ini'),target])if(!missing(p))throw Error('channel-not-fresh');return true;}
function stableRequest(namespace,expected){const p=path.join(namespace,'setup-request.ini'),item=read(p,16384,true);return checkRequest(item.body,expected);}
function probeToken(bytes) {
    const response = fields(bytes, 65536);
    if (
        response.product !== 'DiagnosticHub' ||
        response.ok !== '1' ||
        response.state !== 'new' ||
        !/^[a-f0-9]{64}$/.test(response.reviewToken ?? '')
    ) throw Error('probe-token');
    return response.reviewToken;
}

function classifySetupFailure(bytes) {
    const response = fields(bytes, 65536);
    exactKeys(response, ['product', 'ok', 'message']);
    if (response.product !== 'DiagnosticHub' || response.ok !== '0' || !response.message)
        throw Error('failure-response');
    // Emit only these fixed categories. Error text can contain paths and command arguments.
    const message = response.message;
    const timeout = /^Windows PowerShell timed out during the ([a-z ]+)\.$/.exec(message);
    if (timeout) {
        const categories = new Map([
            ['privilege check', 'privilege-timeout'],
            ['setup owner check', 'owner-timeout'],
            ['running process check', 'process-census-timeout'],
            ['successor window check', 'successor-timeout'],
            ['uninstall registration read', 'registry-read-timeout'],
            ['uninstall registration write', 'registry-write-timeout'],
            ['uninstall registration removal', 'registry-remove-timeout'],
        ]);
        return categories.get(timeout[1]) ?? 'other';
    }
    if (/\bCurrentUser\.OpenSubKey\(/.test(message)) return 'registry-read';
    if (/\bCurrentUser\.CreateSubKey\(/.test(message)) return 'registry-write';
    if (/\bCurrentUser\.DeleteSubKey\(/.test(message)) return 'registry-remove';
    if (/\bGet-CimInstance Win32_Process\b/.test(message)) return 'process-census';
    if (message === 'Cannot attest setup process.' || /\bGet-Process -Id /.test(message))
        return 'owner-identity';
    if (message === 'Windows Setup could not verify running Diagnostic Hub processes.')
        return 'native-process-census';
    if (message === 'Windows Setup could not inspect the current-user uninstall registration.')
        return 'native-registry-read';
    if (message === 'Close this installation before setup; no process will be terminated.') return 'busy-live';
    if (message === 'The app became active during setup. Close it and review again.') return 'busy-became-active';
    if (message === 'Installation state changed or that maintenance action is unavailable. Review again.')
        return 'review-state';
    if (/^spawnSync [^\r\n]+\\powershell\.exe ETIMEDOUT$/i.test(message))
        return 'powershell-timeout';
    if (message === 'Windows PowerShell executable is unavailable or invalid.')
        return 'powershell-image';
    if (message === 'Windows system directory is unavailable or invalid.') return 'system-directory';
    if (message === 'Run setup as your ordinary user, without administrator elevation.')
        return 'standard-user';
    if (/^Setup channel (?:directory|file|requires)\b/.test(message)) return 'setup-channel';
    return 'other';
}

function currentInstallFailure(namespace, expected) {
    const requestPath = path.join(namespace, 'setup-request.ini');
    const before = read(requestPath, 16384, true);
    const request = fields(before.body, 16384);
    exactKeys(request, ['operation', 'root', 'token', 'consent', 'startMenu', 'desktop', 'launch', 'uninstaller']);
    if (
        !eq(request.root, expected.root) ||
        !eq(request.uninstaller, path.win32.join(namespace, 'Uninstall Diagnostic Hub.exe')) ||
        request.operation !== 'install' || request.consent !== '1' || request.token !== expected.token ||
        request.startMenu !== '1' || request.desktop !== '0' || request.launch !== '0'
    ) throw Error('install-request');
    const response = read(path.join(namespace, 'setup-response.ini'), 65536, true);
    if (response.sha256 === expected.probeSHA256 || read(requestPath, 16384).sha256 !== before.sha256)
        throw Error('changed');
    return classifySetupFailure(response.body);
}

function repairPacket(namespace, root) {
    const requestPath = path.join(namespace, 'setup-request.ini');
    const responsePath = path.join(namespace, 'setup-response.ini');
    const before = read(requestPath, 16384, true);
    const request = fields(before.body, 16384);
    exactKeys(request, ['operation', 'root', 'token', 'consent', 'startMenu', 'desktop', 'launch', 'uninstaller']);
    if (!eq(request.root,root) || !eq(request.uninstaller,path.win32.join(namespace,'Uninstall Diagnostic Hub.exe')) ||
        request.operation !== 'repair' || !/^[a-f0-9]{64}$/.test(request.token) || request.consent !== '1' ||
        request.startMenu !== '1' || request.desktop !== '0' || request.launch !== '0') throw Error('repair-request');
    const response = read(responsePath, 65536, true);
    if (read(requestPath, 16384).sha256 !== before.sha256 || read(responsePath, 65536).sha256 !== response.sha256)
        throw Error('changed');
    return { body:response.body, token:request.token };
}

function currentRepairFailure(namespace, root) {
    return classifySetupFailure(repairPacket(namespace,root).body);
}

function currentRepairResult(namespace, expected) {
    const repair = repairPacket(namespace, expected.root);
    const response = fields(repair.body, 65536);
    if (response.ok === '0') return classifySetupFailure(repair.body);
    if (response.product !== 'DiagnosticHub' || response.ok !== '1' ||
        !eq(response.root,expected.root) || !eq(response.profile,expected.profile)) throw Error('repair-response');
    if (response.state === 'owned' && response.reviewToken === repair.token &&
        response.candidateVersion === expected.version && response.installedVersion === expected.version)
        return 'prior-probe';
    exactKeys(response,['product','ok','root','installationId','version','profile','previousRetained','launchRequested','message','warnings']);
    if (response.installationId !== expected.installationId || response.version !== expected.version ||
        response.previousRetained !== 'true' || response.launchRequested !== 'false' ||
        response.message !== 'Operation completed.') throw Error('repair-response');
    return 'repair-success';
}

module.exports={checkRequest,assertFreshChannel,stableRequest,probeToken,classifySetupFailure,currentInstallFailure,currentRepairFailure,currentRepairResult};
