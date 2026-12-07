"""Diagnostic-only fixed flag witness for the owned test process."""
import re
import subprocess

FLAG = "--hub-mac-startup-witness="
UNAVAILABLE = "argument-unavailable"

def classify_owned_command(stdout, expected_image, expected_root):
    # ps command is a display, not a structured argv source; a negative is inconclusive.
    root = str(expected_root)
    if not re.fullmatch(r"/[A-Za-z0-9_./-]+/hub-mac-startup-[a-f0-9]{32}", root):
        return UNAVAILABLE
    if not 0 < len(stdout) <= 4096 or not stdout.endswith(b"\n") or stdout.count(b"\n") != 1:
        return UNAVAILABLE
    try:
        command = stdout[:-1].decode("utf-8", "strict")
    except UnicodeError:
        return UNAVAILABLE
    image = str(expected_image)
    if not image.startswith("/") or any(ch in command for ch in ("\x00", "\r", "\t")):
        return UNAVAILABLE
    if command == image:
        return "argument-not-visible"
    if not command.startswith(image + " "):
        return UNAVAILABLE
    tokens = command[len(image)+1:].split(" ")
    flags = [item for item in tokens if item.startswith(FLAG)]
    if len(flags) > 1 or (flags and flags[0] != FLAG+root):
        return UNAVAILABLE
    return "argument-observed" if flags else "argument-not-visible"

def observe_owned_argument(pid, expected_image, expected_root, observe_identity, expected_identity,
                           invoke=subprocess.run):
    if type(pid) is not int or pid <= 1 or not expected_identity:
        return UNAVAILABLE
    try:
        if observe_identity(pid) != expected_identity:
            return UNAVAILABLE
        # Never read process environment, and never emit any path or command text.
        res = invoke(("/bin/ps","-ww","-p",str(pid),"-o","command="),
                     capture_output=True,timeout=3,check=True)
        if res.stderr or observe_identity(pid) != expected_identity:
            return UNAVAILABLE
        return classify_owned_command(res.stdout,expected_image,expected_root)
    except (OSError,ValueError,subprocess.SubprocessError):
        return UNAVAILABLE
