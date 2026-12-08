"""Hold one fixture-owned peer while the no-input installer observer runs."""
import hashlib
import json
import os
import pathlib
import runpy
import selectors
import stat
import subprocess
import sys

HELPER = '81cc4db5270aea5d0335a59a8d1b56e47745b0cd0078b4192a379895327aea8f'
CHILD = r"""
import ctypes, sys
libc = ctypes.CDLL(None, use_errno=True)
if libc.prctl(3, 0, 0, 0, 0) != 1 or libc.prctl(4, 0, 0, 0, 0) != 0:
    raise SystemExit(4)
if libc.prctl(3, 0, 0, 0, 0) != 0:
    raise SystemExit(5)
print('owned-peer-ready', flush=True)
raise SystemExit(0 if sys.stdin.buffer.read(1) == b'x' else 6)
"""


def check_peer(child, require_root):
    directory = pathlib.Path('/proc') / str(child.pid)
    owner, proc_stat = directory.lstat(), (directory / 'stat').lstat()
    if not (
        child.poll() is None
        and stat.S_ISDIR(owner.st_mode) and owner.st_uid == os.getuid()
        and stat.S_ISREG(proc_stat.st_mode) and proc_stat.st_uid != os.getuid() and (not require_root or proc_stat.st_uid == 0)
    ):
        raise RuntimeError('owned peer metadata did not reproduce runner condition')
    return owner.st_ino, proc_stat.st_ino, proc_stat.st_uid


def main(args):
    if os.getuid() == 0 or os.getuid() != os.geteuid():
        raise RuntimeError('nonprivileged fixture owner required')
    control = args == ['--control-only']
    if not control and (len(args) != 5 or args[1] != '--request' or args[3] != '--sha256'):
        raise RuntimeError('invalid fixed helper scope')
    helper = pathlib.Path(__file__).resolve().with_name('peer-refusal-pty.py')
    if not control:
        proc = pathlib.Path('/proc').lstat()
        if (proc.st_uid not in (0, os.getuid()) or not stat.S_ISDIR(proc.st_mode)
                or proc.st_mode & 0o7022 or not 0 < proc.st_ino <= 9007199254740991):
            raise RuntimeError('runner proc root identity not admitted')
        if pathlib.Path(args[0]).resolve(strict=True) != helper:
            raise RuntimeError('unexpected helper path')
        if hashlib.sha256(helper.read_bytes()).hexdigest() != HELPER:
            raise RuntimeError('helper bytes differ from the reviewed observer')
    peer = subprocess.Popen([sys.executable, '-IB', '-c', CHILD],
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    try:
        with selectors.DefaultSelector() as ready:
            ready.register(peer.stdout, selectors.EVENT_READ)
            if not ready.select(4) or peer.stdout.readline(32) != b'owned-peer-ready\n':
                raise RuntimeError('owned peer readiness not observed')
        pin = check_peer(peer, not control)
        if not control:
            original = sys.argv
            try:
                sys.argv = [str(helper), *args[1:]]
                runpy.run_path(str(helper), run_name='__main__')
            finally:
                sys.argv = original
        if check_peer(peer, not control) != pin:
            raise RuntimeError('owned peer changed while its receipt was pending')
    finally:
        if peer.poll() is None:
            peer.stdin.write(b'x')
            peer.stdin.flush()
        code = peer.wait(timeout=5)
        peer.stdin.close()
        peer.stdout.close()
        if code != 0:
            raise RuntimeError('owned peer did not retire normally')
    print(json.dumps({'controlledPeerRootOwnedStat': pin[2] == 0, 'controlledPeerDifferentStatOwner': True, 'peerRetiredNormally': True,
                      'installerObserverExecuted': not control, 'releaseAcceptance': False},
                     sort_keys=True))


if __name__ == '__main__':
    main(sys.argv[1:])
