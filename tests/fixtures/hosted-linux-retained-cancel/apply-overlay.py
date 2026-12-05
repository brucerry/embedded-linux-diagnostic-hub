"""Instruments one disposable diagnostic build, never the frozen source or publication."""
import hashlib
import pathlib
import shutil
import sys

src, harness = map(pathlib.Path, sys.argv[1:])
f = src / 'electron/capture-store.ts'
assert hashlib.sha256(f.read_bytes()).hexdigest() == '73c7b5b02f36ed8c13af023d1de6b901e3d70ae785fed9641bf2204d81dd1419'
s = f.read_text()
head, tail = s.split('export async function saveCaptureExport(', 1)
edits = [
    ('            await fs.link(temporary, destination);',
     "            await pauseDiagnosticExport(destination, 'commit-admitted');\n            await fs.link(temporary, destination);"),
    ('            await writeAll(handle, bytes, position);',
     "            await writeAll(handle, bytes, position);\n            if (position === 0) await pauseDiagnosticExport(destination, 'mid-write');"),
    ('            await fs.rename(temporary, destination);',
     "            await pauseDiagnosticExport(destination, 'commit-admitted');\n            await fs.rename(temporary, destination);"),
]
for before, after in edits:
    assert tail.count(before) == 1
    tail = tail.replace(before, after)
prefix = "import { pauseDiagnosticExport } from './export-barrier';\n"
target = src / 'electron/export-barrier.ts'
assert not target.exists()
shutil.copyfile(harness / 'export-barrier.ts', target)
f.write_text(prefix + head + 'export async function saveCaptureExport(' + tail)
