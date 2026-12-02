"""Exercise the packaged no-menu removal on a freshly confirmed disposable install."""
import errno
import hashlib
import json
import os
from pathlib import Path
import pty
import re
import runpy
import select
import socket
import stat
import time

ROOT = Path('/home/hub-install-ci')
TARGET = ROOT/'apps/Diagnostic-Hub'
RESULT = ROOT/'result'
ENTRY = ROOT/'envelope/app/resources/linux-setup-install.sh'
PROMPT_END = b'Enter/cancel leaves everything unchanged: '
SUCCESS = (b'Linux current no-menu payload removed. Settings, reports, original transaction '
           b'records and any completed Finalize ledger are retained.')
RETAINED = b'Linux setup stopped with retained unresolved ownership.'


def review(target, version, profile):
    return (f'\nDiagnostic Hub Linux setup\nOperation: uninstall-current\nApplication: {target}'
            f'\nInstalled version: {version}\nSettings/reports retained: {profile}'
            '\nOnly this current no-menu payload is removed. '
            'Original transaction records are retained, including any completed initial Finalize journal. '
            'Prior recovery payloads are not removed.'
            '\nType "apply menu" or "apply no-menu" to apply this operation; '
            'Enter/cancel leaves everything unchanged: ').encode()


def validate_prompt(raw, expected):
    assert raw.replace(b'\r\n', b'\n') == expected, 'unexpected native removal review'


def digest(data):
    return hashlib.sha256(data).hexdigest()


def stage(name):
    assert re.fullmatch(r'remove-[a-z-]{3,40}', name)
    (RESULT/'remove-stage.txt').write_text(name+'\n')


def missing(path):
    return not path.exists() and not path.is_symlink()


def directory(path):
    observed = path.lstat()
    assert stat.S_ISDIR(observed.st_mode) and observed.st_uid == 21394 and path.resolve() == path
    return observed.st_dev, observed.st_ino


def invoke_removal(profile, version):
    expected = review(TARGET, version, profile)
    pid, master = pty.fork()
    if not pid:
        os.execve(str(ENTRY), [str(ENTRY), '--install-directory', str(TARGET), '--version',
                             version, '--operation', 'uninstall-current', '--terminal',
                             '--no-menu', '--no-launch'], os.environ.copy())
    os.set_blocking(master, False)
    stage('remove-submitted')
    deadline = time.monotonic() + 130
    transcript = bytearray()
    consent = eof = False
    code = None
    while time.monotonic() < deadline and not (eof and code is not None):
        if code is None:
            child, status = os.waitpid(pid, os.WNOHANG)
            if child:
                code = os.waitstatus_to_exitcode(status)
        if not eof and select.select([master], [], [], .10)[0]:
            try:
                data = os.read(master, 4096)
            except OSError as e:
                if e.errno != errno.EIO:
                    raise
                data = b''
            if not data:
                eof = True
            transcript.extend(data)
            assert len(transcript) <= 32768
        elif eof:
            time.sleep(.03)
        if RETAINED in transcript:
            stage('remove-retained-after-consent' if consent else 'remove-retained-before-consent')
            break
        if not consent and PROMPT_END in transcript:
            validate_prompt(bytes(transcript), expected)
            assert os.write(master, b'apply no-menu\n') == 14
            consent = True
            stage('remove-consented')
    assert consent and eof and code == 0 and transcript.count(SUCCESS) == 1
    assert RETAINED not in transcript
    os.close(master)
    assert missing(Path('/proc')/str(pid))
    stage('remove-helper-retired')
    return bytes(transcript)


