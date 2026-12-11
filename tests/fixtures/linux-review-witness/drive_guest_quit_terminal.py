"""Private fixture terminal only; issue one allowlisted reply after exact review."""
import errno
import os
import select
import time

DETAIL=(b'Owned fixture: after verified startup, request ordinary app quit '
        b'through its inherited control channel. No signal or cleanup is performed.')
PROMPT=(b'Type "apply menu" or "apply no-menu" to apply this operation; '
        b'Enter/cancel leaves everything unchanged: ')
CAP=65536

PHASES=(b'JS_ENTRY',b'RUNTIME_READY',b'DESCRIPTOR_READY',b'NATIVE_READY',b'DRIVER_READY',b'REVIEW_INSPECTED',b'PROMPT_ENTERED',b'REVIEW_CONFIRMED',b'LAUNCH_ENTERED')
INSPECT_FAILURES = {b'INSPECT_PROC_OWNER', b'INSPECT_PROC_UNREADABLE', b'INSPECT_DIRECTORY',
                    b'INSPECT_HOST_IDENTITY', b'INSPECT_JOURNAL', b'INSPECT_DEADLINE', b'INSPECT_OTHER'}
PHASE_PREFIX=b'HUB_COOPERATIVE_LAUNCHER_PHASE '

def summarize_phase(raw):
    # Observe complete lines only; these labels do not alter the arm verdict.
    complete=raw.rpartition(b'\n')[0].splitlines()
    seen=[x[len(PHASE_PREFIX):] for x in complete if x.startswith(PHASE_PREFIX)]
    if not seen:
        return 'NONE'
    if seen[-1] in INSPECT_FAILURES and tuple(seen[:-1])==PHASES[:PHASES.index(b'DRIVER_READY')+1]:
        return seen[-1].decode('ascii')
    if tuple(seen)!=PHASES[:len(seen)]:
        return 'AMBIGUOUS'
    return seen[-1].decode('ascii')

def drive_terminal(master, deadline, *, on_phase=None):
    raw=bytearray()
    try:
        return _drive_terminal(master,deadline,raw)
    finally:
        if on_phase is not None:
            on_phase(summarize_phase(bytes(raw)))

def _drive_terminal(master, deadline, raw):
    if not os.isatty(master) or not 0 < deadline-time.monotonic() <= 70:
        raise ValueError('invalid private terminal or deadline')
    confirmed=False
    while time.monotonic()<deadline:
        if not select.select([master],[],[],max(0,deadline-time.monotonic()))[0]:
            break
        try:
            chunk=os.read(master,min(4096,CAP+1-len(raw)))
        except OSError as exc:
            if exc.errno != errno.EIO:
                raise
            chunk=b''
        if not chunk:
            if not confirmed:
                raise ValueError('expected guest operation was not offered')
            return bytes(raw)
        raw.extend(chunk)
        if len(raw)>CAP:
            raise ValueError('private terminal output exceeds bound')
        if raw.count(PROMPT)>1 or raw.count(DETAIL)>1:
            raise ValueError('duplicate review')
        if not confirmed and PROMPT in raw:
            panel=(DETAIL+b'\r\n'+PROMPT)
            if not raw.endswith(panel):
                raise ValueError('unexpected guest operation')
            if os.write(master,b'apply no-menu\n')!=14:
                raise ValueError('short private terminal response')
            confirmed=True
    raise ValueError('guest terminal deadline reached')
