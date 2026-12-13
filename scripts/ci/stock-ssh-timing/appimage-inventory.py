import argparse, hashlib, json, os, pathlib, re, stat, struct, subprocess, tempfile
ASAR='cd959117eccac2a5a792f78d971c7b34a9a6622c950a2728e1c431a0ad1a178b'
def digest_file(p):
    h=hashlib.sha256()
    with p.open('rb') as f:
        for chunk in iter(lambda:f.read(1024**2),b''):h.update(chunk)
    return h.hexdigest()
def digest_object(x):
    return hashlib.sha256(json.dumps(x,sort_keys=True,separators=(',',':')).encode()).hexdigest()
def inspect(a,scratch):
    n=a.stat().st_size
    assert a.is_file() and not a.is_symlink() and 10**7<n<260*10**6
    with a.open('rb') as f: prefix=f.read(4*1024**2)
    assert prefix[:4]==b'\x7fELF' and prefix[8:11]==b'AI\x02'
    hits=[]
    cursor=-1
    while (cursor:=prefix.find(b'hsqs',cursor+1))>=0:
        if cursor<65536 or cursor+96>len(prefix):continue
        m,block=struct.unpack_from('<II',prefix,cursor+8)
        maj,min=struct.unpack_from('<HH',prefix,cursor+28)
        used,=struct.unpack_from('<Q',prefix,cursor+40)
        if (maj,min)==(4,0) and block in (65536,131072,262144,1048576) and 96<used<=n-cursor:
            hits.append((cursor,m,block,used))
    assert len(hits)==1,hits
    off,m,block,used=hits[0]
    common=['unsquashfs','-o',str(off)]
    inner=subprocess.check_output(common+['-cat',a,'resources/app.asar'],timeout=20)
    assert hashlib.sha256(inner).hexdigest()==ASAR
    with tempfile.TemporaryDirectory(dir=scratch,prefix='static-squashfs.') as d:
        root=pathlib.Path(d,'tree')
        subprocess.run(common+['-processors','2','-no-progress','-no-xattrs','-d',root,a],check=True,timeout=40,stdout=subprocess.DEVNULL,umask=0)
        rows=[];times=[]
        for p in sorted(root.rglob('*')):
            rel=p.relative_to(root).as_posix()
            s=p.lstat(); row={'path':rel,'mode':stat.S_IMODE(s.st_mode)}
            if stat.S_ISLNK(s.st_mode):
                target=os.readlink(p); assert not os.path.isabs(target)
                assert (p.parent/target).resolve().is_relative_to(root)
                row.update(kind='link',target=target)
            elif stat.S_ISDIR(s.st_mode):row.update(kind='dir')
            elif stat.S_ISREG(s.st_mode):row.update(kind='file',size=s.st_size,sha=digest_file(p))
            else:raise ValueError('unexpected entry type')
            rows.append(row);times.append([rel,int(s.st_mtime)])
        native=root/'resources/diagnostic_hub_rename_noreplace.node'
        comment=subprocess.check_output(['readelf','-p','.comment',native],timeout=10,text=True)
        matches=sorted(set(re.findall(r'GCC: \([^\n()]{1,140}\) [0-9.]{1,20}',comment)))
        assert 0<len(matches)<=4
        assert 90<=len(rows)<=250
        return {'imageSha':digest_file(a),'bytes':n,'runtimeSha':hashlib.sha256(prefix[:off]).hexdigest(),
                'offset':off,'filesystemCreated':m,'blockBytes':block,'filesystemBytes':used,
                'entries':len(rows),'contentMapSha':digest_object(rows),'timestampsSha':digest_object(times),
                'appAsarSha':ASAR,'nativeCompiler':matches,'inventory':rows,'timestamps':times}
if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('image',type=pathlib.Path)
    parser.add_argument('scratch',type=pathlib.Path)
    parser.add_argument('--record',type=pathlib.Path)
    parser.add_argument('--baseline',type=pathlib.Path)
    q=parser.parse_args();r=inspect(q.image,q.scratch)
    if q.record:q.record.write_text(json.dumps(r,sort_keys=True,indent=2)+'\n')
    print('appimage-layers '+json.dumps({k:v for k,v in r.items() if k not in ('timestamps','inventory')},sort_keys=True))
    if q.baseline:
        old=json.loads(q.baseline.read_text())
        one={x['path']:x for x in old['inventory']};two={x['path']:x for x in r['inventory']}
        diff=[k for k in sorted(one.keys()|two.keys()) if one.get(k)!=two.get(k)]
        assert len(diff)<251
        print('appimage-content-differences '+json.dumps({'count':len(diff),'first12':diff[:12],
          'timestampChanged':old['timestampsSha']!=r['timestampsSha'],
          'runtimeChanged':old['runtimeSha']!=r['runtimeSha']}))

        selected=['resources/app-update.yml','resources/diagnostic_hub_rename_noreplace.node','usr/share/icons/hicolor/256x256/apps/diagnostic-hub.png']
        print('appimage-selected-entries '+json.dumps({k:{'local':one.get(k),'hosted':two.get(k)} for k in selected},sort_keys=True))
