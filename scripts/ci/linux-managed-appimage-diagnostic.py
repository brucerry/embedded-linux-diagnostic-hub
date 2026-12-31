#!/usr/bin/env python3
"""Exercise exact managed Linux packages in an isolated display and ordinary-UID fixture home.

Release selection metadata is synthetic. Receipts from this script are diagnostic only.
"""

import argparse
import ctypes as c
import errno
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import platform
import pty
import re
import select
import shutil
import signal
import stat
import subprocess
import tarfile
import time
import uuid


APPIMAGE = 'Diagnostic-Hub-linux-x64.AppImage'
ARCHIVE = 'Diagnostic-Hub-linux-x64.tar.gz'
APP_DIR = 'Diagnostic-Hub-linux-x64'
RUNTIME_FILES = ('diagnostic-hub', 'resources/app.asar')
LAUNCHER = 'launch-diagnostic-hub'
RECORD = '.diagnostic-hub-installation.json'
MANIFEST = '.diagnostic-hub-release.json'
OWNER = '.diagnostic-hub-ownership.json'
PRODUCT = 'dev.diagnostichub.desktop'
RELEASES = 'https://github.com/brucerry/embedded-linux-diagnostic-hub/releases'
PROMPT = b'Enter/cancel leaves everything unchanged: '
APPLIED = b'Linux installer child completed; source envelope and prior artifacts remain retained.'
REFUSED = b'Linux installer child refused; source envelope remains retained.'
RETENTION = b'Linux permanent setup retained unresolved sources or child ownership.'
LOCK_BUSY = 75
MAX_ASSET = 2 * 1024**3
HOST_TOOLS = ('/usr/bin/flock', '/usr/bin/tar', '/usr/bin/xwininfo', '/usr/bin/xprop')


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def write_json(target, value):
    with target.open('x', encoding='utf-8') as output:
        json.dump(value, output, sort_keys=True, indent=2)
        output.write('\n')


def stable(row):
    return (row.st_dev, row.st_ino, row.st_uid, row.st_mode, row.st_nlink,
            row.st_size, row.st_ctime_ns, row.st_mtime_ns)


def observed(path, cap=MAX_ASSET, uid=None, contents=False):
    before = path.lstat()
    require(stat.S_ISREG(before.st_mode) and before.st_nlink == 1 and
            (uid is None or before.st_uid == uid) and
            0 < before.st_size <= cap and path.resolve(strict=True) == path,
            f'Unsafe diagnostic file: {path.name}')
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW), 'rb') as source:
        require(stable(os.fstat(source.fileno())) == stable(before), f'File changed: {path.name}')
        digest = hashlib.sha256()
        raw = source.read(cap + 1) if contents else None
        length = 0
        for block in [raw] if raw is not None else iter(lambda: source.read(1024**2), b''):
            length += len(block)
            require(length <= before.st_size, f'File grew while reading: {path.name}')
            digest.update(block)
        require(length == before.st_size and
                stable(os.fstat(source.fileno())) == stable(before) == stable(path.lstat()),
                f'File changed while reading: {path.name}')
    identity = {'bytes': before.st_size, 'sha256': digest.hexdigest(),
                'dev': str(before.st_dev), 'ino': str(before.st_ino),
                'mode': oct(stat.S_IMODE(before.st_mode))}
    return identity, raw


def bytes_identity(observation):
    return {key: observation[key] for key in ('bytes', 'sha256')}


def read_json(path, cap=4 * 1024**2):
    info, raw = observed(path, cap, os.getuid(), contents=True)
    return json.loads(raw), info


def exact_archive_members(archive):
    total = 0
    members = set()
    with tarfile.open(archive, 'r|gz') as source:
        for member in source:
            name = PurePosixPath(member.name)
            require((member.isdir() or member.isfile()) and not name.is_absolute() and name.parts and
                    name.parts[0] == APP_DIR and '..' not in name.parts and name not in members and
                    not member.mode & 0o7022, 'Unexpected donor tar member')
            total += member.size
            members.add(name)
            require(len(members) <= 20_000 and total <= MAX_ASSET, 'Donor tar inventory out of bounds')
    return len(members)


class Source:
    def __init__(self, artifact_dir, commit, version, home, name, evidence):
        self.commit, self.version = commit, version
        self.root = home / name
        self.root.mkdir(mode=0o700)
        self.files = {}
        for leaf in (ARCHIVE, APPIMAGE):
            original = artifact_dir / leaf
            original_observation, _ = observed(original)
            selected = self.root / leaf
            shutil.copyfile(original, selected, follow_symlinks=False)
            selected.chmod(0o600)
            selected_observation, _ = observed(selected, uid=os.getuid())
            require(bytes_identity(original_observation) == bytes_identity(selected_observation) and
                    observed(original)[0] == original_observation,
                    f'Exact input was not retained: {leaf}')
            self.files[leaf] = bytes_identity(selected_observation)
        self.build = self.root / 'linux-build-info.json'
        self.release = self.root / 'staged-selected-release.json'
        expected = {'version': version, 'commit': commit, 'platform': 'linux', 'arch': 'x64',
                    'assets': {leaf: identity['sha256'] for leaf, identity in self.files.items()}}
        if (artifact_dir / 'linux-build-info.json').exists():
            shutil.copyfile(artifact_dir / 'linux-build-info.json', self.build, follow_symlinks=False)
            build, identity = read_json(self.build, 65536)
            require(all(build[key] == value for key, value in expected.items()) and
                    observed(artifact_dir / 'linux-build-info.json', 65536)[0]['sha256'] == identity['sha256'],
                    'Selected build record does not describe the managed inputs')
            evidence['stagedBuild'] = bytes_identity(identity)
        else:
            require(version != '0.6.0' or os.environ.get('HUB_REQUIRE_STAGED_BUILD') != '1',
                    'Missing exact staged build metadata')
            write_json(self.build, {**expected, 'validation': 'synthetic predecessor or local diagnostic'})
        tag = f'v{version}'
        write_json(self.release, {
            'tag_name': tag, 'target_commitish': commit, 'draft': False, 'prerelease': False,
            'html_url': f'{RELEASES}/tag/{tag}',
            'assets': [{'name': leaf, 'size': value['bytes'],
                        'browser_download_url': f'{RELEASES}/download/{tag}/{leaf}'}
                       for leaf, value in self.files.items()],
        })
        evidence.update({'version': version, 'sourceCommit': commit, 'exactInputs': self.files,
                         'releaseMetadata': 'synthetic diagnostic selection, with no publication authority'})
        shutil.copyfile(self.build, home.parent / 'evidence' / f'{home.name}-{name}-build.json')
        shutil.copyfile(self.release, home.parent / 'evidence' / f'{home.name}-{name}-release.json')
        member_count = exact_archive_members(self.root / ARCHIVE)
        extracted = self.root / 'extracted'
        extracted.mkdir(mode=0o700)
        subprocess.run(['/usr/bin/tar', '--extract', '--gzip', '--file', self.root / ARCHIVE,
                        '--directory', extracted, '--no-same-owner', '--same-permissions',
                        '--delay-directory-restore'], check=True, timeout=60)
        self.donor = extracted / APP_DIR
        self.entry = self.donor / 'resources/linux-setup-bootstrap.cjs'
        self.executable = self.donor / 'diagnostic-hub'
        evidence['donor'] = {'members': member_count,
                             'bootstrap': observed(self.entry)[0],
                             'executable': observed(self.executable)[0]}
        self.launcher = bytes_identity(observed(self.donor / 'resources/linux-managed-appimage-launcher.sh', 16384)[0])


