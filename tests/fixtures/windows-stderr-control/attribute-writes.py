"""Fail-closed reducer for a short synthetic Windows ETW control."""
import datetime as dt
from pathlib import Path
import json
import re
import sys
import xml.etree.ElementTree as ET

PROVIDER = 'edd08927-9cc4-4e65-b970-c2560fb5c289'
NS = '{http://schemas.microsoft.com/win/2004/08/events/event}'
ROLES = {'first':37,'second':61,'decoy':79}
MAX = 96*1024**2

class Unverified(Exception):
    pass

def require(ok, code):
    if not ok:
        raise Unverified(code)

def number(s):
    t=(s or '').strip().lower()
    if not re.fullmatch(r'(?:0x[0-9a-f]+|[0-9]+)',t):
        raise Unverified('invalid_numeric_metadata')
    return int(t,16 if t.startswith('0x') else 10)

def utc_ns(raw):
    t=dt.datetime.fromisoformat(raw.replace('Z','+00:00'))
    require(t.utcoffset()==dt.timedelta(0),'invalid_event_time')
    epoch=dt.datetime(1970,1,1,tzinfo=dt.timezone.utc)
    delta=t-epoch
    return ((delta.days*86400+delta.seconds)*1_000_000+delta.microseconds)*1000

def loss_known_zero(stats):
    fields=('eventsLost','logBuffersLost','realTimeBuffersLost','buffersWritten')
    require(type(stats) is dict and set(stats)=={'source',*fields} and stats['source']=='ControlTraceW-stop',
            'invalid_native_loss_receipt')
    require(all(type(stats[k]) is int and 0<=stats[k]<=0xffffffff for k in fields),
            'invalid_native_loss_receipt')
    require(all(stats[k]==0 for k in fields[:3]) and stats['buffersWritten']>0,'loss_not_verified_zero')

STAGES=('xmlEvent','supportedEventNamespace','providerMatch','hasExecution','hasUtcTime',
        'hasEventData','hasUserData','providerByName','looksLikeWrite','issuingThreadField','ioSizeField','fileObjectField',
        'matchesPidHeader','matchesIssuingThread','matchingThreadInWindow','joinedWrite','ordinaryFileWriteMatch','namedPipeWriteMatch','knownThreadBeforeWindow','knownThreadAfterWindow')
def bump(stats, name):
    if stats is not None:
        stats[name]=min(100_000,stats[name]+1)

def write_marker(system, ns):
    keyword=system.findtext(ns+'Keywords','')
    text=' '.join(system.findtext(ns+k,'') for k in ('Keywords','Task','Opcode','EventID'))
    if system.findtext(ns+'EventID','').strip()=='16':
        return True  # Microsoft Kernel-File Write; caller first verifies provider GUID.
    return bool(re.search(r'\bwrite\b',text,re.I)) or (
        bool(re.fullmatch(r'0x[0-9a-f]+',keyword,re.I)) and (number(keyword)&0x200)!=0)

