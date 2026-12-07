import json,unittest
from marker_shape import shape,archive_marker
from browser_intake import classify
from types import SimpleNamespace as N

class Shape(unittest.TestCase):
    def test_exact_schema_match(self):
        q=b'0083;12345;Google Chrome;12345678-9abc-def0-1234-56789abcdef0'
        self.assertEqual(shape(q),dict(encoding='ascii',fields=4,flags='matched',time='matched',agent='matched',event='matched'))
        self.assertEqual(classify(q,None,N())[0],'browser-marked')
    def test_empty_uuid_does_not_weaken_admission(self):
        q=b'0083;12345;Google Chrome;'
        self.assertEqual(shape(q)['event'],'empty')
        self.assertEqual(classify(q,None,N())[0],'unexpected')
    def test_agent_is_classified_without_disclosure(self):
        q=b'0083;12345;PRIVATE-AGENT;12345678-9abc-def0-1234-56789abcdef0'
        raw=json.dumps(shape(q));self.assertNotIn('PRIVATE-AGENT',raw);self.assertNotIn('12345',raw)
        self.assertEqual(shape(q)['agent'],'other')
        self.assertEqual(classify(q,None,N())[0],'unexpected')
    def test_shape_error_distinctions(self):
        self.assertEqual(shape(None),dict(encoding='absent'))
        self.assertEqual(shape(b'\xff'),dict(encoding='non-ascii'))
        self.assertEqual(shape(b'x'*1025),dict(encoding='invalid-bound'))
        self.assertEqual(shape(b'83;bad-time;Google Chrome')['event'],'missing')
        self.assertEqual(shape(b'1;2;3;4;5;6')['fields'],'five-or-more')

    def test_empty_uuid_is_limited_to_exact_recognized_shape(self):
        whole=b'0083;12345;Google Chrome;'
        self.assertEqual(archive_marker(whole,'unexpected'),'browser-marked-no-event')
        for value in (None,b'0083;12345;Google Chrome',b'0083;12345;Google Chrome;unknown',
                      b'0083;abc;Unknown Browser;',b'83;12345;Google Chrome;',b'0083;;Google Chrome;'):
            self.assertEqual(archive_marker(value,'unexpected'),'unexpected')
