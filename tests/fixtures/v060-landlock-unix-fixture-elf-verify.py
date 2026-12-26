#!/usr/bin/python3
# Pure inert ELF/disassembly verifier for the full dormant Unix fixture body.
# No native helper execution or external command.
import hashlib,os,re,stat,struct,sys,json
ALLOW=frozenset((0,1,3,7,8,14,39,41,42,49,50,51,55,57,60,61,81,95,102,104,107,108,157,217,228,257,258,263,288,293,318,332,436,444,446))
REQUIRED=frozenset(("_start","fixture_entry","sc","sandbox_child","descendant","runtime_admitted","fail","runtime_gate"))
def need(x):
    if not x:raise ValueError("elf")
def read_exact(path,cap):
    fd=os.open(path,os.O_RDONLY|os.O_CLOEXEC|os.O_NOFOLLOW|os.O_NONBLOCK)
    try:
        a=os.fstat(fd);need(stat.S_ISREG(a.st_mode) and a.st_nlink==1 and 0<a.st_size<=cap)
        b=bytearray()
        while len(b)<a.st_size:
            q=os.read(fd,min(65536,a.st_size-len(b)));need(bool(q));b.extend(q)
        need(os.read(fd,1)==b"")
        def st(s):return(s.st_dev,s.st_ino,s.st_mode,s.st_uid,s.st_gid,s.st_nlink,s.st_size,s.st_mtime_ns,s.st_ctime_ns)
        need(st(a)==st(os.fstat(fd))==st(os.lstat(path)));return bytes(b)
    finally:os.close(fd)
