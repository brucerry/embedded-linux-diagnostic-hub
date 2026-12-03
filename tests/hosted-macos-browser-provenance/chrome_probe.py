"""Harmless Chrome download quarantine probe on disposable macOS runners."""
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


def fixture(name, payload):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w') as z:
        z.writestr(name, payload)
    return buf.getvalue()


def create_server(filename, data, seen, content_type):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_GET(self):
            if self.path != '/' + filename:
                self.send_error(404)
                return
            agent = self.headers.get('User-Agent', '')
            self.send_response(200)
            self.send_header('Content-Type', content_type)
            self.send_header('Content-Disposition', f'attachment; filename="{filename}"')
            self.send_header('Content-Length', str(len(data)))
            self.send_header('Cache-Control', 'no-store')
            self.end_headers()
            self.wfile.write(data)
            if 'Chrome/' in agent and all(x not in agent for x in ('Chromium/', 'Edg/', 'OPR/')):
                seen.set()

    return HTTPServer(('127.0.0.1', 0), Handler)


def verdict(launched, request, same_bytes, quarantine):
    if not launched:
        return 'launch_request_refused'
    if not request:
        return 'no_chrome_request_observed'
    if not same_bytes:
        return 'exact_download_not_observed'
    if not quarantine:
        return 'chrome_quarantine_not_observed'
    return 'chrome_download_quarantine_observed'


def inspect(path, data):
    try:
        if path.is_symlink() or not path.is_file() or path.stat().st_size != len(data):
            return False, False
        if hashlib.sha256(path.read_bytes()).digest() != hashlib.sha256(data).digest():
            return False, False
    except FileNotFoundError:
        return False, False
    x = subprocess.run(['/usr/bin/xattr', '-p', 'com.apple.quarantine', str(path)],
                       capture_output=True, timeout=5)
    return True, x.returncode == 0 and bool(re.fullmatch(
        rb'[0-9a-fA-F]+;[0-9a-fA-F]+;Google Chrome(?:;[^\r\n]*)?\r?\n?', x.stdout))


def probe(arch, is_zip):
    if platform.system() != 'Darwin' or platform.machine() != arch or arch not in ('arm64', 'x86_64'):
        raise ValueError('native runner architecture mismatch')
    stem = f'hub-browser-provenance-{secrets.token_hex(16)}'
    filename = stem + ('.zip' if is_zip else '.hubprobe')
    download_dir = Path.home() / 'Downloads'
    path = download_dir / filename
    member = stem + '.txt'
    expanded_paths = [download_dir / member, download_dir / stem / member] if is_zip else []
    watched = [path, *expanded_paths]
    if download_dir.is_symlink() or any(p.exists() or p.is_symlink() for p in watched):
        raise ValueError('unexpected download path')
    payload = f'Chrome provenance fixture {stem}. No executable payload.\n'.encode()
    data = fixture(member, payload) if is_zip else payload
    seen = threading.Event()
    same_bytes = quarantine = expanded = expanded_quarantine = False
    with create_server(filename, data, seen, 'application/zip' if is_zip else 'application/octet-stream') as server:
        worker = threading.Thread(target=server.serve_forever, daemon=True)
        worker.start()
        try:
            try:
                p = subprocess.run(['/usr/bin/open', '-a', 'Google Chrome', f'http://127.0.0.1:{server.server_port}/{filename}'],
                                   capture_output=True, timeout=10)
                launched = p.returncode == 0
            except subprocess.TimeoutExpired:
                launched = False
            if launched:
                deadline = time.monotonic() + 28
                while time.monotonic() < deadline:
                    match, marker = inspect(path, data)
                    same_bytes |= match
                    quarantine |= marker
                    for expanded_path in expanded_paths:
                        if expanded_path.parent.is_symlink():
                            continue
                        match, marker = inspect(expanded_path, payload)
                        expanded |= match
                        expanded_quarantine |= marker
                    if seen.is_set() and (quarantine or expanded_quarantine):
                        break
                    time.sleep(.1)
        finally:
            server.shutdown()
            worker.join(timeout=3)
    return dict(arch=arch, fixture='zip' if is_zip else 'opaque', diagnosticOnly=True,
                status=verdict(launched,seen.is_set(),same_bytes,quarantine),
                chromeLaunchRequested=launched, chromeRequest=seen.is_set(), exactDownloadObserved=same_bytes,
                chromeQuarantine=quarantine, exactExpandedMemberObserved=expanded,
                expandedChromeQuarantine=expanded_quarantine, quarantineWrittenByTest=False, securityPolicyChanged=False,
                productDownloaded=False, gatekeeperQualified=False, releaseAcceptance=False)


if __name__ == '__main__':
    for is_zip in (True,):
        print('::notice title=macOS Chrome download provenance::' + json.dumps(probe(sys.argv[1], is_zip), separators=(',', ':')))
