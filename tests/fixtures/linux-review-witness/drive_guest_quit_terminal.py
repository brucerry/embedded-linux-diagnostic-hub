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
        b'CHILD_SPAWNED',b'CHILD_IDENTITY_VERIFIED',b'POST_SPAWN_GUARD_VERIFIED',
        b'READBACK_CHALLENGE_QUEUED',b'READBACK_REPLY_VERIFIED',b'STARTUP_READBACK_VERIFIED',b'QUIT_GUARDS_PASSED',b'ARM_ENDPOINT_VERIFIED',
        b'ARM_FRAME_QUEUED',b'ARM_ACKNOWLEDGED')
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

def drive_terminal(master, started, windows, tail, *, on_phase=None, on_arm):
    raw=bytearray()
    try:
        return _drive_terminal(master,started,windows,tail,raw,on_arm)
    finally:
        if on_phase is not None:
            on_phase(summarize_phase(bytes(raw)))

def _drive_terminal(master,started,windows,tail,raw,on_arm):
    prepare,fresh,startup=windows
    outer=started+prepare+fresh+startup+tail
    now=time.monotonic()
    if not os.isatty(master) or not (0 <= now-started < prepare and 0 < outer-now <= 70):
        raise ValueError('invalid private terminal or deadline')
    confirmed=False
    step=0
    limit=started+prepare
    reasons=('guest review deadline reached','guest fresh review deadline reached',
             'guest startup witness deadline reached','guest terminal deadline reached')
    gates=('REVIEW_CONFIRMED','LAUNCH_ENTERED','ARM_FRAME_QUEUED')
    phase_order=tuple(p.decode('ascii') for p in PHASES)
    while True:
        if not select.select([master],[],[],max(0,limit-time.monotonic()))[0] or time.monotonic()>=limit:
            raise ValueError(reasons[step])
        try:
            chunk=os.read(master,min(4096,CAP+1-len(raw)))
        except OSError as exc:
            if exc.errno != errno.EIO:
                raise
            chunk=b''
        if not chunk:
            if step<2:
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
        if phase in phase_order:
            at=time.monotonic()
            while step<3 and phase_order.index(phase)>=phase_order.index(gates[step]):
                if not confirmed:
                    raise ValueError('guest launched before terminal confirmation')
                if at>=limit:
                    raise ValueError(reasons[step])
                step+=1
                if step==1:
                    limit=min(at+fresh,started+prepare+fresh)
                elif step==2:
                    limit=min(at+startup,started+prepare+fresh+startup)
                else:
                    limit=min(at+tail,outer)
                    on_arm(at)
        if not confirmed and PROMPT in raw:
            panel=(DETAIL+b'\r\n'+PROMPT)
            if phase!='PROMPT_ENTERED' or not raw.endswith(panel):
                raise ValueError('unexpected guest operation')
            if os.write(master,b'apply no-menu\n')!=14:
                raise ValueError('short private terminal response')
            confirmed=True
