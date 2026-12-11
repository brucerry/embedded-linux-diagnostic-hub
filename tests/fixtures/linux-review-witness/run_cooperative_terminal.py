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
TERMINAL_TAIL=4*WITNESS_WINDOW+1

def run_cooperative_terminal(argv, challenge, guest_uid):
    master,slave=pty.openpty()
    future=None
    phases=[]
    review=Queue(maxsize=2)
    review_deadline=None
    try:
        with ThreadPoolExecutor(max_workers=1) as pool:
            def start_terminal():
                nonlocal future,slave,review_deadline
                os.close(slave)
                slave=None
                review_deadline=time.monotonic()+REVIEW_WINDOW
                def observe_terminal():
                    try:
                        return drive_terminal(master,review_deadline,review_deadline+TERMINAL_TAIL,
                                              on_phase=phases.append,on_launch=review.put_nowait)
                    except Exception as error:
                        review.put_nowait(error)
                        raise
                future=pool.submit(observe_terminal)
            def await_review():
                try:
                    result=review.get(timeout=max(0,review_deadline-time.monotonic()))
                except Empty:
                    raise ValueError('guest review deadline reached') from None
                if isinstance(result,Exception):
                    raise result
                if result>=review_deadline:
                    raise ValueError('guest review deadline reached')
                return result
            independent=observe_launch(argv,slave,challenge,guest_uid,on_started=start_terminal,
                                       await_review=await_review)
            raw=future.result(timeout=3)
            return join_receipt(raw,challenge,independent)
    finally:
        print('HUB_COOPERATIVE_LAUNCHER_LAST',phases[0] if len(phases)==1 else 'NONE',flush=True)
        if slave is not None:
            os.close(slave)
        os.close(master)
