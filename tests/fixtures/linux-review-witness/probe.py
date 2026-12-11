"""Observe mandatory module origins; no application or external connection."""
import hashlib
import importlib
import importlib.machinery
import json
from pathlib import Path
import socket
import sys

NAMES = ("_socket", "_posixsubprocess", "select", "fcntl", "termios")

def observe():
    records = {}
    for name in NAMES:
        module = importlib.import_module(name)
        spec = module.__spec__
        if name in sys.builtin_module_names:
            if spec.origin != "built-in" or spec.loader is not importlib.machinery.BuiltinImporter:
                raise RuntimeError("inconsistent built-in origin: " + name)
            records[name] = {"kind": "builtin"}
            continue
        if not isinstance(spec.loader, importlib.machinery.ExtensionFileLoader):
            raise RuntimeError("unexpected module loader: " + name)
        file = Path(spec.origin)
        if not file.is_absolute() or file.is_symlink() or not file.is_file():
            raise RuntimeError("invalid extension file: " + name)
        if not any(file.name == name + ext for ext in importlib.machinery.EXTENSION_SUFFIXES):
            raise RuntimeError("unexpected extension name: " + name)
        records[name] = {"kind": "file", "path": str(file),
                         "sha256": hashlib.sha256(file.read_bytes()).hexdigest()}
    left, right = socket.socketpair(socket.AF_UNIX, socket.SOCK_STREAM)
    with left, right:
        left.settimeout(1)
        right.settimeout(1)
        left.sendall(b'Hub')
        right.shutdown(socket.SHUT_WR)
        got = bytearray()
        while len(got) < 3:
            block = right.recv(3 - len(got))
            if not block:
                raise RuntimeError("short AF_UNIX probe")
            got.extend(block)
        if got != b'Hub':
            raise RuntimeError("AF_UNIX probe data mismatch")
    exe = Path("/proc/self/exe").resolve(strict=True)
    return {"executable":str(exe), "executableSha256":hashlib.sha256(exe.read_bytes()).hexdigest(),
            "version":sys.version.split()[0], "modules":records, "socketpair":True}

if __name__ == '__main__':
    print(json.dumps(observe(),sort_keys=True))
