"""Witness a child of the test launcher without depending on its exit events."""
import os,select,time
from pathlib import Path
from contextlib import contextmanager
from supervise_quit_exit import start_ticks

@contextmanager
def arm_guest_pidfd(pid,start,require_uid):
    if type(pid) is not int or pid<2 or require_uid!=os.geteuid() or require_uid<=0:
        raise ValueError('wrong witness process scope')
    proc=Path('/proc')/str(pid)
    if proc.stat().st_uid!=require_uid or start_ticks(pid)!=start:
        raise ValueError('guest PID/start binding differs')
    fd=os.pidfd_open(pid)
    try:
        if proc.stat().st_uid!=require_uid or start_ticks(pid)!=start or select.select([fd],[],[],0)[0]:
            raise ValueError('cannot arm after process retirement')
        yield fd
    finally:os.close(fd)

def retirement_time(fd,deadline):
    remaining=deadline-time.monotonic()
    if not 0<remaining<=5:raise ValueError('retirement deadline')
    ready,_,err=select.select([fd],[],[fd],remaining)
    if err or not ready or time.monotonic()>deadline:raise ValueError('no process exit observed')
    return str(time.monotonic_ns())