def parse_elf(raw,expected_runtime):
    need(type(expected_runtime) is int and expected_runtime in (0,1) and len(raw)==15000)
    ident,typ,machine,version,entry,phoff,shoff,flags,ehsize,phsize,phnum,shsize,shnum,shstr=struct.unpack_from("<16sHHIQQQIHHHHHH",raw)
    need(ident==b"\x7fELF\x02\x01\x01"+bytes(9) and (typ,machine,version,flags,ehsize,phsize,shsize)==(2,62,1,0,64,56,64))
    need(phoff==64 and 2<=phnum<=8 and phoff+phsize*phnum<=len(raw) and 0<shstr<shnum<=16 and shoff+shsize*shnum==len(raw))
    ph=[struct.unpack_from("<IIQQQQQQ",raw,phoff+i*phsize) for i in range(phnum)]
    loads=[p for p in ph if p[0]==1];stacks=[p for p in ph if p[0]==0x6474e551]
    need(2<=len(loads)<=4 and len(stacks)==1 and stacks[0][1]==6 and all(p[0] in (1,0x6474e551,0x6474e552) for p in ph))
    need(all(p[1] in (4,5,6) and p[2]+p[5]<=len(raw) and p[5]<=p[6] and p[3]==p[4] and p[7]>0 and not p[7]&(p[7]-1) and p[2]%p[7]==p[3]%p[7] for p in loads))
    need(all(a[3]+a[6]<=b[3] for a,b in zip(sorted(loads,key=lambda p:p[3]),sorted(loads,key=lambda p:p[3])[1:])))
    executable=[p for p in loads if p[1]&1];need(len(executable)==1)
    sh=[struct.unpack_from("<IIQQQQIIQQ",raw,shoff+i*shsize) for i in range(shnum)]
    need(sh[0]==(0,)*10 and sh[shstr][1]==3)
    def data(s):
        need(s[1]!=8 and s[4]+s[5]<=shoff);return raw[s[4]:s[4]+s[5]]
    names=data(sh[shstr]);need(1<=len(names)<=1024 and names[0]==names[-1]==0)
    def string(table,offset):
        need(0<=offset<len(table) and b"\0" in table[offset:]);b=table[offset:].split(b"\0",1)[0]
        need(len(b)<=256 and all(32<=x<127 for x in b));return b.decode("ascii")
    names=[string(names,s[0]) for s in sh];need(len(names)==len(set(names)) and set(names)<={"",".text",".rodata",".data",".bss",".comment",".symtab",".strtab",".shstrtab"})
    need({".text",".symtab",".strtab",".shstrtab"}<=set(names) and names[shstr]==".shstrtab")
    sections=dict(zip(names,sh));tx=sections[".text"];text=data(tx)
    p=executable[0];need(tx[1]==1 and tx[2]==6 and (p[2],p[3],p[5],p[6])==(tx[4],tx[3],tx[5],tx[5]) and 1024<len(text)<=65536)
    need(all(s[2]&4==0 for n,s in sections.items() if n!=".text"))
    for n,s in sections.items():
        if not n:continue
        need(s[1] in (1,2,3,8) and (s[8]==0 or not s[8]&(s[8]-1)))
        if s[1]!=8:need(s[4]+s[5]<=shoff)
        if s[2]&2:
            maps=[p for p in loads if p[3]<=s[3] and s[3]+s[5]<=p[3]+p[6]]
            need(len(maps)==1)
            q=maps[0];need((not s[2]&1 or q[1]&2) and (not s[2]&4 or q[1]&1))
            if s[1]!=8:need(s[4]==q[2]+s[3]-q[3] and s[4]+s[5]<=q[2]+q[5])
            else:need(s[3]>=q[3]+q[5])
    sy=sections[".symtab"];need(sy[1]==2 and sy[9]==24 and sy[5]%24==0 and 2<=sy[5]//24<=2048 and sy[6]==names.index(".strtab"))
    symraw=data(sy);strings=data(sections[".strtab"]);need(symraw[:24]==bytes(24) and strings[0]==strings[-1]==0)
    symbols={}
    for i in range(24,len(symraw),24):
        off,info,other,ndx,value,size=struct.unpack_from("<IBBHQQ",symraw,i);name=string(strings,off)
        need(ndx!=0 and (ndx<len(sh) or ndx==0xfff1) and other&3==0)
        if name in REQUIRED:
            need(name not in symbols and ndx<len(sh));section=sh[ndx]
            need(section[3]<=value and 0<size<=section[3]+section[5]-value)
            symbols[name]=(value,size,info&15,section)
    need(set(symbols)==REQUIRED)
    for n in REQUIRED-{"runtime_admitted"}:need(symbols[n][2]==2 and symbols[n][3]==tx)
    need(symbols["_start"][0]==entry and symbols["fixture_entry"][1]>=128 and symbols["sandbox_child"][1]>=128 and symbols["descendant"][1]>=64)
    value,size,kind,section=symbols["runtime_admitted"]
    need(size==4 and kind==1 and section[2]&2 and not section[2]&4)
    offset=section[4]+value-section[3]
    need(section[1]==1 and section[2]==3 and value==0x404064 and offset==0x3064)
    need(raw[offset:offset+4]==expected_runtime.to_bytes(4,"little"))
    need(sum(q[1]==6 and q[3]<=value and value+4<=q[3]+q[5] and offset==q[2]+value-q[3] for q in loads)==1)
    sc_addr,sc_size,_,_=symbols["sc"];needle=b"\x0f\x05"
    need(text.count(needle)==1 and text[sc_addr-tx[3]:sc_addr-tx[3]+sc_size].count(needle)==1)
    return text,tx[3],symbols
def disassembly(raw,text,base,symbols,expected_runtime):
    need(type(expected_runtime) is int and expected_runtime in (0,1))
    need(0<len(raw)<=2*1024*1024 and raw.endswith(b"\n") and b"\0" not in raw)
    lines=raw.decode("ascii","strict").splitlines();need(len(lines)<=20000)
    ins=[];headers={}
    for line in lines:
        h=re.fullmatch(r"([0-9a-f]+) <([^>]+)>:",line)
        if h:
            addr=int(h[1],16);need(addr not in headers);headers[addr]=h[2];continue
        m=re.fullmatch(r"\s*([0-9a-f]+):\s+((?:[0-9a-f]{2}\s+)+)(\S.*)",line)
        if not m:
            need(not re.match(r"^\s*[0-9a-f]+:",line));continue
        addr=int(m[1],16);b=bytes.fromhex(m[2]);asm=m[3].strip()
        need(b and len(b)<=15 and asm)
        ins.append((addr,b,asm))
    need(ins and ins[0][0]==base and all(a[0]+len(a[1])==b[0] for a,b in zip(ins,ins[1:])) and b"".join(x[1] for x in ins)==text)
    need(all(headers.get(symbols[n][0])==n for n in REQUIRED-{"runtime_admitted"}))
    byaddr={a:(b,s) for a,b,s in ins};sc=symbols["sc"][0];fail=symbols["fail"][0]
    direct={};targets=set();site=[]
    for i,(a,b,s) in enumerate(ins):
        asm=s.split("#",1)[0].strip();parts=asm.split(None,1);op=parts[0]
        if op=="syscall":need(b==b"\x0f\x05");site.append(a)
        if op.startswith("call") or op.startswith("j"):
            need(len(parts)==2);z=re.fullmatch(r"([0-9a-f]+)\s+<[^>]+>",parts[1]);need(z is not None)
            dest=int(z[1],16);need(dest in byaddr);direct[a]=(i,dest,op);targets.add(dest)
        need(op not in ("sysenter","int","int3","iret","iretq","lcall","ljmp"))
    need(len(site)==1 and sc<=site[0]<sc+symbols["sc"][1])
    # Conservative direct sc callsite literal syscall-NUMBER candidate scan only.
    # It does not establish all argument registers, implicit clobbers, full CFG,
    # or semantic control flow. Actual per-site argument/control-flow review is mandatory before any helper use.
    calls=[]
    for a,(i,dest,op) in direct.items():
        if dest!=sc:continue
        need(op.startswith("call") or op in ("jmp","jmpq"))
        found=None
        for j in range(i-1,max(-1,i-25),-1):
            ia,ib,ss=ins[j];clean=ss.split("#",1)[0].strip();bits=clean.split(None,1);mn=bits[0]
            if ia in direct:break
            operand=bits[1].replace(" ","") if len(bits)>1 else ""
            m=re.fullmatch(r"\$(0x[0-9a-f]+|[0-9]+),%(edi|rdi)",operand)
            if mn.startswith("mov") and m:found=(ia,int(m[1],0));break
            if mn.startswith("xor") and operand in ("%edi,%edi","%rdi,%rdi"):found=(ia,0);break
            # Any last destination use of D register, or unknown overlapping register write, fails closed.
            if re.search(r"%(?:rdi|edi|di|dil)(?:,|$)",operand):break
        need(found is not None and found[1] in ALLOW and not any(found[0]<x<=a for x in targets))
        calls.append((a,found[1]))
    need(len(calls)>=24 and {v for _,v in calls}<=ALLOW and {14,41,42,57,61,318,444,446}<=set(v for _,v in calls))
    # Volatile dormant gate load and branch to finite failure before raw syscall/fixture work.
    start,sz,_,_=symbols["runtime_gate"];body=[x for x in ins if start<=x[0]<start+sz];need(3<=len(body)<=32)
    references=[i for i,x in enumerate(body) if "<runtime_admitted>" in x[2]]
    need(len(references)==1);k=references[0];load=body[k][2].split("#",1)[0].strip()
    # Accept only direct comparison to the volatile word or load followed by compare 1.
    cmpidx=k
    if load.startswith("mov"):
        bits=load.split(None,1);need(len(bits)==2 and "%rip)" in bits[1]);reg=bits[1].rsplit(",",1)[-1].strip()
        need(re.fullmatch(r"%(?:e[a-d]x|e[sd]i|r(?:[89]|1[0-5])d)",reg))
        cmpidx=k+1;need(cmpidx<len(body));cmp=body[cmpidx][2].split("#",1)[0].strip()
        need(re.fullmatch(r"cmp\w*\s+\$(?:0x1|1),\s*"+re.escape(reg),cmp))
    else:need(re.match(r"cmp\w*\s+\$(?:0x1|1),",load) and "%rip)" in load)
    need(cmpidx+1<len(body));branch=body[cmpidx+1]
    need(branch[0] in direct and direct[branch[0]][2] in ("jne","jnz","je","jz"))
    dest=direct[branch[0]][1];op=direct[branch[0]][2]
    def failure(a):return a==fail or (a in direct and direct[a][1]==fail and direct[a][2] in ("call","callq","jmp","jmpq"))
    if op in ("jne","jnz"):need(failure(dest))
    else:need(byaddr[dest][1].split(None,1)[0] in ("ret","retq") and cmpidx+2<len(body) and failure(body[cmpidx+2][0]))
    need(not any(x[0] in direct and direct[x[0]][1]==sc for x in body))
    entry,esz,_,_=symbols["fixture_entry"];entrybranches=[(a,direct[a]) for a,b,s in ins if entry<=a<entry+esz and a in direct]
    need(bool(entrybranches) and entrybranches[0][1][1]==start and entrybranches[0][1][2] in ("call","callq"))
    return {"textBytes":len(text),"instructions":len(ins),"syscallSites":1,"directSyscallNumberCandidates":len(calls),"candidateSyscallNumbers":sorted(set(v for _,v in calls)),"staticByteCoverage":True,"perSiteArgumentsProved":False,"controlFlowProved":False,"runtimeFlagZero":expected_runtime==0,"runtimeFlagValue":expected_runtime,"runtimeGateRetained":True,"bodyRetained":True,"targetExecuted":False}
if __name__=="__main__":
    try:
        need(len(sys.argv)==4 and sys.argv[3] in ("0","1"))
        expected_runtime=int(sys.argv[3])
        raw=read_exact(sys.argv[1],15000);dis=read_exact(sys.argv[2],2*1024*1024)
        print(json.dumps(disassembly(dis,*parse_elf(raw,expected_runtime),expected_runtime),sort_keys=True,separators=(",",":"),allow_nan=False))
    except BaseException:
        print("HUB_LL_FIXTURE_ELF_REFUSED")
        sys.exit(1)
