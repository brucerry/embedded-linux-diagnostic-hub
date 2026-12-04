"""Validate evidence from an inert browser fixture; never accept a release."""
import plistlib
import re
from urllib.parse import urlsplit

NAME = "Diagnostic-Hub-macos-arm64.zip.sha256"
PAGE = "https://github.com/brucerry/embedded-linux-diagnostic-hub/releases/tag/v0.5.2"
ASSETS = "https://github.com/brucerry/embedded-linux-diagnostic-hub/releases/expanded_assets/v0.5.2"
SOURCE = "https://github.com/brucerry/embedded-linux-diagnostic-hub/releases/download/v0.5.2/" + NAME
SHA = "002f4c3d58e7d975b716df6931a66cc3a02bda276d12f10295ef03803039ca52"
SIZE = 97
HOSTED = "release-assets.githubusercontent.com"
BROWSER = "com.google.chrome.for.testing"

def need(check, reason):
    if not check:
        raise ValueError(reason)

def origin(url):
    need(type(url) is str and len(url) <= 4096, "invalid origin")
    p = urlsplit(url)
    need(p.scheme == "https" and p.username is None and p.password is None
         and p.port is None and not p.fragment, "noncanonical origin")
    return p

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
    need(type(quarantine) is bytes and 0 < len(quarantine) <= 256, "missing quarantine")
    parts = quarantine.decode("ascii").strip().split(";")
    need(len(parts) == 4 and re.fullmatch("[0-9a-fA-F]{4}",parts[0]) and int(parts[0],16) != 0
         and re.fullmatch("[0-9a-fA-F]{1,16}",parts[1]) and
         parts[2] in ("Google Chrome for Testing","Chrome for Testing") and
         re.fullmatch(r"[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}",parts[3]),
         "unexpected quarantine metadata")
    need(type(where) is bytes and 0 < len(where) <= 16384, "missing download origins")
    urls = plistlib.loads(where)
    need(type(urls) is list and 1 <= len(urls) <= 5, "invalid origin entries")
    for url in urls:
        p = origin(url)
        need(url in (PAGE,ASSETS,SOURCE) or (p.hostname == HOSTED and p.path.startswith("/github-production-release-asset-")),
             "unexpected download origin")
    need(any(v in urls for v in (PAGE,ASSETS,SOURCE)), "no exact release origin in file metadata")
    return {"kind":"hub_macos_browser_venue_probe","fixture_size":SIZE,"fixture_sha256":SHA,
            "browser_version":cv,"driver_version":dv,"quarantine_observed":True,
            "gatekeeper_assessments_enabled":True,"releaseAcceptance":False,
            "candidate_executed":False,"tested_artifact":"inert_text_only"}
