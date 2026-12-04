"""Sample only descendants of this private Linux subreaper. Polls are not a full event trace."""
import ctypes
import errno
import json
import os
from pathlib import Path
import subprocess
import sys
import time

from importlib.util import spec_from_file_location, module_from_spec
spec = spec_from_file_location('owned_census', Path(__file__).with_name('census.py'))
census = module_from_spec(spec)
spec.loader.exec_module(census)

def main():
    if len(sys.argv) < 5 or sys.argv[3] != '--':
        return 64
    grace = float(sys.argv[1])
    if not 0 <= grace <= 10:
        return 64
    libc = ctypes.CDLL(None, use_errno=True)
    enabled = ctypes.c_int()
    if (libc.prctl(36, 1, 0, 0, 0) or libc.prctl(37, ctypes.byref(enabled), 0, 0, 0)
            or enabled.value != 1):
        return 2
    root = os.getpid()
    if census.children(root):
        raise ValueError('Observer must start with no owned children')
    rows = {}
    races = polls = 0
    before_launch = time.monotonic_ns()
    def sample():
        nonlocal races, polls
        now = time.monotonic_ns()
        polls += 1
        queue = {root}
        visited = set()
        while queue:
            parent = queue.pop()
            if parent in visited:
                continue
            visited.add(parent)
            if len(visited) > 64:
                raise ValueError('Too many simultaneous owned descendants')
            try:
                child_ids = census.children(parent)
            except (FileNotFoundError, ProcessLookupError):
                races += 1
                continue
            for pid in child_ids:
                try:
                    ppid, ticks = census.identity(pid)
                except (FileNotFoundError, ProcessLookupError):
                    races += 1
                    continue
                if ppid != parent:
                    races += 1
                    continue
                key = (pid, ticks)
                entry = rows.get(key)
                if entry is None:
                    if len(rows) >= 256:
                        raise ValueError('Too many unique owned descendants')
                    entry = rows[key] = {'pid':pid, 'startTick':ticks, 'firstSeenNs':now,
                                        'lastSeenNs':now, 'parents':[ppid], 'samples':0}
                else:
                    if ppid not in entry['parents']:
                        entry['parents'].append(ppid)
                    entry['lastSeenNs'] = now
                entry['samples'] += 1
                queue.add(pid)

    child = subprocess.Popen(sys.argv[4:])
    while child.poll() is None:
        sample()
        time.sleep(0.02)
    driver_exit_seen = time.monotonic_ns()
    deadline = time.monotonic() + grace
    reaped = 0
    while True:
        sample()
        try:
            pid, _ = os.waitpid(-1, os.WNOHANG)
        except ChildProcessError as exc:
            if exc.errno != errno.ECHILD:
                raise
            if child.returncode:
                return 3
            finished = time.monotonic_ns()
            if census.children(root):
                raise ValueError('Owned children remain after waitpid')
            with Path(sys.argv[2]).open('x') as receipt:
                json.dump({'driverExit':0,'noOwnedChildren':True,'adoptedChildrenReaped':reaped,
                           'releaseAcceptance':False,'beforeLaunchNs':before_launch,
                           'driverExitSeenNs':driver_exit_seen,'closedNs':finished,
                           'capture':'bounded-linux-proc-snapshots','polls':polls,'samplingRaces':races,
                           'continuousTrace':False,'rows':list(rows.values())},receipt)
                receipt.write('\n')
            return 0
        if pid:
            reaped += 1
        if time.monotonic() >= deadline:
            print('Owned descendants did not retire within grace', file=sys.stderr)
            return 4
        if not pid:
            time.sleep(0.02)

if __name__ == '__main__':
    sys.exit(main())
