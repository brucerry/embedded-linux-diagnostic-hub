"""Select only the test entry encoded by the verified, root-owned guest archive."""
import os
import stat

STOCK = b"stock-launch-v1\n"
COOPERATIVE = b"cooperative-quit-v1\n"
ENTRIES = {STOCK: "/fixture/launch.py", COOPERATIVE: "/fixture/cooperative_packaged_guest.py"}

def read_dispatch(dirfd):
    fd = os.open("boot-profile", os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC, dir_fd=dirfd)
    with os.fdopen(fd,"rb") as stream:
        old = os.fstat(stream.fileno())
        if (old.st_mode, old.st_uid, old.st_gid, old.st_nlink) != (stat.S_IFREG | 0o444, 0, 0, 1):
            raise ValueError("unexpected boot profile ownership or type")
        if old.st_size not in {len(k) for k in ENTRIES}:
            raise ValueError("unexpected boot profile length")
        key = stream.read(old.st_size + 1)
        def snapshot(s):
            return (s.st_dev,s.st_ino,s.st_mode,s.st_uid,s.st_gid,s.st_nlink,s.st_size,s.st_ctime_ns,s.st_mtime_ns)
        if snapshot(old) != snapshot(os.fstat(stream.fileno())) or snapshot(old) != snapshot(os.stat("boot-profile",dir_fd=dirfd,follow_symlinks=False)):
            raise ValueError("boot profile changed")
        if key not in ENTRIES:
            raise ValueError("unknown boot profile")
        return ENTRIES[key]

# These fixed labels identify reviewed guest fixture code, not raw errors.
BODY_SOURCES={
    "cooperative_packaged_guest.py":"BODY_ENTRY",
    "admit_launch.py":"INSTALL_ADMISSION",
    "verify_installed.py":"INSTALLED_BYTES",
    "run_cooperative_terminal.py":"TERMINAL_SUPERVISOR",
    "start_guest_arm_launcher.py":"CHILD_LAUNCHER",
    "run_cooperative_supervisor.py":"PROCESS_SUPERVISOR",
    "guest_arm_exchange.py":"ARM_EXCHANGE",
    "arm_guest_pidfd.py":"PROCESS_RETIREMENT",
    "quit_guest_cohort.py":"PROCESS_COHORT",
    "drive_guest_quit_terminal.py":"TERMINAL_DRIVER",
    "parse_guest_quit_receipt.py":"RECEIPT_JOIN",
}
BODY_ERRORS={
    "unreviewed guest input":"INPUT_IDENTITY",
    "guest namespace guard":"NAMESPACE_GUARD",
    "private observer mismatch":"OBSERVER_DIGEST",
    "no process exit observed":"EXIT_NOT_OBSERVED",
    "arm request missing":"ARM_NO_BYTES",
    "arm request truncated":"ARM_TRUNCATED",
    "arm request too long":"ARM_TOO_LONG",
    "invalid arm request":"ARM_REQUEST",
    "launch identity not observed":"LAUNCH_IDENTITY",
    "guest launcher failed":"LAUNCHER_EXIT",
    "terminal receipt identity differs":"RECEIPT_IDENTITY",
    "terminal receipt timing differs":"RECEIPT_TIMING",
    "guest terminal deadline reached":"TERMINAL_DEADLINE",
    "guest review deadline reached":"REVIEW_DEADLINE",
    "guest fresh review deadline reached":"FRESH_REVIEW_DEADLINE",
    "guest startup witness deadline reached":"STARTUP_WITNESS_DEADLINE",
    "guest pre-arm absolute deadline reached":"PRE_ARM_DEADLINE",
    "guest terminal ended before launch":"REVIEW_TERMINAL_EOF",
    "guest terminal ended before arm acknowledgement":"WITNESS_TERMINAL_EOF",
    "guest launch phases out of order":"REVIEW_PHASE_ORDER",
    "guest launched before terminal confirmation":"REVIEW_NOT_CONFIRMED",
}
def body_failure(exc):
    import subprocess
    unit="UNKNOWN"
    tb=exc.__traceback__
    while tb is not None:
        path=tb.tb_frame.f_code.co_filename
        if path.startswith("/fixture/") and path[len("/fixture/"):] in BODY_SOURCES:
            unit=BODY_SOURCES[path[len("/fixture/"):]]
        tb=tb.tb_next
    if isinstance(exc,(subprocess.TimeoutExpired,TimeoutError)): reason="TIMEOUT"
    elif isinstance(exc,ImportError): reason="IMPORT"
    elif isinstance(exc,FileNotFoundError): reason="FILE_MISSING"
    elif isinstance(exc,PermissionError): reason="PERMISSION"
    elif isinstance(exc,SystemExit): reason="EXIT"
    elif isinstance(exc,OSError): reason="SYSTEM_IO"
    elif type(exc) is ValueError and len(exc.args)==1 and type(exc.args[0]) is str:
        reason=BODY_ERRORS.get(exc.args[0],"VALUE")
    else: reason="OTHER"
    return unit,reason

def dispatch(directory, runner, args):
    stage="PROFILE"
    try:
        fd=os.open(directory,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW|os.O_CLOEXEC)
        try:
            entry=read_dispatch(fd)
        finally:
            os.close(fd)
        if entry!=ENTRIES[COOPERATIVE]:
            raise ValueError("cooperative archive has wrong profile")
        stage="BODY"
        print("HUB_COOPERATIVE_PROFILE_DISPATCH",flush=True)
        args[:]=[entry]
        runner(entry,run_name="__main__")
    except (Exception,SystemExit) as exc:
        if stage=="BODY":
            print("HUB_COOPERATIVE_BODY_DETAIL",*body_failure(exc),flush=True)
        print("HUB_COOPERATIVE_DIAGNOSTIC_STOP_"+stage,flush=True)
        raise

if __name__=="__main__":
    import runpy
    import sys
    dispatch("/fixture",runpy.run_path,sys.argv)
