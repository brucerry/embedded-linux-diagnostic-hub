"""Harmless Safari download quarantine probe on disposable macOS runners."""
import hashlib
from http.server import BaseHTTPRequestHandler, HTTPServer
import io
import json
from pathlib import Path
import platform
import re
import secrets
import subprocess
import sys
import threading
import time
import zipfile


def fixture():
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w') as z:
        z.writestr('diagnostic-hub-probe.txt', 'Browser download provenance fixture. No executable payload.\n')
    return buf.getvalue()


def create_server(filename, data, seen):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_GET(self):
            if self.path != '/' + filename:
                self.send_error(404)
                return
            agent = self.headers.get('User-Agent', '')
            self.send_response(200)
            self.send_header('Content-Type', 'application/zip')
            self.send_header('Content-Disposition', f'attachment; filename="{filename}"')
            self.send_header('Content-Length', str(len(data)))
            self.send_header('Cache-Control', 'no-store')
            self.end_headers()
            self.wfile.write(data)
            if 'Safari/' in agent and all(x not in agent for x in ('Chrome/', 'Chromium/', 'Edg/')):
                seen.set()

    return HTTPServer(('127.0.0.1', 0), Handler)


def verdict(launched, request, same_bytes, quarantine):
    if not launched:
        return 'launch_request_refused'
    if not request:
        return 'no_safari_request_observed'
    if not same_bytes:
        return 'exact_download_not_observed'
    if not quarantine:
        return 'safari_quarantine_not_observed'
    return 'safari_download_quarantine_observed'


def probe(arch):
    if platform.system() != 'Darwin' or platform.machine() != arch or arch not in ('arm64', 'x86_64'):
        raise ValueError('native runner architecture mismatch')
    filename = f'hub-browser-provenance-{secrets.token_hex(16)}.zip'
    download_dir = Path.home() / 'Downloads'
    path = download_dir / filename
    if download_dir.is_symlink() or path.exists() or path.is_symlink():
        raise ValueError('unexpected download path')
    seen = threading.Event()
    data = fixture()
    same_bytes = quarantine = False
    with create_server(filename, data, seen) as server:
        worker = threading.Thread(target=server.serve_forever, daemon=True)
        worker.start()
        try:
            try:
                p = subprocess.run(['/usr/bin/open', '-a', 'Safari', f'http://127.0.0.1:{server.server_port}/{filename}'],
                                   capture_output=True, timeout=10)
                launched = p.returncode == 0
            except subprocess.TimeoutExpired:
                launched = False
            if launched:
                deadline = time.monotonic() + 32
                while time.monotonic() < deadline:
                    if not path.is_symlink() and path.is_file() and path.stat().st_size == len(data):
                        same_bytes = hashlib.sha256(path.read_bytes()).digest() == hashlib.sha256(data).digest()
                        if same_bytes:
                            x = subprocess.run(['/usr/bin/xattr', '-p', 'com.apple.quarantine', str(path)],
                                               capture_output=True, timeout=5)
                            if x.returncode == 0:
                                quarantine = bool(re.fullmatch(rb'[0-9a-fA-F]+;[0-9a-fA-F]+;Safari(?:;[^\r\n]*)?\r?\n?',
                                                               x.stdout))
                        if same_bytes and quarantine and seen.is_set():
                            break
                    time.sleep(.4)
        finally:
            server.shutdown()
            worker.join(timeout=3)
    return dict(arch=arch, diagnosticOnly=True, status=verdict(launched,seen.is_set(),same_bytes,quarantine),
                safariLaunchRequested=launched, safariRequest=seen.is_set(), archiveBytesMatch=same_bytes,
                safariQuarantine=quarantine, quarantineWrittenByTest=False, securityPolicyChanged=False,
                productDownloaded=False, gatekeeperQualified=False, releaseAcceptance=False)


if __name__ == '__main__':
    print('::notice title=Harmless macOS browser download provenance::' + json.dumps(probe(sys.argv[1]), separators=(',', ':')))
