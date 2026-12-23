"""Read one public GitHub release JSON document. No archive host requests."""
import http.client
import ipaddress
import json
import re
import socket
import ssl
import sys
import time

HOST = "api.github.com"
REPO = "/repos/electron/electron/releases"
TAG = "v44.5.1"
URL_PATH = REPO + "/tags/" + TAG
NAME = "electron-v44.5.1-linux-x64.zip"
PUBLIC_PREFIX = "https://github.com/electron/electron/releases"
ASSET_SHA = "sha256:5bcd217611d6843ececd6c9e9c1fcd1da3ab066c43d8b1a9e4b44689a1fba6f5"
META_CAP = 512 * 1024
ZIP_CAP = 128 * 1024 * 1024


class Refusal(ValueError):
    pass


def need(ok):
    if not ok:
        raise Refusal()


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


class MetadataHTTPS(http.client.HTTPSConnection):
    def connect(self):
        choices = socket.getaddrinfo(HOST, 443, socket.AF_UNSPEC, socket.SOCK_STREAM, socket.IPPROTO_TCP)
        need(bool(choices) and public_tcp443(choices[0]))
        family, socktype, proto, _, addr = choices[0]
        s = socket.socket(family, socktype, proto)
        try:
            s.settimeout(15)
            s.connect(addr)
            self.sock = self._context.wrap_socket(s, server_hostname=HOST)
        except BaseException:
            s.close()
            raise


def one(response, name):
    items = response.headers.get_all(name, [])
    need(len(items) <= 1)
    return items[0] if items else None


def read_metadata(response, deadline):
    need(response.status == 200 and one(response, "Content-Range") is None)
    media = one(response, "Content-Type")
    allowed = ("application/json", "application/vnd.github+json")
    need(media is not None and (
        media.lower() in allowed or any(media.lower() == a + "; charset=utf-8" for a in allowed)))
    need(one(response, "Content-Encoding") in (None, "identity"))
    length = one(response, "Content-Length")
    transfer = one(response, "Transfer-Encoding")
    if transfer is None:
        need(length is not None and bool(re.fullmatch(r"[1-9][0-9]{0,7}", length)))
        total = int(length)
        need(0 < total <= META_CAP and response.length == total and not response.chunked)
        cap = total
    else:
        need(transfer.lower() == "chunked" and length is None and response.chunked)
        # Inspect the framing ourselves. The ordinary response decoder may
        # discard an unbounded trailer count; do not admit extensions/trailers.
        data = bytearray()
        for _ in range(1024):
            need(time.monotonic() < deadline)
            header = response.fp.readline(66)
            need(bool(re.fullmatch(rb"[0-9A-Fa-f]{1,8}\r\n", header)))
            amount = int(header[:-2], 16)
            if amount == 0:
                need(response.fp.read(2) == b"\r\n" and bool(data))
                return bytes(data)
            need(amount <= META_CAP - len(data))
            while amount:
                need(time.monotonic() < deadline)
                part = response.fp.read(min(8192, amount))
                need(bool(part))
                amount -= len(part)
                data.extend(part)
            need(response.fp.read(2) == b"\r\n")
        raise Refusal()
    data = bytearray()
    while len(data) < cap:
        need(time.monotonic() < deadline)
        part = response.read(min(8192, cap - len(data)))
        need(bool(part))
        data.extend(part)
    need(0 < len(data) == total <= META_CAP)
    return bytes(data)


def strict_pairs(items):
    v = dict(items)
    need(len(items) == len(v))
    return v


def reject_constant(_):
    raise Refusal()


def positive(n, cap):
    return type(n) is int and 0 < n <= cap


def select(raw):
    need(type(raw) is bytes and 0 < len(raw) <= META_CAP)
    row = json.loads(raw.decode("utf-8"), object_pairs_hook=strict_pairs, parse_constant=reject_constant)
    need(type(row) is dict and row.get("tag_name") == TAG and row.get("draft") is False and
         row.get("prerelease") is False and row.get("html_url") == PUBLIC_PREFIX + "/tag/" + TAG and
         positive(row.get("id"), 2**63 - 1))
    release_url = "https://" + HOST + REPO + "/" + str(row["id"])
    need(row.get("url") == release_url and row.get("assets_url") == release_url + "/assets")
    assets = row.get("assets")
    need(type(assets) is list and 0 < len(assets) <= 100 and all(
        type(a) is dict and positive(a.get("id"), 2**63 - 1) for a in assets))
    matches = [a for a in assets if a.get("name") == NAME]
    need(len(matches) == 1)
    asset = matches[0]
    aid, size = asset.get("id"), asset.get("size")
    need(sum(a["id"] == aid for a in assets) == 1)
    need(positive(aid, 2**63 - 1) and positive(size, ZIP_CAP) and
         asset.get("state") == "uploaded" and asset.get("digest") == ASSET_SHA and
         asset.get("url") == "https://" + HOST + REPO + "/assets/" + str(aid) and
         asset.get("browser_download_url") == PUBLIC_PREFIX + "/download/" + TAG + "/" + NAME)
    return aid, size


def main():
    phase = "invocation"
    try:
        need(sys.argv[1:] == [])
        phase = "request"
        deadline = time.monotonic() + 45
        conn = MetadataHTTPS(HOST, port=443, timeout=15, context=ssl.create_default_context())
        try:
            conn.request("GET", URL_PATH, headers={"Accept": "application/vnd.github+json",
                "Accept-Encoding": "identity", "X-GitHub-Api-Version": "2026-03-10",
                "Connection": "close", "User-Agent": "hub-release-metadata-only/1"})
            response = conn.getresponse()
            try:
                phase = "response"
                raw = read_metadata(response, deadline)
            finally:
                response.close()
        finally:
            conn.close()
        phase = "asset-selection"
        aid, size = select(raw)
        print(f"HUB_ELECTRON_RELEASE_METADATA_OK asset_id={aid} size={size} digest={ASSET_SHA}")
        return 0
    except Exception:
        print("HUB_ELECTRON_RELEASE_METADATA_REFUSED phase=" + phase)
        return 2


if __name__ == "__main__":
    sys.exit(main())
