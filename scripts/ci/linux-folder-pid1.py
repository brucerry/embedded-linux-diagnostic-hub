#!/usr/bin/env python3
"""Run as the only initial process of a private, loopback-only PID namespace.

Capture the supervisor's executable, kernel and every orphan's real wait status.
Do not kill/reclassify a survivor as ordinary application shutdown.
"""
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import socket
import subprocess
import sys
import time

def require(condition, message):
    if not condition:
        raise RuntimeError(message)

def empty():
    names = sorted(int(p.name) for p in Path('/proc').iterdir() if p.name.isdecimal())
    require(names == [1] and os.getpid() == 1 and os.readlink('/proc/1/exe') == os.readlink('/proc/self/exe'),
            'The private process namespace is not empty')
    return names

def sha256(path):
    with path.open('rb') as src:
        return hashlib.file_digest(src, 'sha256').hexdigest() if hasattr(hashlib, 'file_digest') else hashlib.sha256(src.read()).hexdigest()

def main():
    executable, mode = sys.argv[1:]
    role = {'--same-run-lifecycle': 'lifecycle', '--same-run-repair': 'repair',
            '--same-run-recovery': 'recovery', '--distinct-update-only': 'distinct-update'}[mode]
    require(os.geteuid() == os.getuid() > 0 and platform.machine() == 'x86_64', 'Expected ordinary x64 observer')
    ids = [os.environ[k] for k in ('GITHUB_RUN_ID', 'GITHUB_RUN_ATTEMPT')]
    require(all(re.fullmatch(r'[1-9]\d*', item) for item in ids), 'Missing Actions run')
    node = Path(executable).resolve(strict=True)
    runtime = {'platform': 'linux', 'arch': 'x64', 'osRelease': platform.release(),
               'node': subprocess.check_output([node, '-p', 'process.versions.node'], text=True).strip(),
               'executable': str(node), 'executableSHA256': sha256(node)}
    out = {'role': role, 'runId': ids[0], 'runAttempt': ids[1], 'sourceCommit': os.environ['GITHUB_SHA'],
           'runtime': runtime, 'uid': os.getuid(), 'interfaces': [v for _, v in socket.if_nameindex()],
           'namespaces': {key: os.readlink('/proc/self/ns/' + key) for key in ('mnt', 'pid', 'net')},
           'before': empty()}
    require(out['interfaces'] == ['lo'] and runtime['node'].startswith('24.'), 'Unexpected display host')
    command = [node, '--import', 'tsx', 'scripts/ci/linux-menu-packaged-envelope.mts', mode]
    worker = subprocess.Popen(command)
    require(os.path.samefile('/proc/%d/exe' % worker.pid, node), 'Wrong worker image')
    out['worker'] = {'pid': worker.pid, 'mode': mode, 'exitCode': worker.wait()}
    require(out['worker']['exitCode'] == 0, 'The installer supervisor failed')
    adopted = []
    deadline = time.monotonic() + 25
    while True:
        try:
            pid, status = os.waitpid(-1, os.WNOHANG)
        except ChildProcessError:
            break
        require(time.monotonic() < deadline and len(adopted) < 4096, 'Descendants failed to retire')
        if pid:
            adopted.append({'pid': pid, 'status': status, 'returnCode': os.waitstatus_to_exitcode(status)})
        else:
            time.sleep(0.05)
    out.update(adopted=adopted, after=empty())
    require(sha256(node) == runtime['executableSHA256'], 'The observer changed')
    with Path('validation', 'linux-folder-witness-' + '-'.join([*ids, role, 'pid1.json'])).open('x') as dest:
        json.dump(out, dest, separators=(',', ':'))
        dest.write('\n')

if __name__ == '__main__':
    main()