def environment(home, desktop=False):
    env = {'PATH': '/usr/bin:/bin', 'HOME': str(home), 'LANG': 'C.UTF-8', 'LC_ALL': 'C.UTF-8',
           'XDG_CONFIG_HOME': str(home / 'config'), 'XDG_DATA_HOME': str(home / 'data')}
    if desktop:
        env.update(DISPLAY=os.environ['DISPLAY'], XAUTHORITY=os.environ['XAUTHORITY'])
    return env


def make_home(work, label):
    home = work / label
    home.mkdir(mode=0o700)
    (home / 'config').mkdir(mode=0o700)
    (home / 'data').mkdir(mode=0o700)
    (home / 'data' / 'applications').mkdir(mode=0o700)
    return home


def run_setup(home, source, operation, label, evidence, busy=False, interrupt=False, retained=None):
    root = home / 'installed'
    envelope = home / f'envelope-{label}'
    env = environment(home)
    env.update(ELECTRON_RUN_AS_NODE='1', LD_LIBRARY_PATH=str(source.donor / 'usr/lib'),
               DIAGNOSTIC_HUB_CI_SETUP_CUSTODY='1')
    common = ['--install-directory', root, '--version', source.version, '--operation', operation,
              '--menu', '--terminal', '--no-launch']
    if retained:
        require(operation == 'uninstall-current' and not busy and not interrupt,
                'Only the interrupted removal may reuse the original installer')
        original_label, original = retained
        envelope = home / f'envelope-{original_label}'
        executable = envelope / 'app' / 'diagnostic-hub'
        entry = envelope / 'app' / 'resources' / 'linux-setup-install.cjs'
        expected_worker = original['interruption']['installer']
        actual_worker = observed(executable, uid=os.getuid())[0]
        require(expected_worker['exe'] == str(executable) and
                all(actual_worker[key] == expected_worker[key] for key in ('dev', 'ino')) and
                bytes_identity(actual_worker) == bytes_identity(observed(source.executable)[0]) and
                bytes_identity(observed(entry, uid=os.getuid())[0]) ==
                bytes_identity(observed(source.donor / 'resources/linux-setup-install.cjs')[0]),
                'The retained installer no longer matches the exact interrupted worker and archive')
        require(read_json(envelope / 'diagnostic-hub-setup-payload.json')[1] == original['retainedEnvelope'] and
                read_json(envelope / 'managed-appimage' / 'diagnostic-hub-setup-payload.json')[1] ==
                original['retainedManagedEnvelope'], 'The retained installer descriptors changed')
        env['LD_LIBRARY_PATH'] = str(envelope / 'app' / 'usr' / 'lib')
        args = [executable, entry, *common, '--managed-appimage']
        evidence['sameVerifiedInstaller'] = actual_worker
    else:
        args = [source.executable, source.entry, '--archive', source.root / ARCHIVE,
                '--appimage', source.root / APPIMAGE, '--release-record', source.release,
                '--build-record', source.build, '--envelope-directory', envelope, *common]
    applied = (b'Linux current payload and reviewed menu shortcut removed.' if retained else APPLIED)
    command = [str(arg) for arg in args]
    print(f'Managed AppImage diagnostic {home.name} {label}', flush=True)
    child, master = pty.fork()
    if child == 0:
        try:
            os.execve(command[0], command, env)
        finally:
            os._exit(125)
    deadline = time.monotonic() + 245
    output = bytearray()
    confirmed = False
    exit_code = None
    cut = None
    progress_observed = False
    try:
        while time.monotonic() < deadline:
            if interrupt and confirmed and cut is None:
                progress = removal_progress(home, allow_initial_empty=not progress_observed)
                if progress is not None:
                    progress_observed = True
                    cut = interrupt_deleting_session(home, source, envelope, child, progress)
            if not select.select([master], [], [], 0.005 if interrupt and confirmed else 0.05)[0]:
                continue
            try:
                chunk = os.read(master, 4096)
            except OSError as error:
                if error.errno != errno.EIO:
                    raise
                chunk = b''
            if not chunk:
                break
            output.extend(chunk)
            require(len(output) <= 128 * 1024, 'Setup output exceeded its bound')
            if RETENTION in output or b'Linux setup stopped with retained unresolved ownership.' in output:
                raise RuntimeError(f'{label}: bootstrap retained unresolved custody')
            if not confirmed and PROMPT in output:
                require(not busy, 'Busy setup reached a confirmation prompt')
                review = output.replace(b'\r\n', b'\n')
                require(f'Operation: {operation}\nApplication: {root}\n'.encode() in review and
                        (f'Installed version: {source.version}\n'.encode() if operation == 'uninstall-current'
                         else f'Candidate version: {source.version}\n'.encode()) in review,
                        f'{label}: the installer reviewed a different operation, root or version')
                require(os.write(master, b'apply menu\n') == len(b'apply menu\n'),
                        'Setup confirmation was not submitted')
                confirmed = True
        while time.monotonic() < deadline:
            pid, status = os.waitpid(child, os.WNOHANG)
            if pid == child:
                exit_code = os.waitstatus_to_exitcode(status)
                break
            time.sleep(0.025)
        evidence.update({'operation': operation, 'confirmationSubmitted': confirmed, 'exitCode': exit_code})
        require(exit_code is not None, f'{label}: setup exceeded its deadline')
        if interrupt:
            require(cut is not None and confirmed and exit_code == -signal.SIGKILL and
                    wait_for_group_exit(child),
                    'No verified durable interruption and exact installer session closure')
            after = removal_progress(home)
            require(after is not None and after['phase'] == 'deleting' and
                    after['snapshotSHA256'] == cut['progress']['snapshotSHA256'] and
                    after['index'] >= cut['progress']['index'],
                    'Uninstall durable cursor changed incompatibly after interruption')
            evidence['interruption'] = {**cut, 'progressAfterExit': after, 'ownedSessionGone': True}
        elif busy:
            require(exit_code == 78 and not confirmed and REFUSED in output,
                    'Busy setup did not refuse cleanly before a prompt')
        else:
            require(exit_code == 0 and confirmed and applied in output,
                    f'{label}: expected setup completion was absent')
        evidence['retainedEnvelope'] = read_json(envelope / 'diagnostic-hub-setup-payload.json')[1]
        prepared, info = read_json(envelope / 'managed-appimage' / 'diagnostic-hub-setup-payload.json')
        require(prepared['layout'] == 'linux-appimage' and prepared['version'] == source.version and
                prepared['sourceCommit'] == source.commit and
                [{'path': APPIMAGE, 'kind': 'file', **source.files[APPIMAGE]},
                 {'path': LAUNCHER, 'kind': 'file', **source.launcher}] == prepared['files'],
                'Prepared managed envelope did not bind exact package bytes')
        evidence['retainedManagedEnvelope'] = info
    finally:
        if exit_code is None:
            # The disposable fixture owns the unreaped PTY session. This cleanup is never a pass.
            try:
                os.killpg(child, signal.SIGKILL)
            except ProcessLookupError:
                pass
            os.waitpid(child, 0)
            wait_for_group_exit(child, timeout=2)
        os.close(master)
        logfile = home.parent / 'evidence' / f'{home.name}-{label}.log'
        with logfile.open('xb') as log:
            log.write(output)


