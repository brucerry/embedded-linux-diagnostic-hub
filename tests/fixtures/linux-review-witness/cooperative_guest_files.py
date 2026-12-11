"""Read only the fixed, hash-pinned files allowed into a diagnostic guest."""
import hashlib
import os
import stat

MANIFEST_SHA256='9c7585cbad9757756d6c11976b16914c3820f341b974928656a1780ea30ba2ae'

FILES=('cooperative_packaged_guest.py','cooperative-packaged-guest.cjs','cooperative-guest-arm-gated.cjs',
       'run_cooperative_terminal.py','run_cooperative_supervisor.py','drive_guest_quit_terminal.py',
       'parse_guest_quit_receipt.py','arm_guest_pidfd.py','guest_arm_exchange.py','quit_guest_cohort.py',
       'start_guest_arm_launcher.py','supervise_quit_exit.py')

def load_files(directory, expected):
    if set(expected)!=set(FILES):
        raise ValueError('cooperative guest allowlist changed')
    d=os.open(directory,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW|os.O_CLOEXEC)
    result=[]
    try:
        for name in FILES:
            fd=os.open(name,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK|os.O_CLOEXEC,dir_fd=d)
            with os.fdopen(fd,'rb') as f:
                st=os.fstat(f.fileno())
                if not stat.S_ISREG(st.st_mode) or st.st_nlink!=1 or not 0<st.st_size<=4*1024*1024:
                    raise ValueError('cooperative fixture type or size')
                raw=f.read(st.st_size+1)
                if len(raw)!=st.st_size or hashlib.sha256(raw).hexdigest()!=expected[name]:
                    raise ValueError('cooperative fixture digest differs')
                result.append(('fixture/'+name,raw))
        return tuple(result)
    finally:
        os.close(d)
