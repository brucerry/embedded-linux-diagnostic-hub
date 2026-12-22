"""Owned Linux controlling PTY; stdin is an EOF-only lifecycle port."""
import errno
import os
import pathlib
import pty
import selectors
import sys
import termios

READY = b"HUB_OWNED_PTY_READY\r\n"


def main():
    assert len(sys.argv) == 1
    rc = pathlib.Path(__file__).with_name("gateway-linux-pty-rc.sh")
    assert rc.is_file() and not rc.is_symlink()
    reader, writer = os.pipe()
    pid, fd = pty.fork()
    if pid == 0:
        try:
            os.close(writer)
            os.set_inheritable(reader, True)
            own = os.open("/dev/tty", os.O_NOCTTY | os.O_RDWR)
            try:
                assert os.tcgetpgrp(own) == os.getpgrp() == os.getpid()
            finally:
                os.close(own)
            settings = termios.tcgetattr(1)
            settings[1] |= termios.OPOST | termios.ONLCR
            termios.tcsetattr(1, termios.TCSANOW, settings)
            os.execve("/bin/bash", ["/bin/bash", "--noprofile", "--rcfile", str(rc.resolve(strict=True)), "-i"],
                      {"PATH": "/usr/bin:/bin", "TERM": "xterm-256color",
                       "HOME": "/nonexistent", "HISTFILE": "/dev/null",
                       "LC_ALL": "C", "HUB_PTY_STOP": str(reader)})
        except BaseException:
            os._exit(93)
    os.close(reader)
    observed = bytearray()
    bad_input = False
    bad_output = False
    marker_sent = False
    stopped = False
    observed_owner_eof = False
    with selectors.DefaultSelector() as poll:
        poll.register(fd, selectors.EVENT_READ, "pty")
        poll.register(0, selectors.EVENT_READ, "stop")
        def request_stop():
            nonlocal stopped
            if not stopped:
                stopped = True
                poll.unregister(0)
                os.close(writer)
        while poll.get_map():
            for key, _ in poll.select():
                if key.data == "stop":
                    if not stopped:
                        bad_input = bool(os.read(0, 1024))
                        observed_owner_eof = not bad_input and marker_sent
                        request_stop()
                    continue
                try:
                    data = os.read(fd, 4096)
                except OSError as error:
                    if error.errno != errno.EIO:
                        raise
                    data = b""  # Linux master EIO after last slave closes.
                if not data:
                    poll.unregister(fd)
                    os.close(fd)
                    request_stop()
                    continue
                if bad_output:
                    continue
                observed.extend(data)
                if len(observed) > len(READY) or not READY.startswith(observed):
                    bad_output = True
                    request_stop()
                    continue
                if observed == READY and not marker_sent:
                    marker_sent = True
                    os.write(1, READY)
    waited, status = os.waitpid(pid, 0)
    assert waited == pid and os.WIFEXITED(status) and os.WEXITSTATUS(status) == 0
    assert marker_sent and observed == READY and not bad_output and not bad_input and observed_owner_eof and stopped
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (AssertionError, OSError):
        print("HUB_OWNED_PTY_NONPASS", file=sys.stderr)
        raise SystemExit(1)
