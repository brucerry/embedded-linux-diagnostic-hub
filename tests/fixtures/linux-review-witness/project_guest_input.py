"""Derive test guest input only from the prior approved, hash-bound file projection."""
import hashlib,json
from guest_source_modes import bind_members

def sha(raw):return hashlib.sha256(raw).hexdigest()
def rows_from_project(projection_raw, descriptor_raw):
    if (len(projection_raw)>1048576 or sha(projection_raw)!='729937999be7d32fb60f8b30ffdde9e8bc63461101f2ce08d272cacca8c23462' or
        len(descriptor_raw)>4194304 or sha(descriptor_raw)!='989e2cc869865910f5c6a2afa9193cebb5ef6e8c20492b6bf8189bb14d29c54e'):
        raise ValueError("frozen projection or descriptor hash mismatch")
    p=json.loads(projection_raw); d=json.loads(descriptor_raw)
    if (p['source']!=d['sourceCommit'] or d['sourceCommit']!='84eaa2f27949c3964950bea0f371b512aab75d91' or
        p['archiveSha256']!='cc77f61dccf5c035d48d8e22ea2a07dfede8a02943db480ba5bc5019897517dd' or
        d['layout']!='linux-folder' or d['arch']!='x64' or d['platform']!='linux' or d['version']!='0.6.0'):
        raise ValueError("wrong frozen source package")
    files=p['files']
    if (len(files)!=81 or len(d['files'])!=81 or any(f['type']!='file' for f in files.values())):
        raise ValueError("unexpected frozen file cohort")
    plan=[]
    for row in d['files']:
        if row['kind']!='file' or not row['path'].startswith('app/'):raise ValueError("unscoped source file")
        plan.append(dict(source=row['path'],guest='sealed-source/'+row['path'],bytes=row['bytes'],sha256=row['sha256']))
    modes=[dict(path=path,mode=row['mode'],bytes=row['bytes'],sha256=row['sha256']) for path,row in files.items()]
    bind_members(plan,modes,1000,1000)
    return plan,modes
