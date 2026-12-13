"""Bounded scratch-only timing. No Hub launch, soak, or durability qualification."""
import hashlib
import json
import os
from pathlib import Path
import statistics
import sys
import tempfile
import time

frames = b'k' * 66560
count = 529 if sys.argv[1:] == [] else 8
assert sys.argv[1:] in ([], ['--fixture'])
root = Path(os.environ['RUNNER_TEMP']).resolve(strict=True)
with tempfile.TemporaryDirectory(prefix='hub-durable-timing.', dir=root) as d:
    scratch = Path(d)
    timings = []
    with (scratch / 'journal').open('xb', buffering=0) as journal:
        for n in range(count):
            begin = time.monotonic_ns()
            assert journal.write(frames) == len(frames)
            os.fsync(journal.fileno())
            with (scratch / 'metadata.next').open('xb', buffering=0) as metadata:
                data = f'pair:{n}\n'.encode()
                assert metadata.write(data) == len(data)
                os.fsync(metadata.fileno())
            os.replace(scratch / 'metadata.next', scratch / 'metadata')
            timings.append(time.monotonic_ns() - begin)
    expected = hashlib.sha256()
    for _ in range(count):
        expected.update(frames)
    observed = hashlib.sha256()
    with (scratch / 'journal').open('rb') as journal:
        for chunk in iter(lambda: journal.read(1024 * 1024), b''):
            observed.update(chunk)
    assert expected.digest() == observed.digest()
    assert (scratch / 'journal').stat().st_size == len(frames) * count
    assert (scratch / 'metadata').read_bytes() == data
    print(json.dumps({'kind': 'synthetic-durable-file-timing', 'pairs': count,
                      'bytes_per_pair': len(frames), 'sum_s': sum(timings)/1e9,
                      'p50_ms': statistics.median(timings)/1e6,
                      'p95_ms': sorted(timings)[((count*95+99)//100)-1]/1e6,
                      'readback_sha256': observed.hexdigest(), 'product_launched': False,
                      'release_qualification': False}, sort_keys=True))
