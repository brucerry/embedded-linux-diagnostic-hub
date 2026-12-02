"""Verify native same-version no-menu repair of an isolated, confirmed installation."""
import hashlib, json, os, re, runpy, socket
from pathlib import Path
root = Path('/home/hub-install-ci')
result = root/'result'
target = root/'apps/Diagnostic-Hub'

def main():
    transition = runpy.run_path(str(root/'transition.py'))
    bounded, payload, operation, mark = (transition[k] for k in ('bounded', 'payload', 'operation', 'mark'))
    assert os.getuid() == os.geteuid() == 21394 and os.environ['HOME'] == str(root)
    assert Path('/proc').stat().st_uid == 0
    assert os.readlink('/proc/self/ns/net') != os.environ['OUTER_NETNS']
    assert [name for _, name in socket.if_nameindex()] == ['lo']
    assert (result/'stage.txt').read_text().strip() == 'passed'
    assert (result/'firstboot-stage.txt').read_text().strip() == 'firstboot-passed'
    assert (result/'busy-stage.txt').read_text().strip() == 'busy-passed'
    mark('repair-entered')
    exact = json.loads(bounded(root/'envelope/diagnostic-hub-setup-payload.json', 65536))
    assert exact['version'] == transition['B']
    payload(target, exact)
    prior = target.stat()
    name = transition['name']
    raw = bounded(target/name, 8192)
    install_id = json.loads(raw)['installationId']
    assert re.fullmatch(r'[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}', install_id)
    profile = root/'config/DiagnosticHub/profiles'/install_id
    assert profile.resolve() == profile and profile.is_dir() and profile.stat().st_uid == 21394
    report = profile/'repair-report.md'
    original_report = b'# Disposable repair fixture\n'
    with report.open('xb') as out:
        out.write(original_report)
        out.flush()
        os.fsync(out.fileno())
    cfg = root/'config/sentinel'
    saved_config = bounded(cfg, 128)
    work = target.parent/('.DiagnosticHub-maintenance-' + hashlib.sha256(str(target).encode()).hexdigest()[:20])
    live, completed = work/'journal.json', work/'completed-journal.json'
    original_journal = bounded(completed, 8192)
    assert not live.exists() and not live.is_symlink()
    operation('repair', exact['version'], profile)
    candidate = target.stat()
    payload(target, exact)
    assert (candidate.st_dev, candidate.st_ino) != (prior.st_dev, prior.st_ino)
    pending = json.loads(bounded(live, 8192))
    tx = pending['transactionId']
    assert re.fullmatch(r'[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}', tx)
    assert pending['phase'] == 'candidate-active'
    assert pending['installationId'] == install_id
    assert pending['candidateSHA256'] == pending['previousSHA256']
    previous, stage = work/('previous-'+tx), work/('stage-'+tx)
    payload(previous, exact)
    retained = previous.stat()
    assert (retained.st_dev, retained.st_ino) == (prior.st_dev, prior.st_ino)
    assert bounded(previous/name, 8192) == raw
    assert json.loads(bounded(target/name, 8192))['installationId'] == install_id
    assert not stage.exists() and not stage.is_symlink()
    assert bounded(completed, 8192) == original_journal
    assert bounded(report, 128) == original_report and bounded(cfg, 128) == saved_config
    digest = lambda b: hashlib.sha256(b).hexdigest()
    receipt = {
        'schemaVersion': 1, 'releaseAcceptance': False, 'helperExit': 0,
        'manifestSHA256': digest(bounded(target/'.diagnostic-hub-release.json', 65536)),
        'preRepairInstallationRecordSHA256': digest(raw),
        'repairedInstallationRecordSHA256': digest(bounded(target/name, 8192)),
        'completedJournalSHA256': digest(original_journal),
        'transcriptSHA256': digest(bounded(result/'repair-transcript', 32768)),
        'originalPayloadRetained': True, 'candidateReplaced': True,
        'installationIdentityPreserved': True, 'exactPayloadsVerified': True,
        'reportPreserved': True, 'profileSentinelPreserved': True,
        'helperRetiredAndEndpointRebound': True, 'offlineLoopbackOnly': True,
    }
    with (result/'repair-receipt.json').open('x') as out:
        json.dump(receipt, out)
    mark('repair-passed')

if __name__ == '__main__':
    main()
