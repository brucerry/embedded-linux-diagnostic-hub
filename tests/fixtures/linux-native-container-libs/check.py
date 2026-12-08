import os,re,subprocess
from pathlib import Path
root=Path(__file__).resolve().parent
names=(root/'direct.txt').read_text().splitlines()
assert len(names)==34 and len(set(names))==34
assert all(re.fullmatch(r'[A-Za-z0-9_.+-]+\.so(?:\.[0-9]+)*',x) for x in names)
assert 'libffmpeg.so' in names
def classify(root):
    dirs=('lib64','lib','lib/x86_64-linux-gnu','usr/lib','usr/lib/x86_64-linux-gnu')
    data=subprocess.run(['/sbin/ldconfig','-p'],capture_output=True,text=True,check=True,timeout=5).stdout
    found={}
    for row in data.splitlines():
        m=re.fullmatch(r'\s*(\S+)\s+\([^)]*x86-64[^)]*\)\s+=>\s+(/\S+)',row)
        if m and m[1] in names and Path(m[2]).is_file():found[m[1]]=True
    return [x for x in names if x!='libffmpeg.so' and not (x in found or any((root/d/x).is_file() for d in dirs))]
if __name__=='__main__':
    assert os.getuid()==os.geteuid()!=0 and os.getpid()==1
    assert Path('/proc').stat().st_uid==0
    assert [x.split(':')[0].strip() for x in Path('/proc/net/dev').read_text().splitlines()[2:]]==['lo']
    gaps=classify(Path('/'))
    print('DIRECT_RUNTIME_LIBS_ABSENT',len(gaps),*gaps,flush=True)
    print('STATIC_LOOKUP_ONLY_NO_INSTALLER',flush=True)
