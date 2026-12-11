"""Private PTY and independent process receipt combined in one guest supervisor."""
from concurrent.futures import ThreadPoolExecutor
import os
import pty
import time
from drive_guest_quit_terminal import drive_terminal
from parse_guest_quit_receipt import join_receipt
from run_cooperative_supervisor import observe_launch

def run_cooperative_terminal(argv, challenge, guest_uid):
    master,slave=pty.openpty()
    future=None
    phases=[]
    try:
        with ThreadPoolExecutor(max_workers=1) as pool:
            def start_terminal():
                nonlocal future,slave
                os.close(slave)
                slave=None
                future=pool.submit(drive_terminal,master,time.monotonic()+16,on_phase=phases.append)
            independent=observe_launch(argv,slave,challenge,guest_uid,on_started=start_terminal)
            raw=future.result(timeout=3)
            return join_receipt(raw,challenge,independent)
    finally:
        print('HUB_COOPERATIVE_LAUNCHER_LAST',phases[0] if len(phases)==1 else 'NONE',flush=True)
        if slave is not None:
            os.close(slave)
        os.close(master)
