import unittest
from collect_archive import parse_selection,SOURCE,TREE
class Admission(unittest.TestCase):
    def test_pin(self):
        good=dict(source=SOURCE,tree=TREE,run="123",attempt="1",architecture="arm64",sha256="a"*64,size=127)
        self.assertEqual(parse_selection(good,"123","1"),good)
        for k,v in dict(source="a"*40,tree="b"*40,run="124",attempt="2",architecture="x64",
                        sha256="not-a-hash",size=True,new_field="no").items():
            with self.subTest(k=k),self.assertRaises(ValueError):parse_selection(good|{k:v},"123","1")
