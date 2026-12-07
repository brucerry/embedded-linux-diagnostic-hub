from unittest import TestCase
from venue26 import parse
class RunnerBinding(TestCase):
 def test_good(self):
    self.assertEqual(parse("26.7.2","158.0.8127.88","158.0.8127.88","25G332")["osVersion"],"26.7.2")
 def test_boundaries(self):
    for bad in [("15.7","158.0.8127.88","158.0.8127.88","25G332"),
       ("27.0.1","158.0.8127.88","158.0.8127.88","25G332"),
       ("26.7.2","158.0.8127.88","158.0.8127.89","25G332"),
       ("26.7.2","x","x","25G332"),
       ("26.7.2","158.0.8127.88","158.0.8127.88","25G33\n::bad")]:
       with self.assertRaises(ValueError):parse(*bad)