def maintenance(home):
    root = home / 'installed'
    return home / ('.DiagnosticHub-maintenance-' + hashlib.sha256(os.fsencode(root)).hexdigest()[:20])


def removal_progress(home, *, allow_initial_empty=False):
    state = Path(f'{maintenance(home)}-uninstall') / 'state.json'
    try:
        require(state.parent.resolve(strict=True) == state.parent, 'Unsafe removal state directory')
        fd = os.open(state, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    except FileNotFoundError:
        return None
    with os.fdopen(fd, 'rb') as reader:
        row = os.fstat(reader.fileno())
        require(stat.S_ISREG(row.st_mode) and row.st_uid == os.getuid() and row.st_nlink == 1 and
                row.st_size <= 8192 and not row.st_mode & 0o077, 'Unsafe removal state file')
        # Exclusive creation exposes an empty private descriptor before the first cursor is written.
        if allow_initial_empty and row.st_size == 0 and stat.S_IMODE(row.st_mode) == 0o600:
            return None
        require(row.st_size > 0, 'Unsafe removal state file')
        data = reader.read(8193)
        after = os.fstat(reader.fileno())
    try:
        current = state.lstat()
    except FileNotFoundError:
        return None
    if stable(row) != stable(after) or stable(row) != stable(current):
        return None
    require(len(data) == row.st_size, 'Removal state read was incomplete')
    progress = json.loads(data)
    require(progress['schemaVersion'] == 1 and re.fullmatch('[a-f0-9]{64}', progress['snapshotSHA256']) and
            type(progress['index']) is int and 0 <= progress['index'] <= 20000,
            'Removal progress identity is invalid')
    return progress


def removal_snapshot(home):
    snapshot = Path(f'{maintenance(home)}-uninstall') / 'snapshot.json'
    return read_json(snapshot, 4 * 1024**2)[1]


def interrupt_deleting_session(home, source, envelope, child, progress):
    if progress['phase'] != 'deleting':
        return None
    require(not os.path.lexists(home / 'installed'), 'Removal journal advanced while root remained active')
    snapshot = removal_snapshot(home)
    require(snapshot['sha256'] == progress['snapshotSHA256'], 'Removal snapshot does not match its cursor')
    # The direct PTY bootstrap remains unreaped. Verify one exact installer child in its own session.
    try:
        keeper = process_info(child)
        children = Path(f'/proc/{child}/task/{child}/children').read_text(encoding='ascii').split()
        require(len(children) == 1 and children[0].isdigit(), 'Unexpected PTY installer child inventory')
        worker = process_info(int(children[0]))
        require(keeper['parent'] == os.getpid() and keeper['exe'] == str(source.executable) and
                worker['parent'] == child and worker['exe'] == str(envelope / 'app' / 'diagnostic-hub') and
                os.getpgid(child) == os.getsid(child) == os.getpgid(worker['pid']) ==
                os.getsid(worker['pid']) == child, 'Uninstall processes are outside their owned PTY session')
        last = removal_progress(home)
        if not last or last['phase'] != 'deleting':
            return None
        require(last['snapshotSHA256'] == progress['snapshotSHA256'] and last['index'] >= progress['index'] and
                process_info(child) == keeper and process_info(worker['pid']) == worker,
                'Owned installer or durable removal progress changed before interruption')
        os.killpg(child, signal.SIGKILL)
    except (FileNotFoundError, ProcessLookupError):
        return None  # A naturally closing process cannot be an interrupted fixture.
    return {'progress': last, 'snapshot': snapshot, 'bootstrap': keeper, 'installer': worker,
            'signal': int(signal.SIGKILL)}


def current_payload(home, source, slot=None, menu_present=True):
    root = home / 'installed'
    slot = slot or root
    row = slot.lstat()
    require(slot.resolve(strict=True) == slot and stat.S_ISDIR(row.st_mode) and
            row.st_uid == os.getuid() and stat.S_IMODE(row.st_mode) == 0o700,
            'Installed payload directory is unsafe')
    require(set(os.listdir(slot)) == {APPIMAGE, LAUNCHER, RECORD, MANIFEST, OWNER},
            'Installed payload inventory differs')
    record, record_info = read_json(slot / RECORD, 16384)
    manifest, manifest_info = read_json(slot / MANIFEST)
    owner, owner_info = read_json(slot / OWNER, 16384)
    installation = record['installationId']
    require(str(uuid.UUID(installation)) == installation and
            str(uuid.UUID(owner['transactionId'])) == owner['transactionId'] and
            record['schemaVersion'] == owner['schemaVersion'] == 1 and
            record['product'] == owner['product'] == PRODUCT and
            record['profile'] == 'dedicated' and record['manifestSHA256'] == manifest_info['sha256'] and
            owner['installationId'] == installation and owner['root'] == str(root),
            'Installed ownership, manifest or profile identity differs')
    files = {APPIMAGE: observed(slot / APPIMAGE, uid=os.getuid())[0],
             LAUNCHER: observed(slot / LAUNCHER, 16384, os.getuid())[0]}
    require(all(info['mode'] == '0o700' for info in files.values()) and
            bytes_identity(files[APPIMAGE]) == source.files[APPIMAGE] and
            bytes_identity(files[LAUNCHER]) == source.launcher,
            'Installed AppImage or launcher differs from exact package bytes')
    require(manifest == {'schemaVersion': 1, 'layout': 'linux-appimage', 'platform': 'linux',
                         'arch': 'x64', 'entryPoint': APPIMAGE, 'product': PRODUCT,
                         'version': source.version, 'sourceCommit': source.commit,
                         'files': [{'kind': 'file', 'path': leaf, **bytes_identity(info)}
                                   for leaf, info in files.items()]},
            'Installed manifest did not describe the observed package')
    path_to_menu = menu_path(home, installation)
    require(owner['options'] == {'startMenu': True, 'desktop': False, 'launch': False} and
            len(owner['integrations']) == 1 and
            owner['integrations'][0]['path'] == str(path_to_menu), 'Desktop integration record differs')
    menu_info = None
    if menu_present:
        menu_info, menu_content = observed(path_to_menu, 8192, os.getuid(), contents=True)
        require(owner['integrations'][0]['sha256'] == menu_info['sha256'] and
                owner['integrations'][0]['bytes'] == menu_info['bytes'] and
                f'StartupWMClass=diagnostic-hub-{installation}\n'.encode() in menu_content and
                f'/{LAUNCHER}'.encode() in menu_content,
                'Desktop integration is missing or its managed launcher differs')
    else:
        require(not os.path.lexists(path_to_menu), 'Retired desktop integration remains')
    return {'root': {'dev': str(row.st_dev), 'ino': str(row.st_ino)}, 'installationId': installation,
            'transactionId': owner['transactionId'], 'version': source.version, 'payload': files,
            'record': record_info, 'manifest': manifest_info, 'owner': owner_info, 'menu': menu_info}


def menu_path(home, installation):
    return home / 'data' / 'applications' / f'diagnostic-hub-{installation}.desktop'


def profile(home, installation):
    return home / 'config' / 'DiagnosticHub' / 'profiles' / installation


def add_sentinels(home, installation):
    profile_root = profile(home, installation)
    profile_root.mkdir(parents=True, mode=0o700, exist_ok=True)
    marker = profile_root / 'diagnostic-retained-report.txt'
    neighbor = menu_path(home, installation).parent / 'unrelated.desktop'
    for file, content in ((marker, b'managed profile and report preservation fixture\n'),
                          (neighbor, b'[Desktop Entry]\nName=Unrelated sentinel\n')):
        with file.open('xb') as output:
            output.write(content)
    return {path: observed(path, 8192, os.getuid())[0] for path in (marker, neighbor)}


def check_sentinels(expected):
    for path, before in expected.items():
        require(observed(path, 8192, os.getuid())[0] == before, f'Preservation failed: {path.name}')
    return {path.name: identity for path, identity in expected.items()}


class SavedProfile:
    def __init__(self, seed, installed_profile, evidence_root, operation):
        self.evidence = evidence_root / f'{operation}-profile'
        self.evidence.mkdir(mode=0o700)
        names, _ = read_json(seed / 'fixture.json', 4096)
        require(set(names) == {'knownHosts', 'updateReport'} and
                names['knownHosts'] == 'known-hosts.json' and
                re.fullmatch(r'update-reports/report-[a-f0-9-]{36}\.json', names['updateReport']),
                'Unexpected profile fixture file')
        self.paths = {}
        for role, name in names.items():
            target = installed_profile / name
            target.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
            limit = 64 * 1024 if role == 'knownHosts' else 512 * 1024
            with target.open('xb') as output:
                before, data = observed(seed / name, limit, os.getuid(), contents=True)
                output.write(data)
            require(bytes_identity(observed(target, limit, os.getuid())[0]) == bytes_identity(before),
                    'Preservation seed changed before the test')
            self.paths[role] = (target, limit)
        self.before = self.snapshot('before')

    def snapshot(self, phase):
        retained = {}
        for role, (target, limit) in self.paths.items():
            observation, data = observed(target, limit, os.getuid(), contents=True)
            name = f'{phase}-{role}.json'
            with (self.evidence / name).open('xb') as output:
                output.write(data)
            retained[role] = {'name': name, **bytes_identity(observation)}
        return retained

    def close(self):
        after = self.snapshot('after')
        require(all({k: row[k] for k in ('bytes', 'sha256')} ==
                    {k: self.before[role][k] for k in ('bytes', 'sha256')}
                    for role, row in after.items()),
                'Trusted hosts or the saved application report changed during maintenance')
        return {'scope': self.evidence.name, 'before': self.before, 'after': after}


class WindowData(c.Union):
    _fields_ = [('longs', c.c_long * 5)]


class WindowMessage(c.Structure):
    _fields_ = [('type', c.c_int), ('serial', c.c_ulong), ('send_event', c.c_int),
                ('display', c.c_void_p), ('window', c.c_ulong), ('message_type', c.c_ulong),
                ('format', c.c_int), ('data', WindowData)]


class WindowEvent(c.Union):
    _fields_ = [('message', WindowMessage), ('padding', c.c_long * 24)]


class Display:
    def __init__(self):
        self.library = c.CDLL('libX11.so.6')
        lib = self.library
        self.bind('XOpenDisplay', c.c_void_p, c.c_char_p)
        self.bind('XCloseDisplay', c.c_int, c.c_void_p)
        self.bind('XInternAtom', c.c_ulong, c.c_void_p, c.c_char_p, c.c_int)
        self.bind('XSendEvent', c.c_int, c.c_void_p, c.c_ulong, c.c_int, c.c_long,
                  c.POINTER(WindowEvent))
        self.bind('XGetImage', c.c_void_p, c.c_void_p, c.c_ulong, c.c_int, c.c_int, c.c_uint,
                  c.c_uint, c.c_ulong, c.c_int)
        self.bind('XGetPixel', c.c_ulong, c.c_void_p, c.c_int, c.c_int)
        self.bind('XDestroyImage', c.c_int, c.c_void_p)
        self.bind('XSync', c.c_int, c.c_void_p, c.c_int)
        self.handle = lib.XOpenDisplay(None)
        require(self.handle is not None, 'Could not open the isolated X display')

    def bind(self, name, returns, *args):
        function = getattr(self.library, name)
        function.restype, function.argtypes = returns, args

    def colors(self, window, width, height):
        lib = self.library
        image = lib.XGetImage(self.handle, window, 0, 0, width, height, c.c_ulong(-1).value, 2)
        require(image is not None, 'Could not observe pixels from the managed application window')
        try:
            return len({lib.XGetPixel(image, x, y) for x in range(15, width, 22)
                        for y in range(15, height, 22)})
        finally:
            lib.XDestroyImage(image)

    def close_window(self, window):
        lib = self.library
        event = WindowEvent()
        event.message = WindowMessage(type=33, display=self.handle, window=window, format=32)
        event.message.message_type = lib.XInternAtom(self.handle, b'WM_PROTOCOLS', 0)
        event.message.data.longs[0] = lib.XInternAtom(self.handle, b'WM_DELETE_WINDOW', 0)
        require(lib.XSendEvent(self.handle, window, 0, 0, c.byref(event)),
                'Could not submit the ordinary X11 window close')
        lib.XSync(self.handle, 0)

    def close(self):
        self.library.XCloseDisplay(self.handle)


def process_info(pid):
    root = Path(f'/proc/{pid}')

    def sample():
        text = (root / 'stat').read_text(encoding='ascii')
        fields = text.rsplit(') ', 1)[1].split()
        require(text.startswith(f'{pid} (') and len(fields) >= 20 and fields[0] not in ('Z', 'X'),
                'Process identity is incomplete')
        row = root.stat()
        return int(fields[1]), fields[19], row.st_uid, row.st_ino

    before = sample()
    kernel_link = root / 'exe'
    executable = kernel_link.readlink()
    exe = kernel_link.stat()
    require(before == sample() and before[2] == os.getuid() and exe.st_uid == os.getuid(),
            'Process identity changed')
    return {'pid': pid, 'parent': before[0], 'startTicks': before[1], 'exe': str(executable),
            'dev': str(exe.st_dev), 'ino': str(exe.st_ino)}


def match_live_runtime(home, source, window):
    image = home / 'installed' / APPIMAGE
    outer = observed(image, uid=os.getuid())[0]
    require(bytes_identity(outer) == source.files[APPIMAGE] and
            all(outer[key] == window['outer'][key] for key in ('dev', 'ino')),
            'Live AppImage is not the exact selected package')
    # Extract a separate verified copy of the immutable installed image. This
    # independently identifies the expected runtime before reading live inodes.
    reference = source.root / 'runtime-reference'
    reference.mkdir(mode=0o700)
    archive = reference / APPIMAGE
    shutil.copyfile(image, archive, follow_symlinks=False)
    archive.chmod(0o700)
    require(bytes_identity(observed(archive, uid=os.getuid())[0]) == source.files[APPIMAGE],
            'Independent AppImage extraction input differs')
    subprocess.run([archive, '--appimage-extract'], cwd=reference, env=environment(home),
                   stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                   check=True, timeout=120)
    unpacked = reference / 'squashfs-root'
    expected = {leaf: bytes_identity(observed(unpacked / leaf, uid=os.getuid())[0])
                for leaf in RUNTIME_FILES}
    runtime = Path(window['main']['exe']).parent
    actual = {leaf: observed(runtime / leaf, uid=os.getuid())[0] for leaf in RUNTIME_FILES}
    require({leaf: bytes_identity(row) for leaf, row in actual.items()} == expected and
            all(actual['diagnostic-hub'][key] == window['main'][key] for key in ('dev', 'ino')) and
            process_info(window['main']['pid']) == window['main'] and
            process_info(window['outer']['pid']) == window['outer'] and observed(image)[0] == outer and
            bytes_identity(observed(archive)[0]) == source.files[APPIMAGE],
            'The live Electron executable or ASAR differs from the selected AppImage')
    return {'appimage': outer, 'extractedIndependentReference': expected, 'liveFiles': actual}


def window_identity(home, live, installation, display):
    env = environment(home, desktop=True)
    expected_class = re.escape(f'diagnostic-hub-{installation}')
    deadline = time.monotonic() + 45
    while time.monotonic() < deadline:
        require(live.poll() is None, f'AppImage launcher exited early: {live.returncode}')
        tree = subprocess.check_output(['/usr/bin/xwininfo', '-root', '-tree'],
                                       env=env, text=True, timeout=5)
        row = re.search(r'^\s*(0x[0-9a-f]+) "Diagnostic Hub[^"\n]*": \("' + expected_class + r'"',
                        tree, re.M)
        if row and profile(home, installation).is_dir():
            detail = subprocess.check_output(['/usr/bin/xwininfo', '-id', row[1]],
                                             env=env, text=True, timeout=5)
            width = int(re.search(r'^\s*Width: (\d+)$', detail, re.M)[1])
            height = int(re.search(r'^\s*Height: (\d+)$', detail, re.M)[1])
            if 'Map State: IsViewable' in detail and 320 <= width <= 4096 and 240 <= height <= 3000:
                colors = display.colors(int(row[1], 16), width, height)
                if colors >= 12:
                    props = subprocess.check_output(['/usr/bin/xprop', '-id', row[1], '_NET_WM_PID'],
                                                    env=env, text=True, timeout=5)
                    pid = re.search(r'^_NET_WM_PID\(CARDINAL\) = ([1-9]\d*)$', props, re.M)
                    require(pid is not None, 'Managed window did not identify its Linux process')
                    main = process_info(int(pid[1]))
                    outer = process_info(main['parent'])
                    require(outer['parent'] == live.pid and outer['exe'] == str(home / 'installed' / APPIMAGE),
                            'Managed window lacked the owned exact outer AppImage parent')
                    require(re.fullmatch(r'/tmp/dh-ai\.[A-Za-z0-9]{8}/appimage_extracted_[a-f0-9]{32}/diagnostic-hub',
                                         main['exe']) and process_info(main['pid']) == main and
                            process_info(outer['pid']) == outer,
                            'Extracted Electron process could not be stably bound')
                    return {'window': row[1], 'width': width, 'height': height, 'sampleColors': colors,
                            'main': main, 'outer': outer, 'extractionMode': 'extract-and-run'}
        time.sleep(0.2)
    raise RuntimeError('No rendered managed AppImage window and dedicated profile were observed')


def flock_probe(home, installation_root):
    key = hashlib.sha256(f'{os.getuid()}\0{installation_root}'.encode()).hexdigest()
    lock = home / f'.DiagnosticHub-appimage-{key}.lock'
    row = lock.lstat()
    require(stat.S_ISREG(row.st_mode) and row.st_uid == os.getuid() and row.st_nlink == 1 and
            stat.S_IMODE(row.st_mode) == 0o600 and row.st_size == 0, 'Activity inode differs')
    probe = subprocess.run(['/usr/bin/flock', '--exclusive', '--nonblock', '--conflict-exit-code',
                            str(LOCK_BUSY), lock, '/usr/bin/true'], timeout=5, check=False)
    require(stable(lock.lstat()) == stable(row), 'Activity inode changed during probe')
    return {'dev': str(row.st_dev), 'ino': str(row.st_ino), 'probeExitCode': probe.returncode}


def subreaper():
    # Adopt and reap only this diagnostic process's orphaned children.
    libc = c.CDLL(None, use_errno=True)
    libc.prctl.argtypes = [c.c_int, c.c_ulong, c.c_ulong, c.c_ulong, c.c_ulong]
    libc.prctl.restype = c.c_int
    if libc.prctl(36, 1, 0, 0, 0):  # PR_SET_CHILD_SUBREAPER
        raise OSError(c.get_errno(), 'Could not become the diagnostic child subreaper')


def wait_for_group_exit(pid, timeout=10):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        try:
            while os.waitpid(-pid, os.WNOHANG)[0]:
                pass
        except ChildProcessError:
            pass
        try:
            os.killpg(pid, 0)
        except ProcessLookupError:
            return True
        time.sleep(0.05)
    return False


def observe_empty_process_namespace():
    require(os.getpid() == 1 and os.readlink('/proc/1/ns/pid') == os.readlink('/proc/self/ns/pid'),
            'Require the diagnostic observer as the fresh PID namespace init')
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        try:
            while os.waitpid(-1, os.WNOHANG)[0]:
                pass
        except ChildProcessError:
            pass
        remaining = sorted(int(path.name) for path in Path('/proc').iterdir() if path.name.isdecimal())
        if remaining == [1]:
            return {'onlyObserverPID': 1, 'remainingDescendants': 0, 'forcedCleanup': False}
        time.sleep(0.05)
    raise RuntimeError('A process remained in the private fixture PID namespace')


def launch_and_close(home, source, installed, evidence, *, require_fresh):
    root = home / 'installed'
    installation = installed['installationId']
    require(profile(home, installation).exists() != require_fresh,
            'Managed profile presence differed from the expected fixture state')
    display = Display()
    log = home.parent / 'evidence' / f'{home.name}-application.log'
    with log.open('xb') as output:
        live = subprocess.Popen([root / LAUNCHER], env=environment(home, desktop=True),
                                stdin=subprocess.DEVNULL, stdout=output, stderr=output,
                                start_new_session=True)
        try:
            window = window_identity(home, live, installation, display)
            evidence['window'] = window
            evidence['exactRuntime'] = match_live_runtime(home, source, window)
            require({key: window['outer'][key] for key in ('dev', 'ino')} ==
                    {key: installed['payload'][APPIMAGE][key] for key in ('dev', 'ino')},
                    'Running outer AppImage inode changed from installed readback')
            evidence['activityHeld'] = held = flock_probe(home, root)
            require(held['probeExitCode'] == LOCK_BUSY, 'Rendered application did not hold its activity lock')
            evidence['busyRefusal'] = busy = {}
            run_setup(home, source, 'uninstall-current', 'busy-uninstall', busy, busy=True)
            require(live.poll() is None and process_info(window['main']['pid']) == window['main'] and
                    process_info(window['outer']['pid']) == window['outer'] and
                    flock_probe(home, root) == held and current_payload(home, source) == installed,
                    'Busy attempt altered live application or installed bytes')
            busy['installedUnchanged'] = True
            display.close_window(int(window['window'], 16))
            require(live.wait(timeout=30) == 0, 'Ordinary X11 close did not retire the launcher cleanly')
            require(wait_for_group_exit(live.pid), 'A member of the launch process group remained')
            scratch = Path(window['main']['exe']).parent.parent
            require(re.fullmatch(r'/tmp/dh-ai\.[A-Za-z0-9]{8}', str(scratch)) and
                    not os.path.lexists(scratch), 'Managed AppImage retained its private extraction')
            evidence['normalClose'] = {'exitCode': live.returncode, 'launchGroupGone': True,
                                       'privateExtractionRemoved': True}
            evidence['activityReleased'] = retired = flock_probe(home, root)
            require(retired['probeExitCode'] == 0 and
                    (held['dev'], held['ino']) == (retired['dev'], retired['ino']),
                    'Normal close did not release the same activity inode')
        finally:
            display.close()
            if live.poll() is None or not wait_for_group_exit(live.pid, timeout=0.25):
                # This group exists only inside the isolated diagnostic. A forced close is a failure.
                try:
                    os.killpg(live.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                live.wait(timeout=10)
                wait_for_group_exit(live.pid, timeout=2)


def check_replacement(home, original_source, successor_source, before, evidence, archived=None):
    after = current_payload(home, successor_source)
    require(after['installationId'] == before['installationId'] and
            after['transactionId'] != before['transactionId'] and after['root'] != before['root'] and
            after['menu'] == before['menu'],
            'Replacement did not preserve installation UUID and the same desktop integration')
    work = maintenance(home)
    sealed = work / f"previous-{after['transactionId']}"
    prior = current_payload(home, original_source, sealed)
    require(prior['root'] == before['root'] and prior['manifest'] == before['manifest'] and
            prior['payload'] == before['payload'] and prior['record'] == before['record'] and
            prior['owner'] == before['owner'], 'Previous payload and metadata were not retained')
    journal, journal_info = read_json(work / 'journal.json', 4 * 1024**2)
    require(journal['phase'] == 'candidate-active' and journal['root'] == str(home / 'installed') and
            journal['candidateSHA256'] == after['manifest']['sha256'] and
            journal['previousSHA256'] == before['manifest']['sha256'] and
            journal['installationId'] == after['installationId'] and
            journal['transactionId'] == after['transactionId'], 'Replacement journal does not match readback')
    completed, completed_info = read_json(work / 'completed-journal.json', 8192)
    initial = before if archived is None else archived['retainedPrevious']
    require(completed['phase'] == 'candidate-active' and completed['previousSHA256'] is None and
            completed['root'] == journal['root'] and completed['installationId'] == initial['installationId'] and
            completed['transactionId'] == initial['transactionId'] and
            completed['candidateSHA256'] == initial['manifest']['sha256'],
            'Completed initial journal does not match the retained app')
    evidence.update({'active': after, 'retainedPrevious': prior, 'journal': journal_info,
                     'completedJournal': completed_info})
    if archived is not None:
        transaction = archived['active']['transactionId']
        directory_name = f'previous-{transaction}'
        journal_name = f'retained-journal-{transaction}.json'
        body = current_payload(home, original_source, work / directory_name)
        journal_identity = observed(work / journal_name, 8192, os.getuid())[0]
        require(body == initial and journal_identity == archived['journal'] and
                completed_info == archived['completedJournal'],
                'Archiving the original repair changed a predecessor or journal')
        evidence['archivedPrevious'] = {'directory': directory_name, 'journalName': journal_name,
                                        'payload': body, 'journal': journal_identity}


def remove_replacement(home, original_source, successor_source, replacement, preservation, label):
    report = replacement['uninstall'] = {}
    run_setup(home, successor_source, 'uninstall-current', label, report)
    work = maintenance(home)
    archive = Path(f'{work}-uninstall') / 'original-maintenance'
    previous = 'previous-' + replacement['active']['transactionId']
    expected = {'journal.json', 'completed-journal.json', previous}
    archived = replacement.get('archivedPrevious')
    if archived is not None:
        expected.update((archived['directory'], archived['journalName']))
    require(not os.path.lexists(home / 'installed') and not os.path.lexists(work) and
            set(os.listdir(archive)) == expected,
            'Replacement removal left the current payload or changed the retained inventory')
    prior = current_payload(home, original_source, archive / previous, menu_present=False)
    require(prior == {**replacement['retainedPrevious'], 'menu': None} and
            observed(archive / 'journal.json', 8192, os.getuid())[0] == replacement['journal'] and
            observed(archive / 'completed-journal.json', 8192, os.getuid())[0] == replacement['completedJournal'],
            'Retained predecessor bytes, identities or journals changed during removal')
    state = removal_progress(home)
    require(state and state['phase'] == 'complete' and state['menu'] == 'removed' and
            state['snapshotSHA256'] == removal_snapshot(home)['sha256'],
            'Replacement removal did not complete its durable state')
    report.update({'currentAbsent': True, 'ownedMenuAbsent': True, 'retainedPrevious': prior,
                   'journalsPreserved': True, 'progress': state, 'preservation': check_sentinels(preservation)})
    if archived is not None:
        body = current_payload(home, original_source, archive / archived['directory'], menu_present=False)
        require(body == {**archived['payload'], 'menu': None} and
                observed(archive / archived['journalName'], 8192, os.getuid())[0] == archived['journal'],
                'Earlier AppImage or archived repair journal changed during removal')
        report['archivedPrevious'] = {**archived, 'payload': body}


def inspect_host(args):
    require(platform.system() == 'Linux' and platform.machine() == 'x86_64' and
            os.getuid() > 0 and os.getuid() == os.geteuid(), 'Require ordinary Linux x64')
    require(not os.environ.get('ELECTRON_NO_SANDBOX'), 'Diagnostic requires ordinary sandbox policy')
    require(re.fullmatch(r':[0-9]+(?:\.0)?', os.environ.get('DISPLAY', '')) and
            Path(os.environ.get('XAUTHORITY', '')).is_absolute() and
            Path(os.environ['XAUTHORITY']).is_file(), 'Require an authenticated local diagnostic X display')
    require(all(Path(tool).is_file() for tool in HOST_TOOLS), 'Required native host tools are unavailable')
    require(args.work_dir.is_absolute() and not args.work_dir.exists() and
            args.work_dir.parent.resolve(strict=True) == args.work_dir.parent and
            args.work_dir.parent.stat().st_uid == os.getuid() and
            not (args.work_dir.parent.stat().st_mode & 0o022), 'Require a fresh directory in a private work parent')
    require(not any(leaf in args.work_dir.parts for leaf in ('.', '..')), 'Invalid work directory')
    require(re.fullmatch('[a-f0-9]{40}', args.source_sha), 'Candidate SHA must be an immutable commit')
    require(re.fullmatch(r'\d+\.\d+\.\d+', args.version), 'Candidate version must be a release version')
    require(args.artifact_dir.is_absolute() and args.artifact_dir.resolve(strict=True) == args.artifact_dir,
            'Candidate package directory must be canonical')
    if any((args.predecessor_artifact_dir, args.predecessor_source_sha, args.predecessor_version)):
        require(all((args.predecessor_artifact_dir, args.predecessor_source_sha, args.predecessor_version)) and
                args.predecessor_artifact_dir.is_absolute() and
                args.predecessor_artifact_dir.resolve(strict=True) == args.predecessor_artifact_dir and
                re.fullmatch('[a-f0-9]{40}', args.predecessor_source_sha) and
                re.fullmatch(r'\d+\.\d+\.\d+', args.predecessor_version) and
                tuple(map(int, args.predecessor_version.split('.'))) < tuple(map(int, args.version.split('.'))),
                'Provide a distinct, earlier managed AppImage fixture and its exact build identity')


def run(args, receipt):
    work = args.work_dir
    cases = receipt['cases']
    main = make_home(work, 'lifecycle')
    cases['install'] = initial = {'source': {}}
    source = Source(args.artifact_dir, args.source_sha, args.version, main, 'candidate', initial['source'])
    run_setup(main, source, 'install', 'install', initial)
    initial['installed'] = before = current_payload(main, source)
    cases['launch'] = {}
    launch_and_close(main, source, before, cases['launch'], require_fresh=True)
    if args.require_private_pid_namespace:
        cases['launch']['privateNamespaceImmediatelyAfterClose'] = observe_empty_process_namespace()
    preservation = add_sentinels(main, before['installationId'])
    cases['repair'] = repair = {}
    if args.saved_profile_fixture:
        repair_data = SavedProfile(args.saved_profile_fixture, profile(main, before['installationId']),
                                   work / 'evidence', 'repair')
    run_setup(main, source, 'repair', 'repair', repair)
    check_replacement(main, source, source, before, repair)
    repair['preservation'] = check_sentinels(preservation)
    if args.saved_profile_fixture:
        repair['savedProfileFiles'] = repair_data.close()
    remove_replacement(main, source, source, repair, preservation, 'uninstall-after-repair')

    cases['uninstall'] = removal = {'source': {}, 'initialInstall': {}}
    other = make_home(work, 'removal')
    removal_source = Source(args.artifact_dir, args.source_sha, args.version, other, 'candidate', removal['source'])
    run_setup(other, removal_source, 'install', 'install', removal['initialInstall'])
    removed = current_payload(other, removal_source)
    preservation = add_sentinels(other, removed['installationId'])
    run_setup(other, removal_source, 'uninstall-current', 'uninstall', removal)
    require(not os.path.lexists(other / 'installed') and
            not os.path.lexists(menu_path(other, removed['installationId'])),
            'Uninstall left behind the current installed payload or owned menu entry')
    removal['absentAfter'] = {'payload': True, 'ownedMenu': True}
    removal['preservation'] = check_sentinels(preservation)

    if args.predecessor_artifact_dir:
        cases['distinctUpdate'] = update = {'predecessorSource': {}, 'candidateSource': {}, 'initialInstall': {}}
        upgrade = make_home(work, 'update')
        predecessor = Source(args.predecessor_artifact_dir, args.predecessor_source_sha,
                             args.predecessor_version, upgrade, 'predecessor', update['predecessorSource'])
        successor = Source(args.artifact_dir, args.source_sha, args.version, upgrade,
                           'candidate', update['candidateSource'])
        require(predecessor.files[APPIMAGE] != successor.files[APPIMAGE], 'Predecessor AppImage bytes match the candidate')
        run_setup(upgrade, predecessor, 'install', 'predecessor', update['initialInstall'])
        update['prior'] = prior = current_payload(upgrade, predecessor)
        preservation = add_sentinels(upgrade, prior['installationId'])
        update['predecessorRepair'] = predecessor_repair = {}
        run_setup(upgrade, predecessor, 'repair', 'predecessor-repair', predecessor_repair)
        check_replacement(upgrade, predecessor, predecessor, prior, predecessor_repair)
        predecessor_repair['preservation'] = check_sentinels(preservation)
        if args.saved_profile_fixture:
            update_data = SavedProfile(args.saved_profile_fixture, profile(upgrade, prior['installationId']),
                                       work / 'evidence', 'update')
        run_setup(upgrade, successor, 'update', 'update', update)
        check_replacement(upgrade, predecessor, successor, predecessor_repair['active'], update, predecessor_repair)
        update['preservation'] = check_sentinels(preservation)
        launch = update['successorLaunch'] = {}
        if args.require_private_pid_namespace:
            launch['privateNamespaceBeforeLaunch'] = observe_empty_process_namespace()
        launch_and_close(upgrade, successor, update['active'], launch, require_fresh=False)
        if args.require_private_pid_namespace:
            launch['privateNamespaceImmediatelyAfterClose'] = observe_empty_process_namespace()
        update['preservationAfterLaunch'] = check_sentinels(preservation)
        if args.saved_profile_fixture:
            update['savedProfileFiles'] = update_data.close()
        remove_replacement(upgrade, predecessor, successor, update, preservation, 'uninstall-after-update')
    else:
        cases['distinctUpdate'] = {'status': 'skipped', 'reason': 'No separately built managed predecessor fixture supplied'}

    if args.interrupt_uninstall:
        cases['interruptedRecovery'] = recovery = {'source': {}, 'initialInstall': {},
                                                   'interrupted': {}, 'resumed': {}}
        disposable = make_home(work, 'recovery')
        recovery_source = Source(args.artifact_dir, args.source_sha, args.version, disposable,
                                 'candidate', recovery['source'])
        run_setup(disposable, recovery_source, 'install', 'install', recovery['initialInstall'])
        installed = current_payload(disposable, recovery_source)
        sentinels = add_sentinels(disposable, installed['installationId'])
        run_setup(disposable, recovery_source, 'uninstall-current', 'interrupt-uninstall',
                  recovery['interrupted'], interrupt=True)
        paused = recovery['interrupted']['interruption']
        require(flock_probe(disposable, disposable / 'installed')['probeExitCode'] == 0,
                'Uncertain activity reservation remained after interrupted session closure')
        check_sentinels(sentinels)
        run_setup(disposable, recovery_source, 'uninstall-current', 'resume-uninstall', recovery['resumed'],
                  retained=('interrupt-uninstall', recovery['interrupted']))
        complete = removal_progress(disposable)
        require(complete is not None and complete['phase'] == 'complete' and complete['leaf'] == 'source' and
                complete['menu'] == 'removed' and
                complete['snapshotSHA256'] == paused['progressAfterExit']['snapshotSHA256'] and
                complete['index'] > paused['progressAfterExit']['index'] and
                removal_snapshot(disposable) == paused['snapshot'] and
                not os.path.lexists(disposable / 'installed') and
                not os.path.lexists(menu_path(disposable, installed['installationId'])),
                'Resumed uninstall did not retire the same durable cursor and owned payload/menu')
        recovery['finalProgress'] = complete
        recovery['preservation'] = check_sentinels(sentinels)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--artifact-dir', type=Path, required=True)
    parser.add_argument('--source-sha', required=True)
    parser.add_argument('--work-dir', type=Path, required=True)
    parser.add_argument('--version', default='0.6.0')
    parser.add_argument('--predecessor-artifact-dir', type=Path)
    parser.add_argument('--predecessor-source-sha')
    parser.add_argument('--predecessor-version')
    parser.add_argument('--saved-profile-fixture', type=Path)
    parser.add_argument('--interrupt-uninstall', action='store_true',
                        help='Cut an owned uninstall at observed durable deleting progress, then resume')
    parser.add_argument('--require-private-pid-namespace', action='store_true',
                        help='Verify no other process remains in the controlled namespace after normal closure')
    args = parser.parse_args()
    os.umask(0o077)
    inspect_host(args)
    if args.saved_profile_fixture:
        seed = args.saved_profile_fixture
        require(seed.is_absolute() and seed.resolve(strict=True) == seed and seed.stat().st_uid == os.getuid(),
                'Saved profile fixture must be a private runner-owned directory')

    subreaper()
    args.work_dir.mkdir(mode=0o700)
    evidence = args.work_dir / 'evidence'
    evidence.mkdir(mode=0o700)
    report = evidence / 'managed-appimage-diagnostic.json'
    receipt = {'schemaVersion': 1, 'kind': 'linux-managed-appimage-native-lifecycle-diagnostic',
               'sourceCommit': args.source_sha, 'releaseAcceptance': False, 'status': 'incomplete',
               'runId': os.environ.get('GITHUB_RUN_ID'), 'runAttempt': os.environ.get('GITHUB_RUN_ATTEMPT'),
               'cases': {'interruptedRecovery': {'status': 'skipped',
                         'reason': '--interrupt-uninstall was not requested'}},
               'host': {'kernel': platform.release(), 'uid': os.getuid(),
                        'mountNamespace': os.readlink('/proc/self/ns/mnt'),
                        'pidNamespace': os.readlink('/proc/self/ns/pid'),
                        'netNamespace': os.readlink('/proc/self/ns/net')}}
    try:
        if args.require_private_pid_namespace:
            receipt['host']['privateNamespaceBefore'] = observe_empty_process_namespace()
        run(args, receipt)
        if args.require_private_pid_namespace:
            receipt['host']['privateNamespaceAfter'] = observe_empty_process_namespace()
        receipt['status'] = 'diagnostic-complete'
    except Exception as error:
        receipt.update(status='diagnostic-failed', failure=f'{type(error).__name__}: {error}')
        raise
    finally:
        write_json(report, receipt)
        print(report, flush=True)


if __name__ == '__main__':
    main()
