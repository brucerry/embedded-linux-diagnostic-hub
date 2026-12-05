"""Validate evidence from the previously public macOS archive; never accept a release."""
import hashlib
import plistlib
import re
from urllib.parse import urlsplit

NAME = "Diagnostic-Hub-macos-arm64.zip"
PAGE = "https://github.com/brucerry/embedded-linux-diagnostic-hub/releases/tag/v0.5.2"
ASSETS = "https://github.com/brucerry/embedded-linux-diagnostic-hub/releases/expanded_assets/v0.5.2"
SOURCE = "https://github.com/brucerry/embedded-linux-diagnostic-hub/releases/download/v0.5.2/" + NAME
SHA = "4de352d3b2fbef11ccb1a347dbc40478ea6b5ca9dfde02626e8f3b8139d3bef3"
SIZE = 134454712
HOSTED = "release-assets.githubusercontent.com"
# Exact public fixture redirect path, measured via a public HEAD request. Archive bytes are
# independently checked against the GitHub asset digest. Signed query strings intentionally are not used or retained.
CDN_PATH_SHA256 = "2d2bb1f0b433eb864219779f9157cc7f18fa1d42bf588f6e815c993088b542a2"
ORIGIN_ONLY_REFERRER = "https://github.com/"
BROWSER = "com.google.chrome.for.testing"

def need(check, reason):
    if not check:
        raise ValueError(reason)

class MetadataRefused(ValueError):
    def __init__(self, quarantine, origins):
        super().__init__("metadata-refused")
        self.quarantine = quarantine
        self.origins = origins

def check_quarantine(quarantine):
    if type(quarantine) is not bytes or not 0 < len(quarantine) <= 256:
        return "missing"
    try:
        parts=quarantine.decode("ascii").strip().split(";")
    except UnicodeDecodeError:
        return "encoding"
    if len(parts)!=4:
        return "field-count"
    if not re.fullmatch("[0-9a-fA-F]{4}",parts[0]) or int(parts[0],16)==0:
        return "flags"
    if not re.fullmatch("[0-9a-fA-F]{1,16}",parts[1]):
        return "timestamp"
    if parts[2] not in ("Google Chrome for Testing","Chrome for Testing"):
        return "agent"
    if not re.fullmatch(r"[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}",parts[3]):
        return "event-id"
    return "accepted"

def check_origins(where):
    if type(where) is not bytes or not 0 < len(where) <= 16384:
        return "missing"
    try:
        urls=plistlib.loads(where)
    except (ValueError,TypeError,OverflowError,RecursionError):
        return "plist"
    if type(urls) is not list or not 1 <= len(urls) <= 5:
        return "list-shape"
    reviewed=(PAGE,ASSETS,SOURCE)
    anchored=False
    pinned_cdn=False
    origin_only=False
    for url in urls:
        if type(url) is not str or len(url)>4096:
            return "url-shape"
        try:
            p=urlsplit(url)
            if p.scheme!="https" or p.username is not None or p.password is not None or p.port is not None or p.fragment:
                return "url-shape"
        except ValueError:
            return "url-shape"
        if url in reviewed:
            anchored=True
        elif p.netloc==HOSTED and hashlib.sha256(p.path.encode("utf-8")).hexdigest()==CDN_PATH_SHA256:
            pinned_cdn=True
        elif url==ORIGIN_ONLY_REFERRER:
            origin_only=True
        else:
            return "unexpected-origin"
    if origin_only and not pinned_cdn:
        return "unexpected-origin"
    if not anchored and not pinned_cdn:
        return "no-release-origin"
    return "accepted"

def verify(meta, quarantine, where, *, measured_sha, measured_size):
    need(type(meta) is dict and meta.keys() == {
        "venue", "os", "architecture", "gatekeeper", "headed",
        "disposable_profile", "unexpected_overrides", "browser_id", "driver_version",
        "browser_version", "requested_url", "download_name", "file_count", "saw_incomplete",
    }, "unexpected metadata")
    need((meta["venue"],meta["os"],meta["architecture"],meta["gatekeeper"]) ==
         ("github-hosted","macOS","arm64","assessments enabled"), "venue not confirmed")
    need(meta["headed"] is True and meta["disposable_profile"] is True and
         type(meta["unexpected_overrides"]) is int and meta["unexpected_overrides"] == 0,
         "not a normal isolated headed session")
    cv,dv = (meta[k] for k in ("browser_version","driver_version"))
    need(all(type(v) is str and re.fullmatch(r"[0-9]{1,4}(?:\.[0-9]{1,5}){3}",v)
             for v in (cv,dv)) and cv.split(".")[:3] == dv.split(".")[:3] and
         meta["browser_id"] == BROWSER, "unexpected browser/driver pair")
    need(meta["requested_url"] == SOURCE and meta["download_name"] == NAME and
         type(meta["file_count"]) is int and meta["file_count"] == 1 and
         type(meta["saw_incomplete"]) is bool, "wrong fixture or download directory")
    need(type(measured_size) is int and measured_size == SIZE and measured_sha == SHA,
         "wrong fixture bytes")
    q,o=check_quarantine(quarantine),check_origins(where)
    if (q,o)!=("accepted","accepted"):
        raise MetadataRefused(q,o)
    return {"kind":"hub_macos_browser_venue_probe","archive_size":SIZE,"archive_sha256":SHA,
            "browser_version":cv,"driver_version":dv,"quarantine_observed":True,
            "gatekeeper_assessments_enabled":True,"releaseAcceptance":False,
            "candidate_executed":False,"tested_artifact":"public_v0.5.2_arm64_zip",
            "archive_expanded":False,"first_open_qualified":False}
