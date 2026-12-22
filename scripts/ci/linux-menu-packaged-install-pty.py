"""Run the packaged menu install once in its runner-owned test home."""
import errno
import os
import pathlib
import pty
import re
import select
import sys
import time


def run():
    assert len(sys.argv) in (4,5,6)
    home = pathlib.Path(sys.argv[1]).resolve(strict=True)
    target = pathlib.Path(sys.argv[2])
    version = sys.argv[3]
    assert home.name.startswith('.hub-package-') and home.stat().st_uid == os.getuid()
    operation = sys.argv[4] if len(sys.argv) >= 5 else 'install'
    assert (len(sys.argv) == 6) == (operation == 'update')
    predecessor = sys.argv[5] if operation == 'update' else version
    if operation == 'update':
        assert version == '0.6.0' and predecessor == '0.5.99'
    assert operation in ('install','repair','update','uninstall-current','busy-refuse')
    assert target == home / 'installed' and target.exists() == (operation != 'install')
    source = home / ('update-envelope/app' if operation == 'update' else 'envelope/app')
    entry = source / 'resources/linux-setup-install.sh'
    assert entry.is_file() and not entry.is_symlink()
    assert (source.parent / 'diagnostic-hub-setup-payload.json').is_file()
    env = {
        'PATH': '/usr/bin:/bin', 'LANG': 'C.UTF-8', 'HOME': str(home),
        'XDG_CONFIG_HOME': str(home / 'config'), 'XDG_DATA_HOME': str(home / 'data'),
        'DIAGNOSTIC_HUB_CI_SETUP_CUSTODY': '1',
    }
    argv = [str(entry), '--operation', 'uninstall-current' if operation == 'busy-refuse' else operation, '--menu', '--terminal',
            '--no-launch', '--version', version, '--install-directory', str(target)]
    pid, master = pty.fork()
    if pid == 0:
        try:
            os.execve(str(entry), argv, env)
        finally:
            os._exit(125)
    deadline = time.monotonic() + 100
    prompt = b'Enter/cancel leaves everything unchanged: '
    success = (b'Linux setup operation completed; previous transaction artifacts remain retained.' if operation in ('install', 'repair', 'update') else b'Linux current payload and reviewed menu shortcut removed.')
    output = bytearray()
    submitted = False
    reviewed_operation = None
    applied_confirmations = 0
    status = None
    try:
        while time.monotonic() < deadline:
            if not select.select([master], [], [], 0.2)[0]:
                continue
            try:
                part = os.read(master, 4096)
            except OSError as error:
                if error.errno != errno.EIO:
                    raise
                part = b''
            if not part:
                break
            output.extend(part)
            assert len(output) <= 65536
            if not submitted and prompt in output:
                if operation in ('repair', 'update'):
                    want = ('\nDiagnostic Hub Linux setup\nOperation: ' + operation + '\nApplication: ' + str(target)
                            + '\nCandidate version: ' + version + '\nInstalled version: ' + predecessor
                            + '\nSettings/reports: ' + str(home / 'config' / 'DiagnosticHub' / 'profiles') + '/')
                    review = output.decode('utf-8', 'strict').replace('\r\n', '\n')
                    assert review.startswith(want) and re.fullmatch(r'[a-f0-9-]{36}', review[len(want):len(want)+36])
                    assert review[len(want)+36:] == ('\nPrevious payloads are retained. No Finalize or removal is performed.'
                        '\nType "apply menu" or "apply no-menu" to apply this operation;'
                        ' Enter/cancel leaves everything unchanged: ')
                    reviewed_operation = operation
                assert target.exists() == (operation != 'install')
                submitted = True
                if operation == 'busy-refuse':
                    assert os.write(master, b'\n') == 1
                else:
                    assert os.write(master, b'apply menu\n') == 11
                    applied_confirmations += 1
        while time.monotonic() < deadline:
            got, value = os.waitpid(pid, os.WNOHANG)
            if got == pid:
                status = os.waitstatus_to_exitcode(value)
                break
            time.sleep(0.05)
    finally:
        os.close(master)
    if operation == 'busy-refuse':
        if status != 78 or submitted:
            code = re.search(rb'HUB_BUSY_CUSTODY_CODE=[A-Z_0-9:]{1,220}(?=\r?\n)', output)
            if code:
                print(code.group(0).decode('ascii'), file=sys.stderr)
            retained = b'Linux setup stopped with retained unresolved ownership.' in output
            refused = b'Linux setup refused this operation.' in output
            print(f'PACKAGED_BUSY_NONPASS prompt={submitted} status={status} retained={retained} refused={refused}', file=sys.stderr)
        assert status == 78 and not submitted, 'Busy setup did not refuse before confirmation.'
        assert b'Linux setup refused this operation. No completion is claimed.' in output
        assert target.exists()
        print('PACKAGED_BUSY_UNINSTALL_REFUSED_BEFORE_CONFIRMATION')
        print(f'PACKAGED_BUSY_STATUS exit={status} submitted={int(submitted)}')
        return
    if status != 0 or not submitted or success not in output:
        # Report only fixed classifications, not private paths or raw terminal contents.
        known = ('retained unresolved' if b'retained unresolved ownership' in output
                 else 'refused' if b'refused this operation' in output
                 else 'unsupported packaged entry' if b'entry unavailable' in output
                 else 'no expected completion')
        code = re.search(rb'HUB_BUSY_CUSTODY_CODE=[A-Z_0-9:]{1,220}(?=\r?\n)', output)
        if code:
            print(code.group(0).decode('ascii'), file=sys.stderr)
        details = re.search(rb'HUB_CI_SETUP_REFUSAL=[a-z-]+:[A-Z_a-z0-9]+:[A-Z_a-z0-9]+(?=\r?\n)', output)
        if details:
            print(details.group(0).decode('ascii'), file=sys.stderr)
        raise RuntimeError(f'PACKAGED_MENU_INSTALL_NONPASS: prompt={submitted}, status={status}, {known}')
    assert target.exists() == (operation in ('install', 'repair', 'update'))
    if operation in ('repair', 'update'):
        assert reviewed_operation == operation and applied_confirmations == 1
        print(f'PACKAGED_{operation.upper()}_STATUS exit={status} submitted={applied_confirmations}')
        return
    assert operation in ('install', 'uninstall-current') and applied_confirmations == 1
    print('PACKAGED_MENU_INSTALL_EXPLICIT_CONFIRMATION_OK' if operation == 'install' else 'PACKAGED_MENU_UNINSTALL_EXPLICIT_CONFIRMATION_OK')


if __name__ == '__main__':
    run()
