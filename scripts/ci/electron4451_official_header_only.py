"""Observe only the first headers of the one approved public release GET."""
import ipaddress
import re
import socket
import ssl
import sys
import time
import urllib.parse

HOST = "github.com"
DELIVERY = "release-assets.githubusercontent.com"
ZIP = "electron-v44.5.1-linux-x64.zip"
RELEASE = "/electron/electron/releases/download/v44.5.1/" + ZIP
REQUEST = (
    "GET " + RELEASE + " HTTP/1.1\r\nHost: " + HOST +
    "\r\nAccept: application/octet-stream\r\nAccept-Encoding: identity"
    "\r\nUser-Agent: hub-byte-integrity/1\r\nConnection: close\r\n\r\n"
).encode("ascii")
HEADER_LIMIT = 65536
DELIVERY_PATH = re.compile(
    r"/github-production-release-asset-[0-9a-f]{6}/9384267/"
    r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}"
)
PRODUCT_PATH = re.compile(
    r"/github-production-release-asset-[0-9a-f]{6}/[1-9][0-9]{0,15}/"
    r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}"
)
ACCEPTED = ("attachment; filename=" + ZIP, 'attachment; filename="' + ZIP + '"')


def capture(stream, deadline):
    buf = bytearray()
    while len(buf) < HEADER_LIMIT:
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            return None, "header-deadline"
        stream.settimeout(min(remaining, 15))
        try:
            b = stream.recv(1)
        except TimeoutError:
            return None, "header-deadline"
        if not b:
            return None, "header-incomplete"
        buf.extend(b)
        # No recv/read invocation after the CRLFCRLF terminating the first header.
        if buf[-4:] == b"\r\n\r\n":
            return bytes(buf), None
    return None, "header-limit"


def classify_location(values):
    if not values:
        return "location-missing"
    if len(values) != 1:
        return "location-duplicate"
    location = values[0]
    if not (0 < len(location) <= 8192 and re.fullmatch(r"[\x21-\x7e]+", location)):
        return "location-shape"
    try:
        parsed = urllib.parse.urlsplit(location)
    except ValueError:
        return "location-parse"
    if parsed.scheme != "https":
        return "location-scheme"
    if parsed.netloc != DELIVERY:
        return "location-host"
    if parsed.fragment:
        return "location-fragment"
    if not DELIVERY_PATH.fullmatch(parsed.path):
        return "location-repository" if PRODUCT_PATH.fullmatch(parsed.path) else "location-path"
    try:
        rows = urllib.parse.parse_qsl(parsed.query, strict_parsing=True, errors="strict", max_num_fields=32)
    except (UnicodeError, ValueError):
        return "location-query-syntax"
    if not parsed.query:
        return "location-query-missing"
    query = dict(rows)
    if len(query) != len(rows):
        return "location-query-duplicate"
    cd = [query[k] for k in ("rscd", "response-content-disposition") if k in query]
    if not cd:
        return "attachment-missing"
    if len(cd) != 1:
        return "attachment-dual-agree" if cd[0] == cd[1] and cd[0] in ACCEPTED else "attachment-dual-other"
    if cd[0] not in ACCEPTED:
        return "attachment-mismatch"
    return "prior-redirect-pass"


def classify(raw):
    lines = raw[:-4].split(b"\r\n")
    m = re.fullmatch(rb"HTTP/1\.[01] ([1-5][0-9]{2})(?: [\x20-\x7e]*)?", lines[0])
    if m is None:
        return "status-line"
    status = m[1]
    values = []
    for line in lines[1:]:
        key, sep, value = line.partition(b":")
        if not sep or not re.fullmatch(rb"[!#$%&'*+\-.^_\x60|~0-9A-Za-z]+", key) or \
                re.search(rb"[\x00-\x08\x0a-\x1f\x7f]", value):
            return "header-grammar"
        if key.lower() == b"location":
            # http.client strips leading SP/HTAB; like the prior URL regex,
            # keep trailing OWS in the value so the exact shape check refuses.
            values.append(value.lstrip(b" \t").decode("iso-8859-1"))
    if status == b"200":
        return "direct-200"
    if status not in (b"302", b"307"):
        return "other-status"
    return classify_location(values)


def public_tcp443(record):
    if type(record) is not tuple or len(record) != 5:
        return False
    family, socktype, proto, _, addr = record
    if (family not in (socket.AF_INET, socket.AF_INET6) or socktype != socket.SOCK_STREAM or
            proto != socket.IPPROTO_TCP or type(addr) is not tuple or
            len(addr) != (2 if family == socket.AF_INET else 4) or
            type(addr[0]) is not str or type(addr[1]) is not int or addr[1] != 443):
        return False
    if family == socket.AF_INET6 and (addr[2:] != (0, 0) or
            any(type(v) is not int for v in addr[2:]) or "%" in addr[0]):
        return False
    try:
        ip = ipaddress.ip_address(addr[0])
    except ValueError:
        return False
    return (ip.version == (4 if family == socket.AF_INET else 6) and ip.is_global and
            not (ip.is_multicast or ip.is_reserved or ip.is_unspecified or ip.is_loopback or ip.is_link_local) and
            (ip.version == 4 or ip.ipv4_mapped is None and not ip.is_site_local))


def observe():
    phase = "dns"
    try:
        deadline = time.monotonic() + 45
        records = socket.getaddrinfo(HOST, 443, socket.AF_UNSPEC, socket.SOCK_STREAM, socket.IPPROTO_TCP)
        if not records:
            return "dns"
        if not public_tcp443(records[0]) or time.monotonic() >= deadline:
            return "dns-address"
        family, socktype, proto, _, addr = records[0]
        phase = "tls"
        ctx = ssl.create_default_context()
        with socket.socket(family, socktype, proto) as plain:
            plain.settimeout(15)
            plain.connect(addr)
            with ctx.wrap_socket(plain, server_hostname=HOST) as wire:
                phase = "request"
                wire.sendall(REQUEST)
                phase = "header-transport"
                raw, result = capture(wire, deadline)
                # The TLS connection is closed before header classification.
        return result if result is not None else classify(raw)
    except Exception:
        return phase


if __name__ == "__main__":
    if sys.argv[1:]:
        print("HUB_ELECTRON_HEADER category=unexpected-argv")
        sys.exit(2)
    print("HUB_ELECTRON_HEADER category=" + observe())
