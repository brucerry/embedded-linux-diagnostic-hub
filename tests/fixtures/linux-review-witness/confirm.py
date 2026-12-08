"""Strict parser for the test controller of the isolated frozen installer."""
import re

PROMPT=b'Type "apply menu" or "apply no-menu" to apply this operation; Enter/cancel leaves everything unchanged: '
HOLD=b'Linux setup stopped with retained unresolved ownership.'
DONE=b'Linux setup operation completed; previous transaction artifacts remain retained.'
MAX_CAPTURE=32*1024

class Confirmation:
    def __init__(self):
        self._buf=b''
        self.sent=False
        self.held=False
        self.complete=False
    def observe(self,data,dest_absent):
        if type(data) is not bytes or len(self._buf)+len(data)>MAX_CAPTURE:
            raise ValueError('terminal evidence bound')
        self._buf+=data
        buf=self._buf.replace(b'\r\n',b'\n')
        if HOLD in buf:
            self.held=True
            return None
        if DONE in buf:
            if not self.sent:
                raise ValueError('completion without confirmation')
            self.complete=True
        if self.sent: return None
        if PROMPT not in buf: return None
        prefix=(b'\nDiagnostic Hub Linux setup\nOperation: install\nApplication: /home/tester/installed\n'
                b'Candidate version: 0.6.0\nInstalled version: none\n'
                b'Settings/reports: /home/tester/config/DiagnosticHub/profiles/')
        tail=b'\nPrevious payloads are retained. No Finalize or removal is performed.\n'+PROMPT
        expected=(re.escape(prefix)+br'[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}'+re.escape(tail))
        if not dest_absent or re.fullmatch(expected,buf) is None:
            raise ValueError('exact, new frozen installation prompt required')
        self.sent=True
        return b'apply no-menu\n'
    def verdict(self, exit_code, verified_payloads, retired):
        return bool(self.sent and not self.held and self.complete and exit_code==0 and
                    verified_payloads==81 and retired is True)
