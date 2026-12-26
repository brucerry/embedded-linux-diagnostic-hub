#!/usr/bin/python3
# Dormant offline ELF verification, never invokes helper.
import hashlib, os, stat, struct, sys
TEXT = bytes.fromhex("b8bc01000031ff31f6ba010000000f054883f8017c084883f8207f45eb484883f8da741a4883f8a1741b4883f8ff741c4883f8f3741d4883f8ea741eeb23b880000000eb21b881000000eb1ab882000000eb13b883000000eb0cb884000000eb05b8ff0000004883ec10880424b801000000bf010000004889e6ba010000000f054883f801750431ffeb05bf01000000b83c0000000f050f0b")
SRC_SHA = "b0f89db497a1418d6d0a8ef7ee1c3b9ebbe7442c45555a96e42b7343a975c227"
def require(ok):
    if not ok:
        raise ValueError("structure")
def read_regular(path, maxlen):
    fd=os.open(path,os.O_RDONLY|os.O_CLOEXEC|os.O_NOFOLLOW|os.O_NONBLOCK)
    try:
        a=os.fstat(fd)
        require(stat.S_ISREG(a.st_mode) and a.st_nlink==1 and 0<a.st_size<=maxlen)
        data=b""
        while len(data)<=maxlen:
            chunk=os.read(fd,min(65536,maxlen+1-len(data)))
            if not chunk: break
            data+=chunk
        b=os.fstat(fd); c=os.lstat(path)
        def ident(s): return (s.st_dev,s.st_ino,s.st_mode,s.st_uid,s.st_gid,s.st_nlink,s.st_size,s.st_mtime_ns,s.st_ctime_ns)
        require(len(data)==a.st_size and ident(a)==ident(b)==ident(c))
        return data
    finally: os.close(fd)
def verify(source, elf):
    require(len(source)==1216 and hashlib.sha256(source).hexdigest()==SRC_SHA)
    require(64<=len(elf)<=32768)
    ident,typ,machine,version,entry,phoff,shoff,flags,ehsize,phsize,phnum,shsize,shnum,shstr=struct.unpack_from("<16sHHIQQQIHHHHHH",elf)
    require(ident==b"\x7fELF\x02\x01\x01"+bytes(9) and (typ,machine,version,flags,ehsize,phsize,shsize)==(2,62,1,0,64,56,64))
    require(phoff==64 and phnum==3 and phoff+phsize*phnum<=len(elf))
    require(0<shstr<shnum==5 and shoff+shsize*shnum==len(elf))
    ph=[struct.unpack_from("<IIQQQQQQ",elf,phoff+i*phsize) for i in range(phnum)]
    # Exactly one header-only R load, one RX text-only load, one RW non-exec stack. No interpreter/dynamic.
    require(ph[0]==(1,4,0,0x400000,0x400000,232,232,4096))
    require(ph[1]==(1,5,4096,0x401000,0x401000,len(TEXT),len(TEXT),4096))
    require(ph[2]==(0x6474e551,6,0,0,0,0,0,16))
    require(entry==0x401000 and elf[4096:4096+len(TEXT)]==TEXT)
    require(elf.count(b"\x0f\x05")==3)
    require(not any(elf[232:4096]))
    sh=[struct.unpack_from("<IIQQQQIIQQ",elf,shoff+i*shsize) for i in range(shnum)]
    require(sh[0]==(0,)*10)
    require(sh[shstr][1]==3)
    _,_,_,_,st,sz,_,_,_,_=sh[shstr]
    require(0<sz<=256 and st+sz<=shoff)
    names=elf[st:st+sz]
    def name(i):
        require(0<=i<len(names) and b"\0" in names[i:])
        return names[i:].split(b"\0",1)[0]
    require([name(s[0]) for s in sh]==[b"",b".text",b".symtab",b".strtab",b".shstrtab"])
    require(sh[1][1:]==(1,6,entry,4096,len(TEXT),0,0,1,0))
    require(sh[2][1]==2 and sh[2][2]==0 and sh[2][6]==3 and sh[2][9]==24)
    require(all(s[1]==3 and s[2]==0 for s in sh[3:]))
    require(all(s[4]>=4096+len(TEXT) and s[5]>0 and s[4]+s[5]<=shoff for s in sh[2:]))
    for i,j in ((2,3),(2,4),(3,4)):
        require(sh[i][4]+sh[i][5]<=sh[j][4] or sh[j][4]+sh[j][5]<=sh[i][4])
    # All loaded executable bytes exactly the reviewed sequence; all other file bytes non-executable.
if __name__=="__main__":
    try:
        require(len(sys.argv)==3)
        verify(read_regular(sys.argv[1],1216),read_regular(sys.argv[2],32768))
        print("HUB_LL_ABI_ELF_VERIFIED source=exact text=exact syscalls=3 loads=2 static=true helperExecuted=false")
    except Exception:
        print("HUB_LL_ABI_ELF_REFUSED")
        sys.exit(1)
