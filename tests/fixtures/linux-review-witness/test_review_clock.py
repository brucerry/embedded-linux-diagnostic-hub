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
phases(PHASES[7:])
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
    child.communicate(b'x',timeout=2)
    print(f'HUB_GUEST_QUIT_V1 {c} {child.pid} {start} {time.monotonic_ns()} APP_PROTOCOL_ACCEPTED')
    if mode=='duplicate': phases(PHASES[8:])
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
