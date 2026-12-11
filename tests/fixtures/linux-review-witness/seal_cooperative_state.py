"""Seal the original installer journal against the already verified handoff."""
import hashlib
import os
import sys
from pathlib import Path

import admission
import bridge
import publish
from cooperative_install_state import read_original, sidecar


def main(work):
    os.umask(0o077)
    out = work / 'guest-input'
    descriptor = work / 'runtime-project/envelope/diagnostic-hub-setup-payload.json'
    trusted = admission.admit(out / 'install.cpio', out / 'install-handoff.json', descriptor)
    envelope = publish.read_owned(descriptor, 4 * 1024 * 1024)
    bridge.require(bridge.PIN == hashlib.sha256(envelope).hexdigest(), 'descriptor changed')
    raw = read_original(work / 'fresh-home', trusted['uid'], trusted['gid'], bridge.document(envelope))
    with (out / 'cooperative-journal.json').open('xb') as dest:
        dest.write(sidecar(raw, trusted))
        dest.flush()
        os.fsync(dest.fileno())
    print('COOPERATIVE_ORIGINAL_JOURNAL_SEALED')


if __name__ == '__main__':
    main(Path(sys.argv[1]))
