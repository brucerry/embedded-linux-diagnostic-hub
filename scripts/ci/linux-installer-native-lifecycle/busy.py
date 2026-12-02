"""Observe native maintenance refusal while the exact disposable installed Hub is open."""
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
import subprocess
import time

ROOT = Path('/home/hub-install-ci')
TARGET = ROOT/'apps/Diagnostic-Hub'
APP = TARGET/'app/diagnostic-hub'
ENTRY = ROOT/'envelope/app/resources/linux-setup-install.sh'
RESULT = ROOT/'result'
REFUSAL = b'Linux setup refused this operation. No completion is claimed.'


def digest(file, initial):
    h = hashlib.sha256()
    with os.fdopen(os.open(file, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), 'rb') as f:
        assert identity(os.fstat(f.fileno())) == identity(initial)
        size = 0
        for block in iter(lambda: f.read(1 << 20), b''):
            size += len(block)
            assert size <= initial.st_size
            h.update(block)
        assert size == initial.st_size
        assert identity(os.fstat(f.fileno())) == identity(initial)
    return h.hexdigest()


def identity(s):
    return s.st_dev, s.st_ino, s.st_uid, s.st_mode, s.st_size, s.st_mtime_ns, s.st_ctime_ns


def snapshot(*roots):
    result = {}
    for n, root in enumerate(roots):
        entries = [root, *root.rglob('*')]
        assert len(entries) <= 1024
        for p in entries:
            s = p.lstat()
            assert s.st_uid == os.getuid()
            if stat.S_ISDIR(s.st_mode):
                marker = None
            else:
                assert stat.S_ISREG(s.st_mode) and s.st_nlink == 1 and s.st_size <= 256*1024**2
                marker = digest(p, s)
            result[f'{n}:{p.relative_to(root)}'] = (identity(s), marker)
    return result


def require_refusal(transcript, status):
    assert status == 78 and REFUSAL in transcript
    assert b'Enter/cancel leaves everything unchanged:' not in transcript
    assert b'Linux setup operation completed' not in transcript
    assert b'retained unresolved ownership' not in transcript


def stage(label):
    assert re.fullmatch('[a-z-]{4,45}', label)
    (RESULT/'busy-stage.txt').write_text(label+'\n')


def window_observed(x, pid):
    d = x['open_display'](None)
    assert d
    try:
        atom = x['atom']
        p = atom(d, b'_NET_WM_PID', 1)
        card = atom(d, b'CARDINAL', 1)
        if not p or not card:
            return False
        return any(x['get_words'](d, w, p, card) == [pid] and x['viewable_application_window'](d, w)
                   for w in x['children'](d, x['root_window'](d)))
    finally:
        x['close_display'](d)


def setup_refusal(env, app):
    pid, master = pty.fork()
    if not pid:
        os.execve(str(ENTRY), [str(ENTRY), '--install-directory', str(TARGET),
            '--version', '0.6.0', '--operation', 'repair', '--terminal', '--no-menu', '--no-launch'], env)
    os.set_blocking(master, False)
    transcript = bytearray()
    status, eof = None, False
    end = time.monotonic() + 30
    try:
        while time.monotonic() < end and (status is None or not eof):
            assert app.poll() is None, 'app exited during maintenance observation'
            if status is None:
                got, code = os.waitpid(pid, os.WNOHANG)
                if got:
                    status = os.waitstatus_to_exitcode(code)
            if not eof and select.select([master], [], [], .08)[0]:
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
            # The harness never sends consent. An unexpected prompt is itself a failure.
            assert b'Enter/cancel leaves everything unchanged:' not in transcript
        assert eof and not Path('/proc', str(pid)).exists()
        require_refusal(transcript, status)
        return bytes(transcript)
    finally:
        os.close(master)


def main():
    stage('busy-started')
    env = os.environ.copy()
    uid = os.getuid()
    assert uid == os.geteuid() == 21394 and env['HOME'] == str(ROOT)
    assert env['DISPLAY'] == ':181' and env['XAUTHORITY'] == str(ROOT/'busy-display.auth')
    assert os.readlink('/proc/self/ns/net') != env['OUTER_NETNS']
    assert [name for _, name in socket.if_nameindex()] == ['lo']
    assert (RESULT/'firstboot-stage.txt').read_text().strip() == 'firstboot-passed'
    x = runpy.run_path(str(ROOT/'window-close.py'))
    sentinel = ROOT/'config/sentinel'
    profile_before = digest(sentinel, sentinel.lstat())
    with (RESULT/'busy-app-output').open('xb') as app_log:
        # Use the same direct executable and bundled library directory as installed first boot,
        # not the portable AppRun wrapper or the maintenance helper.
        app_env = dict(env, LD_LIBRARY_PATH=str(TARGET/'app/usr/lib'))
        app = subprocess.Popen([str(APP)], cwd=TARGET, env=app_env, stdin=subprocess.DEVNULL,
                               stdout=app_log, stderr=subprocess.STDOUT)
        proc = Path('/proc', str(app.pid))
        end = time.monotonic() + 28
        appeared = False
        try:
            while time.monotonic() < end and app.poll() is None:
                try:
                    appeared = (proc/'exe').readlink() == APP and window_observed(x, app.pid)
                except OSError:
                    appeared = False
                if appeared:
                    break
                time.sleep(.1)
            assert appeared, 'installed Hub window unavailable'
            stage('busy-app-observed')
            before = snapshot(TARGET.parent)
            stage('busy-maintenance-submitted')
            transcript = setup_refusal(env, app)
            assert app.poll() is None and (proc/'exe').readlink() == APP
            assert before == snapshot(TARGET.parent), 'installed or journal state changed'
            assert profile_before == digest(sentinel, sentinel.lstat())
            stage('busy-refused-without-mutation')
        finally:
            if appeared and app.poll() is None:
                x['request_close'](app.pid, APP)
                assert app.wait(timeout=20) == 0
    assert not proc.exists()
    work = '.DiagnosticHub-maintenance-' + hashlib.sha256(str(TARGET).encode()).hexdigest()[:20]
    data = {'schemaVersion':1, 'kind':'linux-folder-busy-diagnostic',
            'installationRecordSHA256':before['0:Diagnostic-Hub/.diagnostic-hub-installation.json'][1],
            'manifestSHA256':before['0:Diagnostic-Hub/.diagnostic-hub-release.json'][1],
            'completedJournalSHA256':before[f'0:{work}/completed-journal.json'][1],
            'appStayedOpenDuringRefusal':True,
            'helperExit':78, 'noConsentPrompt':True, 'installedAndMaintenanceUnchanged':True,
            'profileSentinelPreserved':True, 'ordinaryCloseObserved':True,
            'transcriptSHA256':hashlib.sha256(transcript).hexdigest(), 'releaseAcceptance':False}
    with (RESULT/'busy-receipt.json').open('x') as out:
        json.dump(data, out)
    stage('busy-passed')


if __name__ == '__main__':
    main()
