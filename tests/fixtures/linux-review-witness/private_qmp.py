"""Observe only the exact local child over an owned Unix socket."""
import json
import os
import socket
import stat
import struct
import time
from pathlib import Path
from boot_shutdown import CAPABILITIES, unique

def observe(path, child_pid, *, deadline):
    path=Path(path)
    parent=path.parent
    owner=parent.lstat()
    if (stat.S_IFMT(owner.st_mode),stat.S_IMODE(owner.st_mode),owner.st_uid,owner.st_gid)!=(stat.S_IFDIR,0o700,os.getuid(),os.getgid()):
        raise ValueError("QMP parent is not private")
    with socket.socket(socket.AF_UNIX,socket.SOCK_STREAM) as s:
        while True:
            wait=deadline-time.monotonic()
            if wait<=0: raise TimeoutError("QMP connect deadline")
            s.settimeout(min(wait,.25))
            try:
                node=path.lstat()
                if not stat.S_ISSOCK(node.st_mode) or (node.st_uid,node.st_gid)!=(os.getuid(),os.getgid()):
                    raise ValueError("QMP socket type or owner changed")
                s.connect(str(path));break
            except (FileNotFoundError,ConnectionRefusedError,TimeoutError):
                time.sleep(min(.025,wait))
        peer=struct.unpack("3i",s.getsockopt(socket.SOL_SOCKET,socket.SO_PEERCRED,struct.calcsize("3i")))
        if peer!=(child_pid,os.getuid(),os.getgid()):
            raise ValueError("QMP peer is not the launched child")
        raw=bytearray()
        sent=False
        while True:
            wait=deadline-time.monotonic()
            if wait<=0: raise TimeoutError("QMP read deadline")
            s.settimeout(wait)
            block=s.recv(min(4096,16385-len(raw)))
            if not block: return bytes(raw)
            raw.extend(block)
            if len(raw)>16384: raise ValueError("QMP stream exceeds cap")
            if not sent and b'\n' in raw:
                head,_,_=raw.partition(b'\n')
                if len(head)>4096 or not isinstance(json.loads(head,object_pairs_hook=unique).get("QMP"),dict):
                    raise ValueError("bad QMP greeting")
                s.sendall(CAPABILITIES)
                sent=True
