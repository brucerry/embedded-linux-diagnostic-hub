"""Bind one real folder-install observation to its build-only GitHub job."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys

CASE = 'linux-folder:install'
BUILD_SOURCE = '0f7ccb896f837d9551e374ec358a647166e263b6'
ARCHIVE = '76fc6884b3aeaa3eca4d9dd457628c1ba5881a316a185be025bd35c35000fe32'
# The preparer writes indented JSON with a newline; the installer writes compact JSON.
# Treat them as distinct byte identities even though their normalized content agrees.
DESCRIPTOR = '6d669a35023b4c81dfe99afe98820b31e8b169f60c7f15a2eb81fa9ad4314bc8'
INSTALLED_MANIFEST = '52568f8c9d5ba8ba90ff5f9d6197a79303c37ba578f3a1d4ff17032e76501a78'
EXE = '9155dd17c16f0edeaadb74db4fd91e2730511cca83e8b130d59bab57aa4d4e4b'
HEX = re.compile(r'[a-f0-9]{64}')
HEX40 = re.compile(r'[a-f0-9]{40}')
GITHUB_NUMBER = re.compile(r'[1-9][0-9]{0,31}')


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def hash_archive(path):
    h = hashlib.sha256()
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), 'rb') as src:
        before = os.fstat(src.fileno())
        require(stat.S_ISREG(before.st_mode) and before.st_nlink == 1
                and 0 < before.st_size <= 512 * 1024**2, 'archive type or size')
        count = 0
        for data in iter(lambda: src.read(1 << 20), b''):
            count += len(data)
            require(count <= before.st_size, 'archive grew')
            h.update(data)
        def identity(s):
            return s.st_dev, s.st_ino, s.st_size, s.st_mtime_ns, s.st_ctime_ns
        require(count == before.st_size and
                identity(before) == identity(os.fstat(src.fileno())) ==
                identity(path.stat(follow_symlinks=False)), 'archive changed while reading')
    require(h.hexdigest() == ARCHIVE, 'archive pin mismatch')
    return {'name': path.name, 'bytes': count, 'sha256': h.hexdigest()}


def bind(raw, archive, env, head, tree, source_tree):
    require(0 < len(raw) <= 8192, 'receipt byte bound')
    require(env.get('GITHUB_REF') == 'refs/heads/ci/linux-installer-preflight-20261201'
            and env.get('GITHUB_SHA') == head and re.fullmatch(r'[a-f0-9]{40}', head)
            and re.fullmatch(r'[a-f0-9]{40}', tree)
            and re.fullmatch(r'[a-f0-9]{40}', source_tree),
            'unexpected test branch or source')
    ids = [env.get(k, '') for k in ('GITHUB_RUN_ID', 'GITHUB_RUN_ATTEMPT')]
    require(all(GITHUB_NUMBER.fullmatch(v) for v in ids), 'unexpected CI run identity')
    p = json.loads(raw)
    require(isinstance(p, dict) and type(p.get('schemaVersion')) is int and p['schemaVersion'] == 1
            and p.get('sourceCommit') == BUILD_SOURCE
            and p.get('installedExecutableSHA256') == EXE
            and p.get('filesIndependentlyVerified') == 80 and p.get('durablePhase') == 'candidate-active'
            and type(p.get('helperExit')) is int and p['helperExit'] == 0, 'install metadata mismatch')
    require(p.get('preparedDescriptorSHA256') == DESCRIPTOR, 'prepared descriptor digest mismatch')
    require(p.get('installedManifestSHA256') == INSTALLED_MANIFEST, 'installed manifest digest mismatch')
    require(all(p.get(k) is True for k in (
        'installed', 'realPackagedEntry', 'explicitNoMenuConsent', 'childWaitedAndPTYEOF',
        'childReaped', 'ownershipEndpointReusable', 'metadataMatchesSource',
        'profileSentinelPreserved', 'noMenuOutput', 'originalManifestUnchanged')),
        'missing installation or process retirement observation')
    require(p.get('releaseAcceptance') is False and p.get('appLaunched') is False,
            'unexpected observation scope')
    for name in ('installedPayloadSHA256', 'transcriptSHA256', 'installationRecordSHA256'):
        require(isinstance(p.get(name), str) and HEX.fullmatch(p[name]), 'invalid observation digest')
    return {
        'schemaVersion': 1, 'kind': 'linux-folder-install-diagnostic', 'caseId': CASE,
        'workflowCommit': head, 'workflowTree': tree, 'buildSourceCommit': BUILD_SOURCE,
        'buildSourceTree': source_tree, 'runId': ids[0], 'runAttempt': ids[1],
        'package': archive, 'preparedDescriptorSHA256': DESCRIPTOR,
        'installedManifestSHA256': INSTALLED_MANIFEST, 'executableSHA256': EXE,
        'installedPayloadSHA256': p['installedPayloadSHA256'],
        'installationRecordSHA256': p['installationRecordSHA256'],
        'transcriptSHA256': p['transcriptSHA256'], 'nativeObservationSHA256': hashlib.sha256(raw).hexdigest(),
        'installedFiles': 80, 'installerExit': 0, 'processRetired': True,
        'releaseAcceptance': False, 'publicationAllowed': False,
    }


def bind_firstboot(raw, install, archive, env, head, tree, source_tree):
    require(0 < len(raw) <= 8192 and 0 < len(install) <= 8192, 'receipt byte bound')
    previous = json.loads(install)
    require(isinstance(previous, dict) and previous.get('kind') == 'linux-folder-install-diagnostic'
            and previous.get('caseId') == CASE and previous.get('package') == archive
            and previous.get('workflowCommit') == head == env.get('GITHUB_SHA')
            and previous.get('workflowTree') == tree
            and previous.get('buildSourceCommit') == BUILD_SOURCE
            and previous.get('buildSourceTree') == source_tree
            and previous.get('runId') == env.get('GITHUB_RUN_ID')
            and previous.get('runAttempt') == env.get('GITHUB_RUN_ATTEMPT')
            and env.get('GITHUB_REF') == 'refs/heads/ci/linux-installer-preflight-20261201'
            and previous.get('processRetired') is True
            and previous.get('publicationAllowed') is False
            and previous.get('releaseAcceptance') is False, 'wrong install evidence context')
    p = json.loads(raw)
    require(type(p) is dict and type(p.get('schemaVersion')) is int and p['schemaVersion'] == 1
            and type(p.get('helperExit')) is int and p['helperExit'] == 0
            and p.get('releaseAcceptance') is False, 'bad first boot observation')
    for field in ('installationRecordSHA256', 'completedJournalSHA256', 'transcriptSHA256'):
        require(isinstance(p.get(field), str) and HEX.fullmatch(p[field]), 'invalid first boot digest')
    require(p.get('manifestSHA256') == previous.get('installedManifestSHA256') == INSTALLED_MANIFEST
            and p['installationRecordSHA256'] == previous.get('installationRecordSHA256'),
            'first boot belongs to another installation')
    require(all(p.get(k) is True for k in (
        'offlineLoopbackOnly', 'installedAppObserved', 'helperReaped', 'appExited',
        'ordinaryCloseObserved', 'journalArchivedUnchanged', 'profileSentinelPreserved')),
        'missing first boot or process retirement observation')
    return {
        'schemaVersion': 1, 'kind': 'linux-folder-firstboot-diagnostic',
        'caseId': 'linux-folder:offline-launch', 'workflowCommit': head, 'workflowTree': tree,
        'buildSourceCommit': BUILD_SOURCE, 'buildSourceTree': source_tree,
        'runId': previous['runId'], 'runAttempt': previous['runAttempt'], 'package': archive,
        'installedManifestSHA256': INSTALLED_MANIFEST,
        'installationRecordSHA256': p['installationRecordSHA256'],
        'installReceiptSHA256': hashlib.sha256(install).hexdigest(),
        'completedJournalSHA256': p['completedJournalSHA256'],
        'transcriptSHA256': p['transcriptSHA256'],
        'nativeObservationSHA256': hashlib.sha256(raw).hexdigest(),
        'helperExit': 0, 'processesRetired': True, 'releaseAcceptance': False,
        'publicationAllowed': False,
    }


def bind_repair(raw, install, firstboot, archive, env, head, tree, source_tree):
    require(all(0 < len(x) <= 8192 for x in (raw, install, firstboot)), 'receipt byte bound')
    a, b = json.loads(install), json.loads(firstboot)
    require(type(a) is dict and type(b) is dict
            and a.get('kind') == 'linux-folder-install-diagnostic'
            and b.get('kind') == 'linux-folder-firstboot-diagnostic'
            and a.get('caseId') == CASE and b.get('caseId') == 'linux-folder:offline-launch'
            and b.get('installReceiptSHA256') == hashlib.sha256(install).hexdigest(),
            'wrong preceding evidence chain')
    expected = {'workflowCommit': head, 'workflowTree': tree, 'buildSourceCommit': BUILD_SOURCE,
                'buildSourceTree': source_tree, 'package': archive, 'installedManifestSHA256': INSTALLED_MANIFEST,
                'runId': env.get('GITHUB_RUN_ID', ''), 'runAttempt': env.get('GITHUB_RUN_ATTEMPT', ''),
                'releaseAcceptance': False, 'publicationAllowed': False}
    require(env.get('GITHUB_REF') == 'refs/heads/ci/linux-installer-preflight-20261201'
            and env.get('GITHUB_SHA') == head
            and all(GITHUB_NUMBER.fullmatch(expected[k]) for k in ('runId', 'runAttempt'))
            and all(record.get(k) == v for record in (a, b) for k, v in expected.items())
            and all(record.get(k) is False for record in (a, b) for k in ('releaseAcceptance', 'publicationAllowed'))
            and a.get('processRetired') is True and b.get('processesRetired') is True,
            'wrong repair run context')
    p = json.loads(raw)
    require(type(p) is dict and type(p.get('schemaVersion')) is int and p['schemaVersion'] == 1
            and type(p.get('helperExit')) is int and p['helperExit'] == 0
            and p.get('releaseAcceptance') is False, 'bad repair observation')
    for field in ('preRepairInstallationRecordSHA256', 'repairedInstallationRecordSHA256',
                  'completedJournalSHA256', 'transcriptSHA256'):
        require(isinstance(p.get(field), str) and HEX.fullmatch(p[field]), 'invalid repair digest')
    require(p.get('manifestSHA256') == INSTALLED_MANIFEST
            and p['preRepairInstallationRecordSHA256'] == a.get('installationRecordSHA256')
            == b.get('installationRecordSHA256')
            and p['completedJournalSHA256'] == b.get('completedJournalSHA256'),
            'repair does not match confirmed installation')
    require(all(p.get(k) is True for k in (
        'originalPayloadRetained', 'candidateReplaced', 'installationIdentityPreserved',
        'exactPayloadsVerified', 'reportPreserved', 'profileSentinelPreserved',
        'helperRetiredAndEndpointRebound', 'offlineLoopbackOnly')),
        'missing native repair observations')
    return {
        **expected, 'schemaVersion': 1, 'kind': 'linux-folder-repair-diagnostic',
        'caseId': 'linux-folder:repair', 'firstbootReceiptSHA256': hashlib.sha256(firstboot).hexdigest(),
        'installReceiptSHA256': hashlib.sha256(install).hexdigest(),
        'nativeObservationSHA256': hashlib.sha256(raw).hexdigest(),
        'repairedInstallationRecordSHA256': p['repairedInstallationRecordSHA256'],
        'completedJournalSHA256': p['completedJournalSHA256'],
        'transcriptSHA256': p['transcriptSHA256'], 'previousPayloadRetained': True,
        'profileAndReportPreserved': True, 'processRetired': True, 'helperExit': 0,
    }



def bind_busy(raw, install, firstboot, archive, env, head, tree, source_tree):
    require(all(0 < len(x) <= 8192 for x in (raw, install, firstboot)), 'receipt byte bound')
    a, b = json.loads(install), json.loads(firstboot)
    expected = {
        'workflowCommit': head, 'workflowTree': tree, 'buildSourceCommit': BUILD_SOURCE,
        'buildSourceTree': source_tree, 'package': archive,
        'installedManifestSHA256': INSTALLED_MANIFEST,
        'runId': env.get('GITHUB_RUN_ID', ''), 'runAttempt': env.get('GITHUB_RUN_ATTEMPT', ''),
        'releaseAcceptance': False, 'publicationAllowed': False,
    }
    require(env.get('GITHUB_REF') == 'refs/heads/ci/linux-installer-preflight-20261201'
            and env.get('GITHUB_SHA') == head
            and all(GITHUB_NUMBER.fullmatch(expected[k]) for k in ('runId', 'runAttempt'))
            and all(HEX40.fullmatch(x) for x in (head, tree, source_tree))
            and all(type(r) is dict and type(r.get('schemaVersion')) is int
                    and r['schemaVersion'] == 1
                    and all(r.get(k) == v for k, v in expected.items())
                    and all(r.get(k) is False for k in ('releaseAcceptance', 'publicationAllowed'))
                    for r in (a, b)), 'wrong busy run context')
    require(a.get('kind') == 'linux-folder-install-diagnostic' and a.get('caseId') == CASE
            and a.get('processRetired') is True
            and b.get('kind') == 'linux-folder-firstboot-diagnostic'
            and b.get('caseId') == 'linux-folder:offline-launch' and b.get('processesRetired') is True
            and b.get('installReceiptSHA256') == hashlib.sha256(install).hexdigest(),
            'wrong preceding evidence chain')
    p = json.loads(raw)
    require(type(p) is dict and type(p.get('schemaVersion')) is int and p['schemaVersion'] == 1
            and p.get('kind') == 'linux-folder-busy-diagnostic'
            and type(p.get('helperExit')) is int and p['helperExit'] == 78
            and p.get('releaseAcceptance') is False, 'bad busy refusal observation')
    for field in ('installationRecordSHA256', 'manifestSHA256', 'completedJournalSHA256',
                  'transcriptSHA256'):
        require(isinstance(p.get(field), str) and HEX.fullmatch(p[field]), 'invalid busy digest')
    require(p['manifestSHA256'] == INSTALLED_MANIFEST
            and p['installationRecordSHA256'] == a.get('installationRecordSHA256')
            == b.get('installationRecordSHA256')
            and p['completedJournalSHA256'] == b.get('completedJournalSHA256'),
            'busy refusal does not match confirmed installation')
    require(all(p.get(k) is True for k in (
        'appStayedOpenDuringRefusal', 'noConsentPrompt', 'installedAndMaintenanceUnchanged',
        'profileSentinelPreserved', 'ordinaryCloseObserved')), 'missing native busy observations')
    return {
        **expected, 'schemaVersion': 1, 'kind': 'linux-folder-busy-diagnostic',
        'caseId': 'linux-folder:busy-refusal', 'helperExit': 78,
        'installationRecordSHA256': p['installationRecordSHA256'],
        'completedJournalSHA256': p['completedJournalSHA256'],
        'installReceiptSHA256': hashlib.sha256(install).hexdigest(),
        'firstbootReceiptSHA256': hashlib.sha256(firstboot).hexdigest(),
        'nativeObservationSHA256': hashlib.sha256(raw).hexdigest(),
        'transcriptSHA256': p['transcriptSHA256'],
        'refusedBeforeConsent': True, 'statePreserved': True, 'ordinaryCloseObserved': True,
    }


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('archive', type=Path)
    cli.add_argument('output', type=Path)
    cli.add_argument('--firstboot-from', type=Path)
    following = cli.add_mutually_exclusive_group()
    following.add_argument('--repair-after', type=Path)
    following.add_argument('--busy-after', type=Path)
    args = cli.parse_args()
    if (args.repair_after or args.busy_after) and not args.firstboot_from:
        cli.error('--repair-after or --busy-after requires --firstboot-from')
    require(args.archive.name == 'Diagnostic-Hub-linux-x64.tar.gz', 'archive name differs')
    def git(*words):
        return subprocess.check_output(['/usr/bin/git', *words], text=True, timeout=8).strip()
    archive = hash_archive(args.archive)
    raw = sys.stdin.buffer.read(8193)
    context = (archive, os.environ, git('rev-parse', 'HEAD'), git('rev-parse', 'HEAD^{tree}'),
               git('rev-parse', BUILD_SOURCE + '^{tree}'))
    if args.firstboot_from:
        with args.firstboot_from.open('rb') as previous:
            install = previous.read(8193)
        after = args.repair_after or args.busy_after
        if after:
            binder = bind_repair if args.repair_after else bind_busy
            with after.open('rb') as preceding:
                result = binder(raw, install, preceding.read(8193), *context)
        else:
            result = bind_firstboot(raw, install, *context)
    else:
        result = bind(raw, *context)
    with args.output.open('x', encoding='utf-8') as dst:
        json.dump(result, dst, sort_keys=True, indent=2)
        dst.write('\n')
    print('Bound real folder lifecycle receipt to the build-only run; publication remains disabled.')


if __name__ == '__main__':
    main()
