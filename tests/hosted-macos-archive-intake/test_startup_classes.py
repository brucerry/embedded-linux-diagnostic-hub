import unittest
from sample_stage import classify

class StartupClasses(unittest.TestCase):
    def test_unlabelled_frames_are_only_fixed_families(self):
        body=b"""Call graph:
    3 Thread_123
    + 3 ElectronMain (in private-bundle)
    + 2 node::Start (in private-framework)
    2 Thread_456
    + 2 mach_msg2_trap (in private-lib)
    + 1 privateFunction (in private-file)
Binary Images:
    + 2 _NSApplicationMain (in poison-tail)
"""
        self.assertEqual(classify(body),{"status":"main-thread-label-not-observed",
            "unattributedClasses":["electron","node","wait"]})

    def test_labelled_main_does_not_inherit_background_frames(self):
        body=b"""Call graph:
    3 Thread_123 DispatchQueue_1: com.apple.main-thread
    + 3 ElectronMain (in private-bundle)
    2 Thread_456
    + 2 node::Start (in private-framework)
"""
        self.assertEqual(classify(body),{"status":"main-thread-sample","classes":["electron"]})

    def test_heading_without_symbols_remains_unattributed(self):
        self.assertEqual(classify(b'Call graph:\n  3 Thread_123\n'),
                         {"status":"main-thread-label-not-observed"})
