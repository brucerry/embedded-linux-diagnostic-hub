"""Test-only pass-through for a private guest socket. No host socket or network."""
import os
import socket
import subprocess
import sys

ARM_FD = 6
_REMAPPER = """
import fcntl, os, sys, termios
source = int(sys.argv[1])
target = int(sys.argv[2])
os.dup2(source, target, inheritable=True)
if source != target:
    os.close(source)
if sys.argv[3] == 'tty':
    os.setsid()
    fcntl.ioctl(0, termios.TIOCSCTTY, 0)
os.execv(sys.argv[4], sys.argv[4:])
"""

def start_launcher(argv, endpoint, challenge, *, stdin=None, stdout=None, stderr=None, controlling_tty=False):
    if endpoint.family != socket.AF_UNIX or endpoint.type != socket.SOCK_STREAM:
        raise ValueError('private Unix stream required')
    if (not isinstance(challenge, str) or len(challenge) != 32 or
            any(c not in '0123456789abcdef' for c in challenge)):
        raise ValueError('invalid arm challenge')
    if not argv or not os.path.isabs(argv[0]):
        raise ValueError('absolute launcher required')
    if controlling_tty and (type(stdin) is not int or stdin!=stdout or stdin!=stderr or not os.isatty(stdin)):
        raise ValueError('single dedicated PTY required')
    return subprocess.Popen(
        [sys.executable, '-I', '-S', '-c', _REMAPPER,
         str(endpoint.fileno()), str(ARM_FD), 'tty' if controlling_tty else 'none', *argv],
        pass_fds=(endpoint.fileno(),),
        env={**os.environ, 'HUB_TEST_ARM_CHALLENGE': challenge},
        stdin=stdin, stdout=stdout, stderr=stderr,
    )
