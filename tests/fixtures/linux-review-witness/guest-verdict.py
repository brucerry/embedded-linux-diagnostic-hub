"""Only ordered authentic Linux guest evidence can pass the hosted check."""
from pathlib import Path
import re
import sys

CUES = (
    "HUB_GUEST_TEST_ROOT_0755_VERIFIED",
    "GUEST_EPHEMERAL_MACHINE_ID_READY",
    "GUEST_RUNTIME_MANIFEST_REHASHED",
    "GUEST_X11_XCB_RUNTIME_PROVIDER_VERIFIED",
    "GUEST_X11_COOKIE_CHECKS_PASSED",
    "GUEST_ISOLATED_WINDOW_MANAGER_READY",
    "GUEST_OWNED_MODAL_FOCUS_PREFLIGHT_PASSED",
    "GUEST_MODAL_OBSERVER_RETIRED_DISPLAY_EMPTY",
    "GUEST_PRIVATE_SOFTWARE_GLX_CONTEXT_VERIFIED 1 4",
    "GUEST_FONTCONFIG_SYSTEM_FONT_VERIFIED",
    "GUEST_AUTHENTIC_HOST_INSTALL_RECORDS",
    "GUEST_SCHEMA_FILE_CHECK_PASSED",
    "GUEST_PRIVATE_A11Y_BOOT_READY",
    "INSTALLED_CONTROLLER_ENTERED",
    "INSTALLED_METADATA_AND_PAYLOAD_ADMITTED",
    "INSTALLED_PRIVATE_DISPLAY_ADMITTED",
    "INSTALLED_APPRUN_CHILD_STARTED",
    "INSTALLED_HUB_MAPPED_PID_AND_EXECUTABLE_VERIFIED",
    "GUEST_RENDERER_PID_NAMESPACE_AND_SECCOMP_VERIFIED",
    "GUEST_REGISTRY_OWNERSHIP_RECEIPT",
    "INSTALLED_HUB_ORDINARY_CLOSE_AND_PROCESS_RETIREMENT_VERIFIED",
    "HUB_GUEST_X11_AUTH_READY",
)

def verify(raw, code):
    lines=raw.decode("utf-8","replace").splitlines()
    rx=re.compile(r"GUEST_REGISTRY_OWNERSHIP ([0-8] [0-8] [0-8] [0-8]) [0-2] [0-2] [0-2]")
    observed=[s for s in lines if s.startswith("GUEST_REGISTRY_OWNERSHIP ")]
    valid=len(observed)==1 and (found:=rx.fullmatch(observed[0])) and sum(map(int,found[1].split()))<=8
    if not valid:
        raise ValueError("invalid bounded registry observation")
    markers=["GUEST_REGISTRY_OWNERSHIP_RECEIPT" if s==observed[0] else s for s in lines if s in CUES or s==observed[0]]
    contradiction=any("REFUSED" in line or "SYNTHETIC_RECORDS" in line or "EARLY_EXIT" in line for line in lines)
    clean_powerdown=bool(lines and re.fullmatch(r"\[\s*\d+\.\d+\] reboot: Power down",lines[-1]))
    if code != 0 or contradiction or markers!=list(CUES) or not clean_powerdown:
        raise ValueError("authentic guest evidence incomplete")
    return markers

def main():
    p=Path(sys.argv[1])
    if not p.is_file() or p.is_symlink(): raise ValueError("guest receipt not regular")
    with p.open("rb") as f: raw=f.read(65537)
    if len(raw)>65536: raise ValueError("bounded guest receipt exceeded")
    try:
        for line in verify(raw,int(sys.argv[2])): print(line,flush=True)
        print("::notice title=Stock accessibility after four seconds::"+next(s for s in raw.decode("utf-8").splitlines() if s.startswith("GUEST_REGISTRY_OWNERSHIP ")),flush=True)
    except ValueError:
        for line in raw.decode("utf-8","replace").splitlines()[-35:]:
            if line.startswith(("GUEST_","HUB_GUEST_","INSTALLED_","Traceback")) or "Error:" in line or "Power down" in line:
                print(repr(line[:320]),flush=True)
        raise
    print("GENUINE_INSTALLED_LINUX_LAUNCH_AND_GUEST_RETIREMENT_VERIFIED",flush=True)

if __name__=="__main__":
    main()
