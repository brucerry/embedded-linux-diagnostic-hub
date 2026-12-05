"""Single pinned archive for a disposable browser on the same hosted job.

A loopback response is not proof of Internet-origin quarantine or public
release acceptance. No policy changes, external transfers, or bundle launch.
"""
import hashlib
import os
import re
import stat
from pathlib import Path
from secrets import token_hex
from threading import Event
from http.server import BaseHTTPRequestHandler, HTTPServer
from html import escape

LIMIT=268435456
def identity(st): return st.st_dev,st.st_ino,st.st_size,st.st_mtime_ns,st.st_ctime_ns

class PinnedZip:
    def __init__(self, job_root, path, arch, sha, expected_bytes):
        if arch not in ("x64","arm64") or not re.fullmatch("[0-9a-f]{64}",sha):
            raise ValueError("archive-pin-unselected")
        if type(expected_bytes) is not int or not 0 < expected_bytes <= LIMIT:
            raise ValueError("archive-pin-size")
        self.name=f"Diagnostic-Hub-macos-{arch}.zip"
        root=Path(job_root)
        item=Path(path)
        if not root.is_absolute() or item != root/self.name or root.resolve(strict=True)!=root:
            raise ValueError("archive-pin-path")
        seen=item.lstat()
        if not stat.S_ISREG(seen.st_mode) or seen.st_nlink!=1 or seen.st_size!=expected_bytes:
            raise ValueError("archive-pin-file")
        f=os.fdopen(os.open(item,os.O_RDONLY|os.O_NOFOLLOW),"rb")
        try:
            self.file,self.before,self.path=f,identity(seen),item
            self.sha,self.size=sha,expected_bytes
            self.require_unchanged()
            if f.read(4)!=b"PK\x03\x04": raise ValueError("archive-pin-zip-format")
            f.seek(0)
            if hashlib.file_digest(f,"sha256").hexdigest()!=self.sha: raise ValueError("archive-pin-digest")
            self.require_unchanged()
        except Exception:
            f.close()
            raise
    def require_unchanged(self):
        if identity(os.fstat(self.file.fileno()))!=self.before or identity(self.path.lstat())!=self.before:
            raise ValueError("archive-pin-identity-changed")
    def __enter__(self): return self
    def __exit__(self,*_): self.file.close()

def decide(client, hosts, expected_host, method, path, index, asset, used, transfers):
    if client!="127.0.0.1" or hosts!=[expected_host] or transfers: return "refuse"
    if method!="GET": return "refuse"
    if path==index: return "index"
    if path==asset and not used: return "archive"
    return "refuse"

class Delivery(HTTPServer):
    def __init__(self, archive):
        self.archive=archive
        self.token=token_hex(24)
        self.index=f"/{self.token}/"
        self.asset=self.index+archive.name
        self.used=False
        self.completed=Event()
        super().__init__(("127.0.0.1",0),Handler)
        self.host=f"127.0.0.1:{self.server_port}"
        self.url=f"http://{self.host}{self.index}"
        self.timeout=.5

class Handler(BaseHTTPRequestHandler):
    def log_message(self,*_): pass
    def setup(self):
        self.request.settimeout(7)
        super().setup()
    def respond(self, status, mime, size):
        self.send_response_only(status)
        self.send_header("Content-Type",mime)
        self.send_header("Content-Length",str(size))
        self.send_header("Cache-Control","no-store")
        self.send_header("X-Content-Type-Options","nosniff")
        self.send_header("Referrer-Policy","no-referrer")
        self.send_header("Connection","close")
    def do_GET(self):
        s=self.server
        ranges=any(self.headers.get_all(x) for x in ("Range","Transfer-Encoding","Content-Length"))
        variant=decide(self.client_address[0],self.headers.get_all("Host"),s.host,self.command,
                       self.path,s.index,s.asset,s.used,ranges)
        if variant=="refuse":
            self.respond(404,"text/plain",0);self.end_headers();return
        if variant=="index":
            page=f'<!doctype html><meta charset="utf-8"><a href="{escape(s.asset)}">{escape(s.archive.name)}</a>'.encode()
            self.respond(200,"text/html",len(page))
            self.send_header("Content-Security-Policy","default-src 'none'; base-uri 'none'; frame-ancestors 'none'")
            self.end_headers();self.wfile.write(page);return
        s.used=True
        a=s.archive
        a.require_unchanged()
        self.respond(200,"application/zip",a.size)
        self.send_header("Content-Disposition",f'attachment; filename="{a.name}"')
        self.end_headers()
        h=hashlib.sha256()
        left=a.size
        a.file.seek(0)
        while left:
            part=a.file.read(min(left,1024*1024))
            if not part: raise ValueError("short archive")
            left-=len(part);h.update(part);self.wfile.write(part)
        self.wfile.flush()
        a.require_unchanged()
        if h.hexdigest()!=a.sha: raise ValueError("stream digest differs")
        s.completed.set()
