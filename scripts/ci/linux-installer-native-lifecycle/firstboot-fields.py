"""Emit only the fixed first-boot witness vocab, not raw child data."""
import json,os,stat,sys
allowed={
 'phase': {'retained-unknown','launch','fresh-review','prompt'},
 'launch': {'GUARD_OR_HOST_UNCERTAIN','READBACK_RETAINED','CHILD_ERROR_RETAINED','CHILD_EXIT_RETAINED','CHILD_CLOSE_RETAINED','DEADLINE_RETAINED','PIPE_ERROR_RETAINED','PIPE_CLOSE_RETAINED','PIPE_BOUND_RETAINED','RESERVATION_UNAVAILABLE'},
 'pending': {'spawn','spawn-event','child-identity','setup-readback','initial-finalize','child-and-pipe-close','reservation-release','acquire','guard','initial-review','cancel-deadline'},
 'native': {'NATIVE_DEADLINE','NATIVE_IO_UNKNOWN','NATIVE_REFUSAL','NATIVE_REVIEW_CHANGED','NATIVE_DIRECTORY_IDENTITY','NATIVE_PAYLOAD_CHECKSUM','NATIVE_PARENT_CHANGED','NATIVE_SPACE','NATIVE_RELEASE_UNCERTAIN'},
 'guard': {'check-reservation','observe-native','activity-unknown','activity-inactive','activity-other-slot','review-changed','guard-passed'},
 'activity': {'process-count-bound','pid-disappeared','executable-unreadable','process-identity-changed','process-set-changed'},
 'child': {'identity-observed','spawn-observed'},
 'confirmed':{'yes','no'},
}
try:
 with os.fdopen(os.open(sys.argv[1],os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK),'rb') as f:
    meta=os.fstat(f.fileno())
    if not stat.S_ISREG(meta.st_mode) or meta.st_uid!=os.getuid() or meta.st_nlink!=1 or not 0<meta.st_size<=513:raise ValueError()
    j=json.loads(f.read(514))
 if set(j)!=set(allowed):raise ValueError()
 fields=[j[k] if type(j[k]) is str and j[k] in values else 'unobserved' for k,values in allowed.items()]
except (OSError,ValueError,TypeError,KeyError):
 fields=['unobserved']*len(allowed)
print('/'.join(fields))
