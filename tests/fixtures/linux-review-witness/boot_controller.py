"""Prepare-only evidence is insufficient: check both serial and VM exit."""
from concurrent.futures import ThreadPoolExecutor
import os
from pathlib import Path
import tempfile

from boot_console import capture,milestone_state,verify
from boot_shutdown import verify_qmp
from private_qmp import observe

QEMU = '/usr/bin/qemu-system-x86_64'
KERNEL = '/kernel/guest-vmlinuz'
INITRD = '/work/guest.cooperative-profile.initramfs.gz'

def argv_for(path):
    path=Path(path)
    if not path.is_absolute() or path.name!='qmp.sock' or ',' in str(path):
        raise ValueError('invalid private monitor endpoint')
    return [QEMU,'-no-user-config','-machine','pc,accel=tcg','-cpu','max','-smp','2','-m','2560',
            '-nic','none','-nodefaults','-display','none','-serial','stdio','-monitor','none',
            '-qmp',f'unix:{path},server=on,wait=off','-no-reboot','-L','/usr/share/qemu',
            '-bios','/usr/share/seabios/bios-256k.bin','-kernel',KERNEL,'-initrd',INITRD,
            '-append','console=ttyS0 quiet loglevel=3 panic=-1']

def run(argv, path, *, timeout=165):
    pending=[]
    with ThreadPoolExecutor(max_workers=1) as workers:
        def started(pid, deadline):
            pending.append(workers.submit(observe,path,pid,deadline=deadline))
        exit_code,serial=capture(argv,deadline_seconds=timeout,on_child=started)
        if not pending: raise ValueError('child observation missing')
        qmp=pending[0].result()
    route=milestone_state(serial)
    try:
        verify_qmp(qmp,exit_code)
        shutdown="GUEST_SHUTDOWN"
    except ValueError:
        shutdown="UNVERIFIED"
    print("COOPERATIVE_BOOT_OBSERVED",route["last"],route["expected"],route["observed"],
          "REFUSED" if route["refused"] else "NO_EXPLICIT_REFUSAL",route["stop"],route["detail"],route["prearm"],route["loader"],route["launcher"],shutdown,flush=True)
    if route['guardTimes'] is not None:
        print('COOPERATIVE_POST_REVIEW_GUARD_MS',*route['guardTimes'],'NON_QUALIFYING',flush=True)
    if route['startupOffsets'] is not None:
        print('COOPERATIVE_STARTUP_OFFSETS_MS',*route['startupOffsets'],'NON_QUALIFYING',flush=True)
    count=verify(exit_code,serial)
    if shutdown!="GUEST_SHUTDOWN":
        raise ValueError("guest shutdown evidence not verified")
    return count

if __name__=='__main__':
    if os.geteuid()==0 or os.getegid()==0:
        raise ValueError('expected standard user VM launcher')
    os.umask(0o077)
    with tempfile.TemporaryDirectory(prefix='cooperative-qmp-',dir='/work') as private:
        path=Path(private)/'qmp.sock'
        count=run(argv_for(path),path)
    print('COOPERATIVE_VM_DIAGNOSTIC_COMPLETE',count,'GUEST_SHUTDOWN',flush=True)
