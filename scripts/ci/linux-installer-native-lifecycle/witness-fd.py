"""Bounded read-only status classification. This does not prove installation success."""
import hashlib
import json
import os
import re
import stat
import sys
from contextlib import ExitStack

MANIFEST = '80e23624ca75016e66681cd470fcd088dcadc2cde027122c5ef1470c7e1cbc8b'
DIRECTORY = os.O_RDONLY | os.O_NOFOLLOW | os.O_DIRECTORY | os.O_NONBLOCK
REGULAR = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK
TOKEN = re.compile(r'[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}')

def stamps(s):
    return s.st_dev,s.st_ino,s.st_uid,s.st_mode,s.st_nlink,s.st_size,s.st_ctime_ns,s.st_mtime_ns

def classify(root, target, uid, manifest):
    components = root.split('/')[1:]
    if not root.startswith('/') or any(x in ('', '.', '..') for x in components):
        raise ValueError('invalid fixture root')
    with ExitStack() as close:
        def fd(name, flag, parent=None):
            n=os.open(name,flag,dir_fd=parent)
            close.callback(os.close,n)
            return n
        def read(parent, name, cap, owner):
            n=fd(name,REGULAR,parent)
            before=os.fstat(n)
            if not stat.S_ISREG(before.st_mode) or before.st_uid!=owner or before.st_nlink!=1 or not 0<before.st_size<=cap:
                raise ValueError('invalid record')
            b=os.pread(n,cap+1,0)
            if len(b)!=before.st_size or stamps(before)!=stamps(os.fstat(n)):
                raise ValueError('record changed')
            return b
        home=fd('/',DIRECTORY)
        for x in components:
            home=fd(x,DIRECTORY,home)
        if os.fstat(home).st_uid!=uid:
            raise ValueError('fixture owner')
        envelope=fd('envelope',DIRECTORY,home)
        raw=read(envelope,manifest,65536,uid)
        if hashlib.sha256(raw).hexdigest()!=MANIFEST:
            raise ValueError('manifest identity')
        expected=next(x['bytes'] for x in json.loads(raw)['files'] if x['path']=='app/diagnostic-hub')
        apps=fd('apps',DIRECTORY,home)
        if os.fstat(apps).st_uid!=uid:
            raise ValueError('apps owner')
        if target!=root+'/apps/Diagnostic-Hub':
            raise ValueError('target binding')
        key=hashlib.sha256(target.encode()).hexdigest()[:20]
        try:
            work=fd('.DiagnosticHub-maintenance-'+key,DIRECTORY,apps)
        except FileNotFoundError:
            return 'no-transaction'
        if os.fstat(work).st_uid!=uid:
            raise ValueError('work owner')
        raw_journal=read(work,'journal.json',8192,uid)
        j=json.loads(raw_journal)
        if j['uid']!=uid or j['root']!=target or not TOKEN.fullmatch(j['transactionId']):
            raise ValueError('journal mismatch')
        state=j['phase']
        if state not in ('copying','prepared','old-retained','candidate-active'):
            return 'other-phase'
        if state!='copying':
            result='journal-'+state
        else:
            try:
                stage=fd('stage-'+j['transactionId'],DIRECTORY,work)
                app=fd('app',DIRECTORY,stage)
                if any(os.fstat(x).st_uid!=uid for x in (stage,app)):
                    raise ValueError('stage owner')
                a=os.stat('diagnostic-hub',dir_fd=app,follow_symlinks=False)
                b=os.stat('diagnostic-hub',dir_fd=app,follow_symlinks=False)
                if not stat.S_ISREG(a.st_mode) or a.st_uid!=uid or a.st_nlink!=1:
                    raise ValueError('member identity')
                if stamps(a)!=stamps(b):
                    return 'unstable'
                result='partial-executable' if a.st_size<expected else 'full-size-unverified' if a.st_size==expected else 'oversize-member'
            except FileNotFoundError:
                result='copying-before-executable'
        return result if read(work,'journal.json',8192,uid)==raw_journal else 'unstable'

if __name__=='__main__':
    try:
        root=sys.argv[1]
        print(classify(root,root+'/apps/Diagnostic-Hub',os.geteuid(),'diagnostic-hub-setup-payload.json'))
    except (OSError,ValueError,KeyError,TypeError,StopIteration):
        print('unavailable')
        raise SystemExit(2)
