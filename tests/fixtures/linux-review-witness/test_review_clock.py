import os,sys,unittest
from unittest.mock import patch
import run_cooperative_terminal as terminal

CHALLENGE='0123456789abcdef'*2
CHILD=r"""
import os,socket,subprocess,sys,time
from drive_guest_quit_terminal import DETAIL,PHASE_PREFIX,PHASES,PROMPT
mode=sys.argv[1]
out=sys.stdout.buffer
def phases(labels):
    out.write(b''.join(PHASE_PREFIX+p+b'\n' for p in labels))
    out.flush()
phases(PHASES[:5])
if mode=='eof': sys.exit(7)
if mode=='missing':
    time.sleep(1)
    sys.exit(8)
if mode=='delayed': time.sleep(5.2)
if mode=='reordered':
    phases(PHASES[7:])
    sys.exit(8)
phases(PHASES[5:7])
out.write(DETAIL+b'\n'+PROMPT)
out.flush()
assert sys.stdin.buffer.readline()==b'apply no-menu\n'
phases(PHASES[7:8])
if mode=='fresh-delayed': time.sleep(.65)
phases(PHASES[8:9])
if mode=='startup-stalled': time.sleep(1)
if mode in ('guard-stalled','offer-stalled','reply-stalled'):
    stop={'guard-stalled':b'CHILD_IDENTITY_VERIFIED','offer-stalled':b'POST_SPAWN_GUARD_VERIFIED',
          'reply-stalled':b'READBACK_CHALLENGE_QUEUED'}[mode]
    phases(PHASES[9:PHASES.index(stop)+1])
    time.sleep(1)
phases(PHASES[9:-1])
if mode=='no-arm': sys.exit(0)
if mode=='late':
    time.sleep(5.2)
    sys.exit(8)
child=subprocess.Popen([sys.executable,'-c','import sys; sys.stdin.buffer.read(1)'],stdin=subprocess.PIPE)
try:
    start=open('/proc/%d/stat'%child.pid).read().rsplit(')',1)[1].split()[19]
    c=os.environ['HUB_TEST_ARM_CHALLENGE']
    with socket.socket(fileno=6) as sock:
        sock.sendall(f'ARM {c} {child.pid} {start}\n'.encode())
        assert sock.recv(32)==b'ARMED\n'
    if mode!='missing-ack-marker': phases(PHASES[-1:])
    child.communicate(b'x',timeout=2)
    print(f'HUB_GUEST_QUIT_V1 {c} {child.pid} {start} {time.monotonic_ns()} APP_PROTOCOL_ACCEPTED')
    if mode=='duplicate': phases(PHASES[-1:])
finally:
    if child.poll() is None:
        child.kill(); child.wait()
"""
class Clock(unittest.TestCase):
    def run_child(self,mode,window=16):
        with patch.object(terminal,'REVIEW_WINDOW',window):
            return terminal.run_cooperative_terminal([sys.executable,'-B','-c',CHILD,mode],CHALLENGE,os.getuid())
    def test_delayed(self):
        proof=self.run_child('delayed')
        self.assertTrue(proof['pidfdRetirementObserved'])
        self.assertFalse(proof['releaseQualified'])
    def test_no_review(self):
        with self.assertRaisesRegex(ValueError,'^guest review deadline reached$'): self.run_child('missing',.4)
    def test_early_eof(self):
        with self.assertRaisesRegex(ValueError,'^guest terminal ended before launch$'): self.run_child('eof')
    def test_no_arm(self):
        with self.assertRaisesRegex(ValueError,'^arm request missing$'): self.run_child('no-arm')
    def test_late_arm(self):
        with self.assertRaisesRegex(ValueError,'^launch identity not observed$'): self.run_child('late')
    def test_reordered(self):
        with self.assertRaisesRegex(ValueError,'^guest launch phases out of order$'): self.run_child('reordered')
    def test_duplicate(self):
        with self.assertRaisesRegex(ValueError,'^guest launch phases out of order$'): self.run_child('duplicate')

    def test_confirmation_gives_fresh_review_its_own_window(self):
        self.assertTrue(self.run_child('fresh-delayed',.4)['pidfdRetirementObserved'])
    def test_startup_progress_cannot_extend_startup_window(self):
        with patch.object(terminal,'STARTUP_WINDOW',.35):
            with self.assertRaisesRegex(ValueError,'^guest startup witness deadline reached$'):
                self.run_child('startup-stalled',.45)
    def test_missing_terminal_ack_marker(self):
        with self.assertRaisesRegex(ValueError,'^guest terminal ended before arm acknowledgement$'):
            self.run_child('missing-ack-marker')

    def test_preparation_offer_and_reply_stalls_remain_distinct(self):
        from contextlib import redirect_stdout
        from io import StringIO
        for mode, phase in [('guard-stalled','CHILD_IDENTITY_VERIFIED'),
                            ('offer-stalled','POST_SPAWN_GUARD_VERIFIED'),
                            ('reply-stalled','READBACK_CHALLENGE_QUEUED')]:
            with self.subTest(mode=mode), patch.object(terminal,'STARTUP_WINDOW',.30):
                output=StringIO()
                with redirect_stdout(output), self.assertRaisesRegex(ValueError,'^guest startup witness deadline reached$'):
                    self.run_child(mode,.6)
                self.assertIn('HUB_COOPERATIVE_LAUNCHER_LAST '+phase+'\n',output.getvalue())

