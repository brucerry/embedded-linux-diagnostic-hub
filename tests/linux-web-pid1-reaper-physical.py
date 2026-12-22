"""Physical namespace witnesses with SDK/process fixtures; no real browser or release acceptance."""
import importlib.util
import os
from pathlib import Path
import sys
import time

root = Path.cwd()
source = root / 'scripts/ci/observe-web-linux-pid1-reaper.py'
spec = importlib.util.spec_from_file_location('wait_only_reaper', source)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
assert os.getpid() == 1
node, mode = sys.argv[1:]
if mode == 'adopted-zombie':
    value = module.observe_namespace([node, str(root / 'tests/linux-web-namespace-retirement-physical.mjs'),
                                      'reaper-adopted-zombie'])
    assert value['adoptedReaped'] == {'ordinary': 1, 'nonzero': 0, 'signalled': 0}
    assert value['directObserver']['exitCode'] == 0
    assert value['postClosePids'] == [[1], [1]]
elif mode == 'live-overdue':
    begin = time.monotonic()
    command = 'import os,time\npid=os.fork()\nif pid == 0: time.sleep(.5)\nos._exit(0)'
    try:
        module.observe_namespace(['/usr/bin/python3', '-I', '-B', '-c', command],
                                 evidence_seconds=.1)
    except RuntimeError:
        assert time.monotonic() - begin >= .5
        assert module.pids() == [1]
    else:
        raise AssertionError('Overdue live orphan cannot qualify')
else:
    raise AssertionError('Unknown test mode')
print('Physical wait-only PID1 control passed; not a browser observation.')
