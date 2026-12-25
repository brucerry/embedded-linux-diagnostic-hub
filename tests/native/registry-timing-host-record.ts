// Pure host-after-build metadata renderer; no filesystem access, process, registry or authority.
// Must only be used after independently verified physical held package/profile/channel admission.
import { createHash } from 'node:crypto';
import { MAX_INSTALLATION_MANIFEST_BYTES, INSTALLATION_MANIFEST, INSTALLATION_RECORD, validateInstallationManifest } from '../../shared/installation';
import { SETUP_OWNER, SETUP_PAYLOAD, SETUP_UNINSTALLER } from '../../electron/installation-maintenance';
import { parseTimingAdmission, parseTimingGrant, type TimingSelection } from '../../electron/registry-timing-private';
type AfterBuild = Readonly<{
    nonce:string; pid:number; sourceCommit:string; version:string;
    selection: Omit<TimingSelection,'payloadSHA256'|'payloadBytes'|'probeToken'>;
}>;
const digest = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex');
function need(ok: boolean): asserts ok {
    if (!ok) throw Error('registry-timing-host-metadata-refused');
}
export function renderRegistryTimingRecord(sourceDescriptor: Buffer, selected: AfterBuild) {
    need(Buffer.isBuffer(sourceDescriptor) && sourceDescriptor.length > 0 &&
        sourceDescriptor.length <= MAX_INSTALLATION_MANIFEST_BYTES);
    const text = sourceDescriptor.toString('utf8');
    need(Buffer.from(text,'utf8').equals(sourceDescriptor));
    const candidate = validateInstallationManifest(JSON.parse(text));
    need(candidate.platform === 'win32' && candidate.arch === 'x64' &&
        candidate.layout === 'windows-nsis' && candidate.sourceCommit === selected.sourceCommit &&
        candidate.version === selected.version &&
        !candidate.files.some(file => [INSTALLATION_RECORD,INSTALLATION_MANIFEST,SETUP_OWNER,SETUP_PAYLOAD,SETUP_UNINSTALLER].includes(file.path)));
    const p = selected.selection;
    // Exact frozen SetupTransaction.probe fresh state formula. The expected token
    // is never copied from the worker response and only meaningful if host
    // independently admits both absent root and absent whole maintenance path.
    const probeToken = digest(JSON.stringify({
        root:p.root,digest:null,id:null,candidate:digest(JSON.stringify(candidate)),journal:null,
    }));
    const raw = Buffer.from(JSON.stringify({
        schema:1,nonce:selected.nonce,pid:selected.pid,
        requestPath:p.requestPath,responsePath:p.responsePath,root:p.root,parent:p.parent,
        parentDev:p.parentDev,parentIno:p.parentIno,home:p.home,appData:p.appData,
        executable:p.executable,sourceRoot:p.sourceRoot,payloadSHA256:digest(sourceDescriptor),
        payloadBytes:sourceDescriptor.length,probeToken,id:p.id,
    }),'utf8');
    const admitted = parseTimingAdmission(raw,selected.nonce,selected.pid);
    need(admitted.probeToken === probeToken && admitted.payloadSHA256 === digest(sourceDescriptor));
    const recordSHA256 = digest(raw);
    const grant = Buffer.from('HUB_REG_GRANT '+selected.nonce+' '+recordSHA256+'\n','ascii');
    need(parseTimingGrant(grant,selected.nonce) === recordSHA256);
    // Returned privately to the future exact host only. No output or source/process grant here.
    return { raw, recordSHA256, grant, probeToken };
}
