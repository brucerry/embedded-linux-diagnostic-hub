"""Match one terminal receipt against the separate operating-system witness."""
import re
PREFIX=b'HUB_GUEST_QUIT_V1 '
ROW=re.compile(rb'HUB_GUEST_QUIT_V1 ([a-f0-9]{32}) ([1-9][0-9]{0,9}) ([1-9][0-9]{0,19}) ([1-9][0-9]{0,19}) APP_PROTOCOL_ACCEPTED')
def join_receipt(raw, challenge, independent):
    if type(raw) is not bytes or len(raw)>65536:
        raise ValueError('terminal receipt bounds')
    lines=[line for line in raw.splitlines() if PREFIX.rstrip() in line]
    row=ROW.fullmatch(lines[0]) if len(lines)==1 else None
    if (not row or not re.fullmatch('[a-f0-9]{32}',challenge) or
            row[1]!=challenge.encode('ascii') or int(row[2])!=independent.get('pid') or
            row[3].decode('ascii')!=independent.get('start') or
            independent.get('launcherExitStatus')!=0 or
            independent.get('releaseQualified') is not False):
        raise ValueError('terminal receipt identity differs')
    eof=int(row[4])
    retired=int(independent['retirementTick'])
    clear=int(independent['cohortClearTick'])
    # EOF and pidfd callbacks can be dispatched in either order; both must precede final clearing.
    if min(eof,retired)<=0 or max(eof,retired)>=clear:
        raise ValueError('terminal receipt timing differs')
    return {'appProtocolAccepted':True,'peerEOFObserved':True,'pidfdRetirementObserved':True,
            'releaseQualified':False,'memoryQualified':False}
