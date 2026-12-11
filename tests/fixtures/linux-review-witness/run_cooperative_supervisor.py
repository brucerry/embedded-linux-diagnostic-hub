"""Private guest witness only; terminal driving and product receipts are separate."""
import os
import socket
from subprocess import TimeoutExpired
import time
from arm_guest_pidfd import retirement_time
from guest_arm_exchange import arm_exchange
from quit_guest_cohort import identities, wait_for_baseline
from start_guest_arm_launcher import start_launcher

def prearm_exit(launcher):
    try:
        status=launcher.wait(timeout=0.25)
    except TimeoutExpired:
        return 'RUNNING'
    if status==0:
        return 'EXIT_ZERO'
    if status<0:
        return 'SIGNAL'
    return 'EXIT_NONZERO'

WITNESS_WINDOW=4.9

def observe_launch(argv, terminal, challenge, guest_uid, *, on_started, await_review):
    if type(guest_uid) is not int or guest_uid <= 0 or (os.getuid(),os.geteuid()) != (guest_uid,guest_uid):
        raise ValueError('dedicated guest UID required')
    if not os.isatty(terminal):
        raise ValueError('private terminal required')
    baseline=frozenset(identities())
    monitor, endpoint=socket.socketpair()
    with monitor,endpoint:
        monitor.setblocking(False)
        launcher=start_launcher(argv,endpoint,challenge,stdin=terminal,stdout=terminal,stderr=terminal,controlling_tty=True)
        endpoint.close()
        try:
            on_started()
            launch_at=await_review()
            with arm_exchange(monitor,launcher.pid,challenge,launch_at+WITNESS_WINDOW,require_uid=guest_uid) as (pid,start,fd):
                if (pid,start) in baseline:
                    raise ValueError('process existed before test launch')
                retired=retirement_time(fd,time.monotonic()+WITNESS_WINDOW)
            if launcher.wait(timeout=WITNESS_WINDOW)!=0:
                raise ValueError('guest launcher failed')
            stable=wait_for_baseline(baseline,time.monotonic()+WITNESS_WINDOW)
            if int(stable)<=int(retired):
                raise ValueError('inconsistent process witness order')
            return {'pid':pid,'start':start,'retirementTick':retired,'cohortClearTick':stable,
                    'launcherExitStatus':0,'productExitStatusVerified':False,'releaseQualified':False}
        except ValueError as error:
            if error.args in (('arm request missing',),('arm request truncated',)):
                print('HUB_COOPERATIVE_PREARM_EXIT',prearm_exit(launcher),flush=True)
            raise
        finally:
            if launcher.poll() is None:
                launcher.kill()
                launcher.wait(timeout=2)
