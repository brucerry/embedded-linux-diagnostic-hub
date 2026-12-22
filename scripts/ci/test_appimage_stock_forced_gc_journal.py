"""Synthetic schema checks only; never a hosted or release receipt."""

import copy
import hashlib
import json
import os
from pathlib import Path
import unittest
from unittest.mock import patch

from appimage_stock_forced_gc_journal import read_forced_stock_appimage_journal


def synthetic_rows():
    memory = {key: 1 for key in ("rss", "heapUsed", "heapTotal", "external", "arrayBuffers")}
    heap = {"usedSize": 1, "totalSize": 2}
    ack = {
        "mode": "forced-observed-main-and-window-renderer",
        "main": {
            "pid": 20, "acknowledged": True, "noListenerAdded": True, "noExposeGc": True,
            "before": memory, "after": memory,
        },
        "renderer": {"pid": 21, "acknowledged": True, "before": heap, "after": heap},
    }
    phases = ("startup",) + ("ready", "capture-joined", "cancel-joined", "save-joined", "retired") * 101
    return [
        {
            "stage": stage,
            "ordinal": index,
            "gc": copy.deepcopy(ack) if stage in ("startup", "retired") else None,
            "rows": [{"pid": 20, "role": "main"}, {"pid": 21, "role": "window-renderer"}],
        }
        for index, stage in enumerate(phases)
    ]


def encode(rows):
    return b"".join(json.dumps(row).encode("ascii") + b"\n" for row in rows)


class ForcedJournalTests(unittest.TestCase):
    def replay(self, data):
        # Real bounded fd reads; use an anonymous Linux file to keep tests diskless.
        with os.fdopen(os.memfd_create("synthetic-forced-journal"), "wb") as backing:
            backing.write(data)
            backing.flush()
            os.lseek(backing.fileno(), 0, os.SEEK_SET)
            with patch("appimage_stock_forced_gc_journal.os.open", return_value=os.dup(backing.fileno())) as opened:
                result = read_forced_stock_appimage_journal(Path("synthetic"))
                opened.assert_called_once_with(Path("synthetic"), os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
                return result

    def test_exact_selective_timeline_and_byte_digest(self):
        rows = synthetic_rows()
        self.assertEqual(sum(row["gc"] is not None for row in rows), 102)
        data = encode(rows)
        self.assertEqual(self.replay(data), (506, len(data), hashlib.sha256(data).hexdigest()))

    def test_wrong_scope_or_incomplete_journal_fails(self):
        def alter(index, edit):
            rows = synthetic_rows()
            edit(rows[index])
            return encode(rows)

        cases = {
            "empty": b"",
            "truncated": encode(synthetic_rows()[:-1]),
            "unterminated": encode(synthetic_rows())[:-1],
            "oversize line": b"x" * 65536 + b"\n",
            "extra stage": encode(synthetic_rows() + [synthetic_rows()[0]]),
            "wrong ordinal": alter(3, lambda row: row.update(ordinal=4)),
            "boolean ordinal": alter(1, lambda row: row.update(ordinal=True)),
            "wrong stage": alter(2, lambda row: row.update(stage="save-joined")),
            "synthetic success string": alter(0, lambda row: row["gc"]["main"].update(acknowledged="true")),
            "unforced receipt": alter(0, lambda row: row.update(gc=None)),
            "premature GC": alter(2, lambda row: row.update(gc=synthetic_rows()[0]["gc"])),
            "new listener": alter(0, lambda row: row["gc"]["main"].update(noListenerAdded=False)),
            "exposed GC": alter(0, lambda row: row["gc"]["main"].update(noExposeGc=False)),
            "wrong renderer": alter(0, lambda row: row["gc"]["renderer"].update(pid=22)),
            "boolean heap": alter(0, lambda row: row["gc"]["renderer"]["after"].update(totalSize=True)),
        }
        for name, data in cases.items():
            with self.subTest(name=name):
                with self.assertRaises((AssertionError, KeyError, TypeError, ValueError)):
                    self.replay(data)


if __name__ == "__main__":
    unittest.main()
