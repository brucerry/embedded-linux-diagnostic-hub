"""Admit only observations for the collected, exact Debian interpreter."""
import re

ROOT = '/usr/lib/python3.13/lib-dynload/'
EXE = '/usr/bin/python3.13'
NAMES = ('_socket','_posixsubprocess','select','fcntl','termios')
HEX = re.compile(r'[a-f0-9]{64}')

def require(ok, reason):
    if not ok:
        raise ValueError(reason)

def identity(files, path, digest):
    item = files.get(path.lstrip('/'))
    return (isinstance(digest, str) and HEX.fullmatch(digest) and
            isinstance(item, dict) and item.get('sha256') == digest and
            type(item.get('bytes')) is int and item['bytes'] > 0)

def bind(manifest, receipt, elf_verified):
    require(manifest.get('schemaVersion') == 1, 'wrong runtime schema')
    files = manifest.get('files')
    require(isinstance(files, dict) and 1 <= len(files) <= 1600, 'invalid inventory')
    require(receipt.get('executable') == EXE and
            identity(files, EXE, receipt.get('executableSha256')), 'wrong interpreter identity')
    version = receipt.get('version')
    require(isinstance(version,str) and re.fullmatch(r'3\.13\.\d+',version) is not None,
            'wrong interpreter version')
    require(receipt.get('socketpair') is True, 'socketpair proof missing')
    modules = receipt.get('modules')
    require(isinstance(modules, dict) and set(modules) == set(NAMES), 'wrong module set')
    for name in NAMES:
        m = modules[name]
        require(isinstance(m,dict), 'invalid module record')
        basename = re.escape(name) + r'\.cpython-313-x86_64-linux-gnu\.so'
        pattern = re.escape(ROOT.lstrip('/')) + basename
        found = [p for p in files if re.fullmatch(pattern,p)]
        if m == {'kind':'builtin'}:
            require(not found, 'conflicting builtin and ELF: ' + name)
            continue
        require(set(m) == {'kind','path','sha256'} and m.get('kind') == 'file', 'unknown origin: ' + name)
        p = m.get('path')
        require(isinstance(p,str) and p.startswith('/') and found == [p.lstrip('/')]
                and p in elf_verified and identity(files,p,m.get('sha256')),
                'unverified extension: ' + name)
    return len(NAMES)

FILES_FOR_IMAGE = ('usr/bin/python3.13','usr/bin/Xvfb','usr/bin/xauth','usr/bin/xkbcomp','bin/busybox','lib64/ld-linux-x86-64.so.2')
STDLIB_FOR_IMAGE = tuple('usr/lib/python3.13/'+p for p in ('pty.py','socket.py','subprocess.py','concurrent/futures/thread.py'))