class Console(unittest.TestCase):
    def test_partial_or_duplicate_terminal_phases_never_qualify(self):
        from boot_console import LAUNCH_MARKERS as MARKERS, milestone_state, verify

        def report(stage, extra=()):
            rows=list(MARKERS)
            rows.insert(rows.index(b"HUB_COOPERATIVE_PROFILE_DISPATCH")+1,
                        b"HUB_COOPERATIVE_LOADER NO_BUNDLED_LIBS")
            rows.insert(rows.index(b"HUB_COOPERATIVE_GUEST_DIAGNOSTIC_ONLY"),
                        b"HUB_COOPERATIVE_LAUNCHER_LAST "+stage)
            return b"\n".join(rows+list(extra))+b"\n"

        self.assertEqual(verify(0,report(b"ARM_ACKNOWLEDGED"),calibration=False),len(MARKERS))
        for stage in (b"LAUNCH_ENTERED",b"ARM_FRAME_QUEUED",b"FAKE"):
            self.assertFalse(milestone_state(report(stage),calibration=False)["valid"])
        for row in (b"HUB_COOPERATIVE_LAUNCHER_LAST ARM_ACKNOWLEDGED",
                    b"HUB_COOPERATIVE_DIAGNOSTIC_STOP_BODY"):
            self.assertFalse(milestone_state(report(b"ARM_ACKNOWLEDGED",(row,)),calibration=False)["valid"])

class TimingOnly(unittest.TestCase):
    def test_calibration_preserves_both_exact_checks_and_bounds(self):
        from cooperative_packaged_guest import inventory_timing
        calls=[]
        def verify(root, raw, uid):
            calls.append((root, raw, uid))
            return 81
        clock=iter((1, 1_000_001, 2_000_001, 4_000_002)).__next__
        self.assertEqual(inventory_timing(('installed','source'),b'descriptor',1000,verify=verify,clock=clock),(1,3))
        self.assertEqual(calls,[('installed',b'descriptor',1000),('source',b'descriptor',1000)])
        with self.assertRaisesRegex(ValueError,'inventory calibration identity'):
            inventory_timing(('installed','source'),b'descriptor',1000,verify=lambda *_:80)
        clock=iter((0,60_000_000_001)).__next__
        with self.assertRaisesRegex(ValueError,'inventory calibration duration'):
            inventory_timing(('installed','source'),b'descriptor',1000,verify=verify,clock=clock)

    def test_timing_console_cannot_pass_as_app_startup(self):
        from boot_console import CALIBRATION_MARKER, MARKERS, milestone_state, verify
        def serial(line, extra=()):
            rows=list(MARKERS)
            i=rows.index(CALIBRATION_MARKER)
            return b'\n'.join(rows[:i]+[line,*extra]+rows[i:])+b'\n'
        good=b'HUB_COOPERATIVE_INVENTORY_TIMING 5100 4900'
        self.assertEqual(verify(0,serial(good)),len(MARKERS))
        self.assertEqual(milestone_state(serial(good))['inventoryMs'],(5100,4900))
        self.assertFalse(milestone_state(serial(good),calibration=False)['valid'])
        for line in (b'HUB_COOPERATIVE_INVENTORY_TIMING 60001 10',
                     b'HUB_COOPERATIVE_INVENTORY_TIMING 00001 1',
                     b'HUB_COOPERATIVE_INVENTORY_TIMING nope 1'):
            self.assertFalse(milestone_state(serial(line))['valid'])
        self.assertFalse(milestone_state(serial(good,(good,)))['valid'])
        self.assertFalse(milestone_state(serial(good,(b'HUB_COOPERATIVE_LAUNCHER_LAST ARM_ACKNOWLEDGED',)))['valid'])