def evaluate(trace,stats,ground,counts=None):
    loss_known_zero(stats)
    require(set(ground['writers'])==set(ROLES),'wrong_ground_truth')
    start,end=ground['start_ns'],ground['end_ns']
    require(type(start) is int and type(end) is int and 0<end-start<15*10**9,'invalid_control_window')
    bythread={}
    pids=set()
    for role,row in ground['writers'].items():
        pid,thread,birth=(row[k] for k in ('pid','thread','birth'))
        require(all(type(n) is int and n>0 for n in (pid,thread,birth)) and row['size']==ROLES[role],
                'invalid_writer_identity')
        require(pid not in pids and thread not in bythread,'duplicate_writer_identity')
        require((birth-116444736000000000)*100<=start,'invalid_writer_creation_time')
        pids.add(pid)
        bythread[thread]=(role,pid)
    named=ground.get('named')
    if named is not None:
        require(named['verified'] is True and named['bytes']==113 and
                0<named['start_ns']<named['end_ns']<=start and named['pid']>0 and
                named['pid'] not in pids and named['thread']>0 and named['thread'] not in bythread,
                'invalid_named_control')
    for row in ground['writers'].values():
        require(start<=row.get('start_ns',start)<row.get('end_ns',end)<=end,'invalid_writer_interval')
    ordinary=ground.get('ordinary')
    if ordinary is not None:
        require(ordinary['verified'] is True and ordinary['bytes']==4096 and
                0<ordinary['start_ns']<=ordinary['end_ns']<=start and
                ordinary['pid'] not in pids and ordinary['thread'] not in bythread,'invalid_ordinary_control')
    matched={role:[] for role in ROLES}
    require(0<trace.stat().st_size<=MAX,'trace_outside_bounds')
    depth=[]
    for action,event in ET.iterparse(trace,events=('start','end')):
        if action=='start':
            depth.append(event)
            continue
        if event.tag.rsplit('}',1)[-1]=='Event':
            bump(counts,'xmlEvent')
        if event.tag in (NS+'Event','Event'):
            bump(counts,'supportedEventNamespace')
            local=event.tag[:-5]
            system=event.find(local+'System')
            if system is not None:
                prov=system.find(local+'Provider')
                exe=system.find(local+'Execution')
                when=system.find(local+'TimeCreated')
                data=event.find(local+'EventData')
                provider_ok=prov is not None and prov.get('Guid','').strip('{}').lower()==PROVIDER
                if prov is not None and prov.get('Name','').casefold()=='microsoft-windows-kernel-file':
                    bump(counts,'providerByName')
                if provider_ok:
                    bump(counts,'providerMatch')
                    if exe is not None:
                        bump(counts,'hasExecution')
                        raw_pid=exe.get('ProcessID','').strip()
                        if re.fullmatch(r'(?:0x[0-9a-f]+|[0-9]+)',raw_pid,re.I) and number(raw_pid) in pids:
                            bump(counts,'matchesPidHeader')
                    if when is not None: bump(counts,'hasUtcTime')
                    if data is not None: bump(counts,'hasEventData')
                    if event.find(local+'UserData') is not None: bump(counts,'hasUserData')
                    if write_marker(system,local): bump(counts,'looksLikeWrite')
                if provider_ok and exe is not None and when is not None and data is not None:
                    fields={e.get('Name','').casefold():e.text for e in data if e.tag==local+'Data'}
                    # Manifest versions differ; allow only explicit issuing-thread fields,
                    # never substitute the dispatcher/header TID for one that was omitted.
                    candidates=('issuingthreadid','ttid','tthreadid')
                    if system.findtext(local+'EventID','').strip()=='16':
                        candidates=(*candidates,'threadid')  # Kernel-File Write manifest payload, not header.
                    threads=[fields[k] for k in candidates if k in fields]
                    raw_size=fields.get('iosize') or fields.get('transfersize')
                    raw_obj=fields.get('fileobject')
                    if len(threads)==1: bump(counts,'issuingThreadField')
                    if raw_size: bump(counts,'ioSizeField')
                    if raw_obj: bump(counts,'fileObjectField')
                    if len(threads)==1 and raw_size and raw_obj:
                        issuing=number(threads[0])
                        if (ordinary and issuing==ordinary['thread'] and number(exe.get('ProcessID'))==ordinary['pid']
                                and number(raw_size)==ordinary['bytes'] and number(raw_obj)>0 and write_marker(system,local)
                                and ordinary['start_ns']<=utc_ns(when.get('SystemTime',''))<=ordinary['end_ns']):
                            bump(counts,'ordinaryFileWriteMatch','namedPipeWriteMatch','knownThreadBeforeWindow','knownThreadAfterWindow')
                        if (named and issuing==named['thread'] and number(exe.get('ProcessID'))==named['pid']
                                and number(raw_size)==named['bytes'] and number(raw_obj)>0 and write_marker(system,local)
                                and named['start_ns']<=utc_ns(when.get('SystemTime',''))<=named['end_ns']):
                            bump(counts,'namedPipeWriteMatch')
                        if issuing in bythread:
                            bump(counts,'matchesIssuingThread')
                            role,pid=bythread[issuing]
                            timestamp=utc_ns(when.get('SystemTime',''))
                            window=ground['writers'][role]
                            begin,finish=window.get('start_ns',start),window.get('end_ns',end)
                            if timestamp<begin: bump(counts,'knownThreadBeforeWindow')
                            elif timestamp>finish: bump(counts,'knownThreadAfterWindow')
                            if begin<=timestamp<=finish:
                                bump(counts,'matchingThreadInWindow')
                                obj,size=number(raw_obj),number(raw_size)
                                # Accept only a corroborated PID and an explicitly identified Write keyword.
                                if write_marker(system,local):
                                    require(number(exe.get('ProcessID'))==pid and obj>0 and size>0,'ambiguous_writer')
                                    matched[role].append((obj,size))
                                    bump(counts,'joinedWrite')
            if len(depth)>1: depth[-2].remove(event)
        depth.pop()
    require(all(len(matched[k])==1 and matched[k][0][1]==v for k,v in ROLES.items()),'missing_or_extra_writer_event')
    obj={k:v[0][0] for k,v in matched.items()}
    require(obj['first']==obj['second']!=obj['decoy'],'pipe_identity_not_distinct')
    return dict(kind='synthetic-etw-control',writerAttribution='verified',writers=2,decoys=1,
        lossObservedZero=True,payloadRead=False,productTraced=False,releaseAcceptance=False)

if __name__=='__main__':
    counts=dict.fromkeys(STAGES,0)
    try:
        trace,stats,truth=map(Path,sys.argv[1:])
        require(stats.stat().st_size<=4096 and truth.stat().st_size<=4096,'metadata_outside_bounds')
        result=evaluate(trace,json.loads(stats.read_text(encoding='utf-8')),json.loads(truth.read_text(encoding='ascii')),counts)
        print(json.dumps(result))
    except Unverified as e:
        print(json.dumps(dict(kind='synthetic-etw-control',writerAttribution='unverified',reason=str(e),stageCounts=counts)))
        raise SystemExit(3)
    except (OSError,ValueError,TypeError,KeyError,ET.ParseError):
        print(json.dumps(dict(kind='synthetic-etw-control',writerAttribution='unverified',reason='invalid_trace_metadata',stageCounts=counts)))
        raise SystemExit(3)
