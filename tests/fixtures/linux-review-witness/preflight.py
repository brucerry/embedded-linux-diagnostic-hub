"""Check all pinned fixture inputs before any Docker or artifact work."""
import hashlib
from pathlib import Path
root=Path(__file__).resolve().parent
pins={
 'provenance.json':'795ecea81550a839a8947aaf6ef73f2c2f78f77e2e7c9f932343c82df3a91480',
 'expected.json':'f148e9a21126e72d31b877571b5b559a84c0e28d91b9d701463fa4099c0d4abb',
 'metadata.json':'07b340bb55bd317ed55788844b5664ed666b647a7e0f39d3696dcf512b6043b9',
 'installed-projection.json':'729937999be7d32fb60f8b30ffdde9e8bc63461101f2ce08d272cacca8c23462',
}
for name,sha in pins.items():
 p=root/name
 if p.is_symlink() or not p.is_file() or hashlib.sha256(p.read_bytes()).hexdigest()!=sha:
    raise SystemExit('fixture pin refused: '+name)
for name in ('replay.sh','accept_archive.py','check-toolchain.py','normalize.py','preflight.py','instrument.py','receipt.py','review.py','build-observer.sh','review-reason.ts'):
 p=root/name
 if p.is_symlink() or not p.is_file(): raise SystemExit('fixture missing: '+name)
print('DIAGNOSTIC_FIXTURE_CLOSURE_VERIFIED')
