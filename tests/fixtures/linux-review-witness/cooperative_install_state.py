"""Admit only the original fresh-install journal for the cooperative guest."""
import hashlib
import re

from bridge import ROOT, UUID, document, require

TARGET = '/' + ROOT
JOURNAL_DIR = '.DiagnosticHub-maintenance-' + hashlib.sha256(TARGET.encode()).hexdigest()[:20]
JOURNAL_PATH = 'home/tester/' + JOURNAL_DIR + '/journal.json'
SOURCE_EXE = '/home/tester/envelope/app/diagnostic-hub'


def check_journal(raw, owner_raw, uid, installed_manifest_sha):
    require(type(uid) is int and 0 < uid < 2**31, 'fixture uid')
    require(0 < len(raw) <= 8192 and 0 < len(owner_raw) <= 16384, 'journal input size')
    require(type(installed_manifest_sha) is str and re.fullmatch(r'[a-f0-9]{64}', installed_manifest_sha),
            'installed manifest digest')
    item, installed = document(raw), document(owner_raw)
    require(type(item) is dict and type(installed) is dict, 'journal document')
    tx, install_id = installed.get('transactionId'), installed.get('installationId')
    require(all(type(x) is str and UUID.fullmatch(x) for x in (tx, install_id)), 'journal UUIDs')
    require(type(item.get('uid')) is int and type(item.get('schemaVersion')) is int, 'journal number')
    origin = item.get('owner')
    require(type(origin) is dict and set(origin) == {'pid','startTicks','executable'}, 'journal origin')
    ticks = origin['startTicks']
    require(type(origin['pid']) is int and 0 < origin['pid'] < 2**31
            and type(ticks) is str and 0 < len(ticks) <= 20
            and ticks.isascii() and ticks.isdecimal() and ticks[0] != '0'
            and origin['executable'] == SOURCE_EXE, 'journal owner identity')
    require(installed.get('root') == TARGET and item == {
        'schemaVersion': 1, 'root': TARGET, 'uid': uid, 'transactionId': tx,
        'installationId': install_id, 'profile': '/home/tester/config/DiagnosticHub/profiles/' + install_id,
        'candidateSHA256': installed_manifest_sha, 'previousSHA256': None, 'owner': origin, 'phase': 'candidate-active',
    }, 'journal does not match the fresh installed payload')
    return raw


def read_original(home, uid, gid, descriptor):
    """Read the one admitted journal from the retired host installer sandbox."""
    import os
    import stat
    from bridge import OWNER, RECORD, metadata, snapshot
    from prepare_cooperative_profile import read_record

    flags = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC

    def private_dir(fd):
        st = os.fstat(fd)
        require((st.st_uid, st.st_gid, stat.S_IMODE(st.st_mode)) == (uid, gid, 0o700),
                'journal directory custody')
        return snapshot(st)

    home_fd = os.open(home, flags)
    try:
        base = private_dir(home_fd)
        work_fd = os.open(JOURNAL_DIR, flags, dir_fd=home_fd)
        try:
            work = private_dir(work_fd)
            require(os.listdir(work_fd) == ['journal.json'], 'unexpected maintenance members')
            j = os.stat('journal.json', dir_fd=work_fd, follow_symlinks=False)
            require((j.st_uid, j.st_gid, stat.S_IMODE(j.st_mode)) == (uid, gid, 0o600),
                    'journal file custody')
            raw = read_record(work_fd, 'journal.json', 8192)
            require(snapshot(os.stat('journal.json', dir_fd=work_fd, follow_symlinks=False)) == snapshot(j),
                    'journal changed')
            # Re-use the orthodox installed-record validation. The pretty envelope
            # descriptor and compact installed release are equal JSON, not equal bytes.
            records = metadata(home / 'installed', uid, gid, descriptor)
            owner_raw = records[OWNER]
            installed_manifest_sha = document(records[RECORD])['manifestSHA256']
            require(private_dir(work_fd) == work and private_dir(home_fd) == base
                    and snapshot(os.stat(JOURNAL_DIR, dir_fd=home_fd, follow_symlinks=False)) == work,
                    'journal directory changed')
            return check_journal(raw, owner_raw, uid, installed_manifest_sha)
        finally:
            os.close(work_fd)
    finally:
        os.close(home_fd)


def sidecar(raw, trusted):
    import base64
    import json
    return json.dumps({
        'schemaVersion': 1,
        'cpioSHA256': trusted['cpioSHA256'],
        'uid': trusted['uid'],
        'gid': trusted['gid'],
        'journalSHA256': hashlib.sha256(raw).hexdigest(),
        'journalBase64': base64.b64encode(raw).decode('ascii'),
    }, sort_keys=True, separators=(',', ':')).encode('ascii') + b'\n'


def unpack_sidecar(data, trusted):
    import base64
    require(len(data) <= 16384 and trusted['recordSource'] == 'verified-host-installer',
            'cooperative handoff source')
    measured = document(data)
    require(type(measured) is dict and type(measured.get('journalBase64')) is str,
            'cooperative journal receipt format')
    raw = base64.b64decode(measured['journalBase64'], validate=True)
    require(0 < len(raw) <= 8192 and sidecar(raw, trusted) == data,
            'cooperative journal receipt identity')
    return raw
