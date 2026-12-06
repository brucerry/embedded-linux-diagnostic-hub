"""Verify a known synthetic retained-capture export independently of the product writer."""
import base64, csv, hashlib, io, json, os, pathlib, re, stat, sys
LIMIT=4*1024*1024
N=1024*1024
FRAME=16128
FORMATS={'json':'json','csv':'csv','markdown':'md','text':'txt'}
def read(p):
    fd=os.open(p,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
    with os.fdopen(fd,'rb') as f:
        st=os.fstat(f.fileno())
        assert stat.S_ISREG(st.st_mode) and st.st_uid==os.getuid() and st.st_nlink==1 and 0<st.st_size<=LIMIT
        b=f.read(LIMIT+1)
        end=os.fstat(f.fileno())
        assert len(b)==st.st_size and (st.st_mtime_ns,st.st_ctime_ns)==(end.st_mtime_ns,end.st_ctime_ns)
        return b
def raw_frame(body,index):
    assert len(body)==min(FRAME,N-index*FRAME)
    assert body==b'A'*len(body)
def verify(file,kind,capture_id):
    assert kind in FORMATS and file.name=='capture-family.'+FORMATS[kind] and re.fullmatch(r'[a-zA-Z0-9_-]{1,128}',capture_id)
    b=read(file)
    text=b.decode('utf-8','strict')
    count=(N+FRAME-1)//FRAME
    if kind=='json':
        v=json.loads(text)
        assert len(v['captures'])==1 and v['captures'][0]['capture']['id']==capture_id
        assert v['summary']['verifiedCommittedBytes']==N
        stream=v['captures'][0]['rawObservations']
        assert len(stream)==count
        for i,row in enumerate(stream):raw_frame(base64.b64decode(row['base64'],validate=True),i)
    elif kind=='csv':
        rows=list(csv.DictReader(io.StringIO(text,newline=''),strict=True))
        assert len(rows)==count
        for i,row in enumerate(rows):
            assert None not in row and row['capture_id']==capture_id and row['name']=='Owned storage fixture'
            assert row['capture_state']=='complete' and row['committed_bytes']==str(N) and row['observation']==str(i)
            assert row['stream']=='serial' and row['observation_offset']=='0'
            value=row['raw_base64_prefixed']
            assert value.startswith('base64:')
            chunk=base64.b64decode(value[7:],validate=True)
            assert int(row['observation_bytes'])==len(chunk)
            raw_frame(chunk,i)
    elif kind=='markdown':
        assert text.count('**Capture ID:** '+capture_id)==1 and 'Owned storage fixture' in text
        assert '**Committed bytes:** '+str(N) in text
        marker='\n~~~text\n'; assert text.count(marker)==1
        before, body=text.split(marker,1)
        out, tail=body.split('\n~~~\n',1)
        assert out=='A'*N and '**Export integrity:** all 1 captures read' in tail
    else:
        assert 'Owned storage fixture\n' in text and 'Committed bytes: '+str(N) in text
        marker='Received output (UTF-8 projection):\n'
        assert text.count(marker)==1
        assert text.split(marker,1)[1]=='A'*N+'\n'
    return dict(format=kind,fileSha256=hashlib.sha256(b).hexdigest(),contentBytes=N,
                binaryExact=kind in ['json','csv'],utf8Projection=kind in ['markdown','text'])
if __name__=='__main__':
    name,kind,capture=sys.argv[1:]
    print(json.dumps(verify(pathlib.Path(name),kind,capture),sort_keys=True))
