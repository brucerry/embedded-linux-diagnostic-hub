import errno, json, os, pathlib, re, stat, sys
O=os.O_CLOEXEC|os.O_NOFOLLOW
MAX_FAULT=131072
RETRY_FLOOR=1048576
def require(ok,msg):
    if not ok: raise RuntimeError(msg)
def owned_shape(path, round_token=None):
    path=pathlib.Path(path)
    require(path.is_absolute(), 'wrong worktree')
    base=path if round_token is None else path.parent
    if round_token is not None:
        require(re.fullmatch(r'[0-9a-f]{32}',round_token) and path.name==round_token,'wrong round token')
    require(re.fullmatch(r'\.a\.[A-Za-z0-9]{8}',base.parent.parent.name) and base.parent.name=='native-downloads' and base.name=='save-fault','wrong worktree')
    return path,tuple(dict.fromkeys([base.parent.parent,base.parent,base,path]))

def check_directory(path,round_token=None):
    path,parents=owned_shape(path,round_token)
    require(path.resolve(strict=True)==path,'linked worktree')
    require(os.getuid()>0 and os.getuid()==os.geteuid(),'requires non-root app owner')
    for x in parents:
        s=x.lstat();require(stat.S_ISDIR(s.st_mode) and s.st_uid==os.getuid() and stat.S_IMODE(s.st_mode)==0o700,'incorrect isolation')
    require(sorted(x.name for x in path.iterdir())==['full','retry'],'incorrect children')
    fd=os.open(path,os.O_RDONLY|os.O_DIRECTORY|O)
    try:
        result=[]
        for leaf in 'full','retry':
            sub=os.open(leaf,os.O_RDONLY|os.O_DIRECTORY|O,dir_fd=fd)
            s=os.fstat(sub)
            if not (s.st_uid==os.getuid() and stat.S_IMODE(s.st_mode)==0o700 and not os.listdir(sub)):
                os.close(sub);raise RuntimeError('non-private or nonempty target')
            result.append(sub)
        return result
    except:
        for f in result:os.close(f)
        raise
    finally:os.close(fd)
def prove_new_target_link(fd):
    src='.owned-link-source'; dest='.owned-link-target'; created=[]
    try:
        n=os.open(src,os.O_WRONLY|os.O_CREAT|os.O_EXCL|O,0o600,dir_fd=fd);created.append(src)
        try:
            require(os.write(n,b'fixture')==7,'short link probe write');os.fsync(n)
        finally:os.close(n)
        os.link(src,dest,src_dir_fd=fd,dst_dir_fd=fd,follow_symlinks=False);created.append(dest)
        a,b=[os.stat(x,dir_fd=fd,follow_symlinks=False) for x in (src,dest)]
        require(a.st_ino==b.st_ino and a.st_dev==b.st_dev and b.st_nlink==2,'hard-link publication unsupported')
    finally:
        for s in reversed(created):os.unlink(s,dir_fd=fd)
def capacity(fd):
    f=os.fstatvfs(fd);return f.f_frsize*f.f_bavail
def full_write(fd):
    f=os.open('.owned-full-canary',os.O_WRONLY|os.O_CREAT|os.O_EXCL|O,0o600,dir_fd=fd)
    try:
        try:
            for _ in range(32):require(os.write(f,b'0'*8192)==8192,'unexpected short nonpage write')
        except OSError as e:
            require(e.errno==errno.ENOSPC,'not ENOSPC')
        else:raise RuntimeError('space limit not enforced')
    finally:
        os.close(f);os.unlink('.owned-full-canary',dir_fd=fd)
def verify(root,round_token=None):
    f,r=check_directory(root,round_token)
    try:
        a,b=capacity(f),capacity(r);require(os.fstat(f).st_dev!=os.fstat(r).st_dev and 0<a<=MAX_FAULT and b>=RETRY_FLOOR,'unverified capacity contrast; no file writes attempted')
        require(os.fstat(f).st_dev!=os.stat(root).st_dev,'fault volume must be separate')
        full_write(f);prove_new_target_link(r)
        require(not os.listdir(f) and not os.listdir(r),'volume probe residue')
        return {'fault_bytes':a,'retry_bytes':b,'nonroot':True,'same_directory_hard_link':True,'raw_fs_enospc':True}
    finally:
        os.close(r);os.close(f)
if __name__=='__main__':
    if len(sys.argv) not in (2,3):raise SystemExit(2)
    print(json.dumps(verify(*sys.argv[1:])))
