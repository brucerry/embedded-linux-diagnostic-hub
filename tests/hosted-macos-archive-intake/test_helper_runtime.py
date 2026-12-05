import unittest
from pathlib import Path
from first_open import observe_helper_phase
a=Path("/from-archive/Diagnostic Hub.app"); b=Path("/live/Diagnostic Hub.app")
image=b/"Contents/MacOS/Diagnostic Hub"
birth="Fri Dec  5 07:30:01 2026"
row=birth+" "+str(image)
helper=b/"Contents/Frameworks/Diagnostic Hub Helper (Renderer).app/Contents/MacOS/Diagnostic Hub Helper (Renderer)"
rows={100:(1," ".join(birth.split()),str(image)),101:(100,"child",str(helper))}
class Cases(unittest.TestCase):
    def run_phase(self,**patch):
        return observe_helper_phase(a,b,image,100,row,**({"process":lambda _:row,
             "snapshot":lambda:rows,"digest":lambda *_:"same","delay":lambda _:None}|patch))
    def test_helpers_bound(self):
        r=self.run_phase()
        self.assertEqual(r["renderer"],"stable-owned-helper-observed")
        self.assertFalse(r["firstOpenQualified"])
        self.assertEqual(r["gpu"],"not-observed-in-two-censuses")
    def test_mismatched_helper_does_not_sample(self):
        r=self.run_phase(digest=lambda p,_:str(p),snapshot=lambda:self.fail("census not authorized"))
        self.assertEqual(r,{"status":"unavailable"})
    def test_identity_change(self):
        events=iter([row,"different"])
        r=self.run_phase(process=lambda _:next(events))
        self.assertEqual(r,{"status":"identity-changed"})
if __name__=="__main__":
    unittest.main()
