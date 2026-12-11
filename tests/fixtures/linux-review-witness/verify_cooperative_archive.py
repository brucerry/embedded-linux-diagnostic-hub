"""Read back diagnostic guest cpio metadata and bytes without extracting or booting."""
import gzip
import hashlib
import os
import re
import stat
from pathlib import Path, PurePosixPath
from cooperative_guest_files import FILES
import admission
import bridge
from cooperative_install_state import JOURNAL_DIR, JOURNAL_PATH, unpack_sidecar
import publish

CAP=1200*1024*1024
LIMIT=65536
def verify_image(path, expected, handoff, *, boot_route=None):
    if set(expected)!=set(FILES):raise ValueError('wrong fixture scope')
    remaining=CAP
    names=set()
    projected=set()
    routed=set()
    with gzip.open(path,'rb') as source:
        def take(n):
            nonlocal remaining
            if n>remaining:raise ValueError('archive bound')
            data=source.read(n)
            if len(data)!=n:raise ValueError('truncated archive')
            remaining-=n
            return data
        for _ in range(4096):
            header=take(110)
            if not re.fullmatch(rb'070701[0-9a-fA-F]{104}',header):raise ValueError('invalid newc record')
            fields=[int(header[i:i+8],16) for i in range(6,110,8)]
            _,mode,uid,gid,links,_,size,_,_,_,_,n,_=fields
            if not 1<=n<=321 or size>CAP:raise ValueError('invalid archive member bounds')
            text=take(n)
            if text[-1]!=0 or b'\0' in text[:-1]:raise ValueError('invalid member name')
            name=text[:-1].decode('ascii')
            if any(take((-(110+n))%4)):raise ValueError('invalid name padding')
            if name=='TRAILER!!!':
                if size!=0 or mode!=0:raise ValueError('invalid archive trailer')
                break
            if boot_route is not None:
                if name != '.' and any(part in ('', '.', '..') for part in name.split('/')):
                    raise ValueError('invalid first archive path')
                if name == bridge.ROOT or name.startswith(bridge.ROOT + '/'):
                    raise ValueError('first archive overlaps installed handoff')
            if name in names:raise ValueError('duplicate archive member')
            names.add(name)
            fixture=name.removeprefix('fixture/')
            if boot_route is not None and name in boot_route:
                exact_mode, exact_uid, exact_gid, exact_bytes=boot_route[name]
                if (mode,uid,gid,links,size)!=(exact_mode,exact_uid,exact_gid,1,len(exact_bytes)) or take(size)!=exact_bytes:
                    raise ValueError('wrong guest boot route')
                routed.add(name)
            elif name.startswith('fixture/') and fixture in expected:
                if (mode,uid,gid,links)!=(stat.S_IFREG|0o644,0,0,1) or not 0<size<=4*1024*1024:
                    raise ValueError('unsafe guest fixture metadata')
                if hashlib.sha256(take(size)).hexdigest()!=expected[fixture]:
                    raise ValueError('guest fixture bytes changed')
                projected.add(fixture)
            else:
                pending=size
                while pending:
                    count=min(pending,LIMIT);take(count);pending-=count
            if any(take((-size)%4)):raise ValueError('invalid data padding')
        else:
            raise ValueError('archive member count exceeded')
        if projected!=set(expected):raise ValueError('guest fixture projection incomplete')
        if boot_route is not None and routed!=set(boot_route):raise ValueError('guest boot route incomplete')
        with Path(handoff).open('rb') as original:
            for block in iter(lambda:original.read(LIMIT),b''):
                if not take(len(block))==block:raise ValueError('installer handoff differs')
        if source.read(1):raise ValueError('unexpected trailing archive record')
    return len(projected)

def exact_cooperative_route(fixture, descriptor, handoff):
    directory=handoff.parent
    trusted=admission.admit(handoff,directory/'install-handoff.json',descriptor)
    journal=unpack_sidecar(publish.read_owned(directory/'cooperative-journal.json',16384),trusted)
    raw=publish.read_owned(descriptor,4*1024*1024)
    if hashlib.sha256(raw).hexdigest()!=bridge.PIN or os.getuid()<=0 or os.getgid()<=0:
        raise ValueError('untrusted guest descriptor or identity')
    # Compare the actual final command with the reviewed checkout, not just the selector.
    stock=(fixture/'guest-verify.sh').read_bytes()
    final=b'/fixture/launch.py\n'
    if stock.count(final)!=1 or not stock.endswith(final):
        raise ValueError('stock verifier command changed')
    verify=stock[:-len(final)]+b'/fixture/boot_profile.py\n'
    route={'home/tester':(stat.S_IFDIR|0o700,os.getuid(),os.getgid(),b''),
            'home/tester/'+JOURNAL_DIR:(stat.S_IFDIR|0o700,os.getuid(),os.getgid(),b''),
            JOURNAL_PATH:(stat.S_IFREG|0o600,os.getuid(),os.getgid(),journal),
            'fixture/boot-profile':(stat.S_IFREG|0o444,0,0,b'cooperative-quit-v1\n'),
            'fixture/boot_profile.py':(stat.S_IFREG|0o644,0,0,(fixture/'boot_profile.py').read_bytes()),
            'verify':(stat.S_IFREG|0o755,0,0,verify),
            'fixture/diagnostic-hub-witness-payload.json':(stat.S_IFREG|0o444,0,0,raw),
            'home/tester/envelope':(stat.S_IFDIR|0o700,os.getuid(),os.getgid(),b''),
            'home/tester/envelope/diagnostic-hub-setup-payload.json':(stat.S_IFREG|0o600,os.getuid(),os.getgid(),raw)}
    for entry in bridge.document(raw)['files']:
        name=PurePosixPath('home/tester/envelope') / entry['path']
        for parent in name.parents:
            logical=parent.as_posix()
            if logical.startswith('home/tester/envelope/'):
                route[logical]=(stat.S_IFDIR|0o700,os.getuid(),os.getgid(),b'')
    return route

if __name__=='__main__':
    import argparse
    cli=argparse.ArgumentParser()
    for name in ('image','manifest','handoff'):
        cli.add_argument(name,type=Path)
    cli.add_argument('--boot-route',type=Path,metavar='PINNED_DESCRIPTOR')
    args=cli.parse_args()
    raw=args.manifest.read_bytes()
    if hashlib.sha256(raw).hexdigest()!='bb9c458d09a09f98e6c1f08feb4c2bee1cbf64e8ac81b20a44e3ed458aaad541':
        raise ValueError('wrong archive fixture manifest')
    expected={n:h for h,n in map(str.split,raw.decode('ascii').splitlines())}
    print('COOPERATIVE_PROFILE_FILES_VERIFIED',verify_image(args.image,expected,args.handoff,boot_route=exact_cooperative_route(args.manifest.parent,args.boot_route,args.handoff) if args.boot_route is not None else None))