def main():
    assert os.getuid() == os.geteuid() == 21394 and os.environ['HOME'] == str(ROOT)
    assert Path('/proc').stat().st_uid == 0
    assert os.readlink('/proc/self/ns/net') != os.environ['OUTER_NETNS']
    assert [name for _, name in socket.if_nameindex()] == ['lo']
    stage('remove-entered')
    transition = runpy.run_path(str(ROOT/'transition.py'))
    bounded, payload, rebind = (transition[k] for k in ('bounded', 'payload', 'rebind'))
    assert bounded(RESULT/'stage.txt', 128).strip() == b'passed'
    assert bounded(RESULT/'firstboot-stage.txt', 128).strip() == b'firstboot-passed'
    exact = json.loads(bounded(ROOT/'envelope/diagnostic-hub-setup-payload.json', 65536))
    assert exact['version'] == transition['B'] == '0.6.0'
    assert exact['sourceCommit']=='2192dccd5eb17772f632e64d27ead4a6698a51d1'
    payload(TARGET, exact)
    root_identity = directory(TARGET)
    manifest = bounded(TARGET/'.diagnostic-hub-release.json', 65536)
    install_record = bounded(TARGET/'.diagnostic-hub-installation.json', 8192)
    install_id = json.loads(install_record)['installationId']
    assert re.fullmatch(r'[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}', install_id)
    profile = ROOT/'config/DiagnosticHub/profiles'/install_id
    profile_identity = directory(profile)
    work = TARGET.parent/('.DiagnosticHub-maintenance-' + digest(str(TARGET).encode())[:20])
    removal = work.with_name(work.name+'-uninstall')
    original = bounded(work/'completed-journal.json', 8192)
    journal = json.loads(original)
    assert journal['phase'] == 'candidate-active' and journal['previousSHA256'] is None
    assert missing(work/'journal.json') and missing(removal)
    old_maintenance = directory(work)
    report = profile/'uninstall-report.md'
    settings = ROOT/'config/sentinel'
    original_settings = bounded(settings, 128)
    sample = b'# Disposable uninstall report\n'
    profile_config = profile/'uninstall-settings.json'
    config_sample = b'{"fixture":true}\n'
    for path, content in ((report, sample), (profile_config, config_sample)):
        with path.open('xb') as f:
            f.write(content)
            f.flush()
            os.fsync(f.fileno())
    stage('remove-initial-confirmed')
    transcript = invoke_removal(profile, exact['version'])
    assert missing(TARGET) and missing(work) and missing(removal/'payload')
    assert directory(profile) == profile_identity
    assert bounded(settings, 128) == original_settings and bounded(report, 128) == sample
    assert bounded(profile_config, 128) == config_sample
    assert directory(removal/'original-maintenance') == old_maintenance
    assert bounded(removal/'original-maintenance/completed-journal.json', 8192) == original
    assert not list((removal/'disposal').iterdir())
    raw_snapshot = bounded(removal/'snapshot.json', 65536*6+131072)
    snapshot = json.loads(raw_snapshot)
    progress = json.loads(bounded(removal/'state.json',8192))
    assert progress == dict(schemaVersion=1, snapshotSHA256=digest(raw_snapshot),
                            phase='complete', index=len(snapshot['entries']), leaf='source')
    assert snapshot['root'] == str(TARGET) and len(snapshot['entries']) > len(exact['files'])
    assert (snapshot['entries'][-1]['dev'], snapshot['entries'][-1]['ino']) == root_identity
    rebind()
    data = dict(schemaVersion=1, kind='linux-folder-remove-diagnostic', releaseAcceptance=False,
                helperExit=0, settingsAndReportPreserved=True, originalJournalPreserved=True,
                payloadAbsent=True, emptyDisposal=True, helperRetiredAndEndpointRebound=True,
                manifestSHA256=digest(manifest), installationRecordSHA256=digest(install_record),
                completedJournalSHA256=digest(original), transcriptSHA256=digest(transcript),
                removalSnapshotSHA256=digest(raw_snapshot))
    with (RESULT/'remove-receipt.json').open('x') as out:
        json.dump(data, out)
    stage('remove-passed')


if __name__ == '__main__':
    main()
