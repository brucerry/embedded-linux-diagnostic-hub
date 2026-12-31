"""Exercise the observer between exclusive state creation and the first cursor write."""

import json
import os
import runpy
import sys
import tempfile
from pathlib import Path


def assert_refuses(poll, home, *, allow_initial_empty=False):
    try:
        poll(home, allow_initial_empty=allow_initial_empty)
    except RuntimeError as error:
        if str(error) == 'Unsafe removal state file':
            return
        raise
    raise AssertionError('The removal cursor passed an invalid state descriptor.')


def main():
    observer = runpy.run_path(sys.argv[1])
    poll = observer['removal_progress']
    with tempfile.TemporaryDirectory(dir=os.environ.get('RUNNER_TEMP', os.getcwd())) as temp:
        home = Path(temp).resolve()
        ledger = Path(f"{observer['maintenance'](home)}-uninstall")
        ledger.mkdir(mode=0o700)
        state = ledger / 'state.json'
        fd = os.open(state, os.O_CREAT | os.O_EXCL | os.O_RDWR, 0o600)
        try:
            assert poll(home, allow_initial_empty=True) is None
            assert_refuses(poll, home)
            os.fchmod(fd, 0o644)
            assert_refuses(poll, home, allow_initial_empty=True)
            os.fchmod(fd, 0o600)
            alias = ledger / 'alias.json'
            os.link(state, alias)
            assert_refuses(poll, home, allow_initial_empty=True)
            alias.unlink()
            os.ftruncate(fd, 8193)
            assert_refuses(poll, home, allow_initial_empty=True)
            os.ftruncate(fd, 0)
            assert os.pwrite(fd, b'{', 0) == 1
            try:
                poll(home, allow_initial_empty=True)
            except json.JSONDecodeError:
                pass
            else:
                raise AssertionError('A malformed nonempty removal cursor was admitted.')

            valid = {'schemaVersion': 1, 'snapshotSHA256': 'a' * 64, 'phase': 'prepared',
                     'index': 0, 'leaf': 'source', 'menu': 'source'}
            data = json.dumps(valid, separators=(',', ':')).encode()
            assert os.write(fd, data) == len(data)
            os.fsync(fd)
            assert poll(home, allow_initial_empty=True) == valid
            assert poll(home) == valid

            deleting = {**valid, 'phase': 'deleting', 'index': 1}
            data = json.dumps(deleting, separators=(',', ':')).encode()
            assert os.pwrite(fd, data, 0) == len(data)
            os.ftruncate(fd, len(data))
            os.fsync(fd)
            assert poll(home) == deleting
            os.ftruncate(fd, 0)
            assert_refuses(poll, home)
        finally:
            os.close(fd)
    print('Verified that only the initial empty private cursor is deferred.')


if __name__ == '__main__':
    main()
