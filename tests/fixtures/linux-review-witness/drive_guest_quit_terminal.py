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

def drive_terminal(master, deadline):
    if not os.isatty(master) or not 0 < deadline-time.monotonic() <= 70:
        raise ValueError('invalid private terminal or deadline')
    raw=bytearray()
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
