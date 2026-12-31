"""Read back managed AppImage observations from an authenticated Actions carrier."""

import hashlib
import json
import re
import signal
import sys
from pathlib import Path, PurePosixPath
from zipfile import ZipFile

APPIMAGE = 'Diagnostic-Hub-linux-x64.AppImage'
FOLDER = 'Diagnostic-Hub-linux-x64.tar.gz'
PAYLOAD = ('diagnostic-hub', 'resources/app.asar')
REPO_ID = 1405501450
EMPTY_NAMESPACE = {'forcedCleanup': False, 'onlyObserverPID': 1, 'remainingDescendants': 0}


def stamp(data):
    return {'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest()}


def file_stamp(value):
    size, digest = value['bytes'], value['sha256']
    assert type(size) is int and size > 0 and re.fullmatch('[a-f0-9]{64}', digest)
    return {'bytes': size, 'sha256': digest}


def success(case, operation):
    assert case['confirmationSubmitted'] is True and case['exitCode'] == 0
    assert case['operation'] == operation


def launch(case, installed):
    closed = case['normalClose']
    assert closed == {'exitCode': 0, 'launchGroupGone': True}
    assert case['privateNamespaceImmediatelyAfterClose'] == EMPTY_NAMESPACE
    busy = case['busyRefusal']
    assert busy['operation'] == 'uninstall-current' and busy['exitCode'] == 78
    assert busy['confirmationSubmitted'] is False and busy['installedUnchanged'] is True
    held, released = case['activityHeld'], case['activityReleased']
    assert held['probeExitCode'] == 75 and released == {**held, 'probeExitCode': 0}
    runtime = case['exactRuntime']
    assert runtime['appimage'] == installed['payload'][APPIMAGE]
    assert set(runtime['liveFiles']) == set(runtime['extractedIndependentReference']) == set(PAYLOAD)
    for file in PAYLOAD:
        assert file_stamp(runtime['liveFiles'][file]) == runtime['extractedIndependentReference'][file]
    window = case['window']
    outer, main = window['outer'], window['main']
    assert window['width'] > 0 and window['height'] > 0 and window['sampleColors'] > 1
    assert window['extractionMode'] == 'extract-and-run' and main['parent'] == outer['pid']
    assert outer['pid'] != main['pid'] and int(outer['startTicks']) <= int(main['startTicks'])
    for identity, evidence in [(outer, runtime['appimage']), (main, runtime['liveFiles']['diagnostic-hub'])]:
        assert identity['dev'] == evidence['dev'] and identity['ino'] == evidence['ino']
    outer_path = PurePosixPath(outer['exe'])
    assert outer_path.is_absolute() and outer_path.name == APPIMAGE and outer_path.parent.name == 'installed'
    return {file: file_stamp(runtime['liveFiles'][file]) for file in PAYLOAD}


def replacement(effect, old, version, package):
    current = effect['active']
    assert current['version'] == version and file_stamp(current['payload'][APPIMAGE]) == package
    assert current['transactionId'] != old['transactionId']
    assert current['installationId'] == old['installationId']
    assert effect['retainedPrevious'] == old
    assert current['menu'] and old['menu']
    return current


def profile(archive, evidence, operation):
    assert evidence['scope'] == operation + '-profile'
    for role in ('knownHosts', 'updateReport'):
        before, after = evidence['before'][role], evidence['after'][role]
        data = []
        for label, witness in [('before', before), ('after', after)]:
            assert witness['name'] == f'{label}-{role}.json'
            raw = archive.read(f'{operation}-profile/{witness["name"]}')
            assert stamp(raw) == file_stamp(witness)
            data.append(raw)
        assert data[0] == data[1]
        value = json.loads(data[0])
        if role == 'knownHosts':
            assert re.fullmatch(r'SHA256:[A-Za-z0-9+/]{43}', value['example.invalid:22'])
        else:
            assert value['application'] == 'Diagnostic Hub' and value['results'] and value['summary']


def replay(carrier, metadata, expected):
    assert metadata['workflow_run']['repository_id'] == metadata['workflow_run']['head_repository_id'] == REPO_ID
    assert metadata['workflow_run']['id'] == int(expected['runId'])
    assert not metadata['expired'] and carrier.stat().st_size == metadata['size_in_bytes'] <= 4 * 1024 ** 2
    assert metadata['digest'] == 'sha256:' + stamp(carrier.read_bytes())['sha256']
    with ZipFile(carrier) as archive:
        members = archive.infolist()
        assert 0 < len(members) <= 128 and sum(m.file_size for m in members) <= 4 * 1024 ** 2
        assert len({m.filename for m in members}) == len(members)
        report = json.loads(archive.read('managed-appimage-diagnostic.json'))
        for key in ('runId', 'runAttempt', 'sourceCommit'):
            assert report[key] == expected[key]
        assert report['kind'] == 'linux-managed-appimage-native-lifecycle-diagnostic'
        assert report['status'] == 'diagnostic-complete' and report['releaseAcceptance'] is False
        host = report['host']
        assert host['uid'] > 0 and host['privateNamespaceBefore'] == host['privateNamespaceAfter'] == EMPTY_NAMESPACE
        assert re.fullmatch(r'net:\[\d+\]', host['netNamespace'])
        cases = report['cases']
        initial, repair, update = (cases[x] for x in ('install', 'repair', 'distinctUpdate'))
        removal, recovery = (cases[x] for x in ('uninstall', 'interruptedRecovery'))
        for operation in (initial['source'], removal['source'], recovery['source'], update['candidateSource']):
            assert operation['version'] == expected['version'] and operation['sourceCommit'] == expected['sourceCommit']
            assert operation['exactInputs'] == expected['artifacts']
        for role, operation in [(initial, 'install'), (repair, 'repair'), (update, 'update'),
                                (removal, 'uninstall-current'), (recovery['resumed'], 'uninstall-current')]:
            success(role, operation)
        assert removal['absentAfter'] == {'ownedMenu': True, 'payload': True}
        installed = initial['installed']
        candidate = expected['artifacts'][APPIMAGE]
        assert installed['version'] == expected['version'] and installed['menu']
        assert file_stamp(installed['payload'][APPIMAGE]) == candidate
        runtime = launch(cases['launch'], installed)
        replacement(repair, installed, '0.6.0', candidate)
        assert update['predecessorSource']['version'] == '0.5.99'
        prior = update['predecessorSource']['exactInputs'][APPIMAGE]
        assert prior != candidate and update['prior']['version'] == '0.5.99'
        assert file_stamp(update['prior']['payload'][APPIMAGE]) == prior
        previous = replacement(update['predecessorRepair'], update['prior'], '0.5.99', prior)
        successor = replacement(update, previous, '0.6.0', candidate)
        assert update['successorLaunch']['privateNamespaceBeforeLaunch'] == EMPTY_NAMESPACE
        assert launch(update['successorLaunch'], successor) == runtime
        for name, effect in [('repair', repair), ('update', update)]:
            profile(archive, effect['savedProfileFiles'], name)
            remove = effect['uninstall']
            assert remove['currentAbsent'] is True and remove['ownedMenuAbsent'] is True
            assert remove['journalsPreserved'] is True and effect['preservation'] == remove['preservation']
        cut = recovery['interrupted']
        interruption = cut['interruption']
        assert cut['exitCode'] == -signal.SIGKILL and interruption['signal'] == signal.SIGKILL
        assert interruption['ownedSessionGone'] is True
        progress, final = interruption['progress'], recovery['finalProgress']
        assert progress == interruption['progressAfterExit'] and progress['phase'] == 'deleting'
        assert final['index'] > progress['index'] and final['phase'] == 'complete' and final['menu'] == 'removed'
        assert final['snapshotSHA256'] == progress['snapshotSHA256'] == interruption['snapshot']['sha256']
        assert 'Linux installer child refused' in archive.read('lifecycle-busy-uninstall.log').decode()
        assert 'Linux current payload and reviewed menu shortcut removed' in archive.read('recovery-resume-uninstall.log').decode()
    return {**expected, 'carrierId': metadata['id'], 'carrierSHA256': metadata['digest'][7:],
            'runtimeFiles': runtime, 'status': 'managed-appimage-diagnostic-replayed', 'releaseAcceptance': False}


if __name__ == '__main__':
    archive_file, metadata_file, expected_file = map(Path, sys.argv[1:])
    print(json.dumps(replay(archive_file, json.loads(metadata_file.read_text()), json.loads(expected_file.read_text()))))
