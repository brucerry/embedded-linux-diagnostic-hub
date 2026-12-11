"""Private PTY and independent process receipt combined in one guest supervisor."""
from concurrent.futures import ThreadPoolExecutor
import os
import pty
from queue import Empty, Queue
import time
from drive_guest_quit_terminal import drive_terminal
from parse_guest_quit_receipt import join_receipt
from run_cooperative_supervisor import WITNESS_WINDOW, observe_launch

REVIEW_WINDOW=16
FRESH_REVIEW_WINDOW=16
STARTUP_WINDOW=16
STARTUP_DIAGNOSTIC_SLACK=8
TERMINAL_TAIL=4*WITNESS_WINDOW+1

def run_cooperative_terminal(argv, challenge, guest_uid):
    master,slave=pty.openpty()
    future=None
    phases=[]
    timings=[]
    offsets=[]
    arm=Queue(maxsize=2)
    arm_deadline=None
    try:
        with ThreadPoolExecutor(max_workers=1) as pool:
            def start_terminal():
                nonlocal future,slave,arm_deadline
                os.close(slave)
                slave=None
                started=time.monotonic()
                windows=(REVIEW_WINDOW,FRESH_REVIEW_WINDOW,STARTUP_WINDOW)
                arm_deadline=started+sum(windows)
                def observe_terminal():
                    try:
                        return drive_terminal(master,started,windows,TERMINAL_TAIL,
                                              startup_slack=STARTUP_DIAGNOSTIC_SLACK,
                                              on_phase=phases.append,on_cost=timings.append,
                                              on_offsets=offsets.append,on_arm=arm.put_nowait)
                    except Exception as error:
                        arm.put_nowait(error)
                        raise
                future=pool.submit(observe_terminal)
            def await_arm():
                try:
                    result=arm.get(timeout=max(0,arm_deadline-time.monotonic()))
                except Empty:
                    raise ValueError('guest pre-arm absolute deadline reached') from None
                if isinstance(result,Exception):
                    raise result
                if result>=arm_deadline:
                    raise ValueError('guest pre-arm absolute deadline reached')
                return result
            independent=observe_launch(argv,slave,challenge,guest_uid,on_started=start_terminal,
                                       await_arm=await_arm)
            raw=future.result(timeout=3)
            return join_receipt(raw,challenge,independent)
    finally:
        if len(timings)==1:
            print('HUB_COOPERATIVE_GUARD_TIMES',*timings[0],flush=True)
        if len(offsets)==1:
            print('HUB_COOPERATIVE_STARTUP_OFFSETS',*offsets[0],flush=True)
        print('HUB_COOPERATIVE_LAUNCHER_LAST',phases[0] if len(phases)==1 else 'NONE',flush=True)
        if slave is not None:
            os.close(slave)
        os.close(master)
