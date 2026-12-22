"""Replay only the selective stock AppImage diagnostic journal, not release evidence.

The digest must be bound independently to an observed run and executable.
Only main and the exact BrowserWindow renderer acknowledge GC.
"""

from __future__ import annotations

import hashlib
import json
import os
import stat
from pathlib import Path

CYCLE = ("ready", "capture-joined", "cancel-joined", "save-joined", "retired")
REQUESTS = ("startup",) + CYCLE * 101
MAX_RAW = 32 * 1024 ** 2


def read_forced_stock_appimage_journal(path: Path) -> tuple[int, int, str]:
    if not __debug__:
        raise RuntimeError('diagnostic journal validation requires assertions')
    h = hashlib.sha256()
    total = 0
    count = 0
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as handle:
        info = os.fstat(handle.fileno())
        assert stat.S_ISREG(info.st_mode) and 0 < info.st_size <= MAX_RAW
        while line := handle.readline(64 * 1024+1):
            assert 0 < len(line) <= 64 * 1024 and line.endswith(b"\n")
            row = json.loads(line)
            assert count < len(REQUESTS) and row["stage"] == REQUESTS[count]
            assert type(row["ordinal"]) is int and row["ordinal"] == count
            if row["stage"] in ("startup","retired"):
                gc = row["gc"]
                assert gc["mode"] == "forced-observed-main-and-window-renderer"
                main, renderer = gc["main"], gc["renderer"]
                assert main["acknowledged"] is True and renderer["acknowledged"] is True
                assert main["noListenerAdded"] is True and main["noExposeGc"] is True
                assert all(type(target["pid"]) is int and target["pid"] > 1 for target in (main, renderer))
                assert main["pid"] != renderer["pid"]
                # Compare acknowledgments to the exact product rows, not the namespace custodian.
                assert [m["pid"] for m in row["rows"] if m["role"]=="main"] == [main["pid"]]
                assert [m["pid"] for m in row["rows"] if m["role"]=="window-renderer"] == [renderer["pid"]]
                for label in ("before","after"):
                    assert all(
                        type(main[label][metric]) is int and main[label][metric] >= 0
                        for metric in ("rss", "heapUsed", "heapTotal", "external", "arrayBuffers")
                    )
                    used, total_size = renderer[label]["usedSize"], renderer[label]["totalSize"]
                    assert type(used) is int and type(total_size) is int and 0 < used <= total_size
            else:
                assert row["gc"] is None
            total += len(line)
            count += 1
            assert total <= MAX_RAW
            h.update(line)
    assert total == info.st_size and count == len(REQUESTS)
    return count, total, h.hexdigest()
