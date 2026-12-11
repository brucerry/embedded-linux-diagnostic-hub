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

PHASES=(b'JS_ENTRY',b'RUNTIME_READY',b'DESCRIPTOR_READY',b'NATIVE_READY',b'DRIVER_READY',b'REVIEW_INSPECTED',b'PROMPT_ENTERED',b'REVIEW_CONFIRMED',b'LAUNCH_ENTERED',
        b'CHILD_SPAWNED',b'STARTUP_READBACK_VERIFIED',b'QUIT_GUARDS_PASSED',b'ARM_ENDPOINT_VERIFIED',
        b'ARM_FRAME_QUEUED',b'ARM_ACKNOWLEDGED')
AFTER_LAUNCH=frozenset(p.decode("ascii") for p in PHASES[PHASES.index(b"LAUNCH_ENTERED"):])
FINAL_PHASE=PHASES[-1].decode("ascii")
INSPECT_FAILURES = {b'INSPECT_PROC_OWNER', b'INSPECT_PROC_UNREADABLE', b'INSPECT_DIRECTORY',
                    b'INSPECT_HOST_IDENTITY', b'INSPECT_JOURNAL', b'INSPECT_DEADLINE', b'INSPECT_OTHER'}
PHASE_PREFIX=b'HUB_COOPERATIVE_LAUNCHER_PHASE '

def summarize_phase(raw):
    # Observe complete lines only; these labels never replace the independent arm proof.
    complete=raw.rpartition(b'\n')[0].splitlines()
    seen=[x[len(PHASE_PREFIX):] for x in complete if x.startswith(PHASE_PREFIX)]
    if not seen:
        return 'NONE'
    if seen[-1] in INSPECT_FAILURES and tuple(seen[:-1])==PHASES[:PHASES.index(b'DRIVER_READY')+1]:
        return seen[-1].decode('ascii')
    if tuple(seen)!=PHASES[:len(seen)]:
        return 'AMBIGUOUS'
    return seen[-1].decode('ascii')

def drive_terminal(master, review_deadline, deadline, *, on_phase=None, on_launch):
    raw=bytearray()
    try:
        return _drive_terminal(master,review_deadline,deadline,raw,on_launch)
    finally:
        if on_phase is not None:
            on_phase(summarize_phase(bytes(raw)))

def _drive_terminal(master,review_deadline,deadline,raw,on_launch):
    now=time.monotonic()
    if not os.isatty(master) or not now < review_deadline < deadline <= now+70:
        raise ValueError('invalid private terminal or deadline')
    confirmed=False
    launched=False
    while True:
        limit=deadline if launched else review_deadline
        if not select.select([master],[],[],max(0,limit-time.monotonic()))[0] or time.monotonic()>=limit:
            raise ValueError('guest terminal deadline reached' if launched else 'guest review deadline reached')
        try:
            chunk=os.read(master,min(4096,CAP+1-len(raw)))
        except OSError as exc:
            if exc.errno != errno.EIO:
                raise
            chunk=b''
        if not chunk:
            if not launched:
                raise ValueError('guest terminal ended before launch')
            if summarize_phase(bytes(raw))!=FINAL_PHASE:
                raise ValueError('guest terminal ended before arm acknowledgement')
            return bytes(raw)
        raw.extend(chunk)
        if len(raw)>CAP:
            raise ValueError('private terminal output exceeds bound')
        if raw.count(PROMPT)>1 or raw.count(DETAIL)>1:
            raise ValueError('duplicate review')
        phase=summarize_phase(bytes(raw))
        if phase=='AMBIGUOUS':
            raise ValueError('guest launch phases out of order')
        if not launched and phase in AFTER_LAUNCH:
            if not confirmed:
                raise ValueError('guest launched before terminal confirmation')
            launched=True
            on_launch(time.monotonic())
        if not confirmed and PROMPT in raw:
            panel=(DETAIL+b'\r\n'+PROMPT)
            if phase!='PROMPT_ENTERED' or not raw.endswith(panel):
                raise ValueError('unexpected guest operation')
            if os.write(master,b'apply no-menu\n')!=14:
                raise ValueError('short private terminal response')
            confirmed=True
