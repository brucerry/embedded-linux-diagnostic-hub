import fcntl
import os
import stat

p="/dev/kvm"
try:
    st=os.lstat(p)
    if not stat.S_ISCHR(st.st_mode):
        raise RuntimeError("KVM path is not a character device.")
    fd=os.open(p,os.O_RDWR|os.O_CLOEXEC|os.O_NOFOLLOW)
except OSError as err:
    print("HOSTED_KVM_DEVICE_UNAVAILABLE",err.errno,flush=True)
    raise SystemExit(31)
try:
    if fcntl.ioctl(fd,0xAE00,0)!=12:
        raise SystemExit(32)
    try:
        vm=fcntl.ioctl(fd,0xAE01,0)
    except OSError as err:
        print("HOSTED_KVM_CREATE_REFUSED",err.errno,flush=True)
        raise SystemExit(33)
    os.close(vm)
finally:
    os.close(fd)
print("HOSTED_OWNED_EMPTY_KVM_VM_RETIRED NO_GUEST NO_HUB",flush=True)
