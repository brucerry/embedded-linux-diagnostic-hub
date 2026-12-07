import unittest
from pathlib import Path
from first_open import native_main_sample

class NativeMainSample(unittest.TestCase):
    def check(self, values, hashes, before, after):
        calls=[]
        image=Path("/private/test/Diagnostic Hub")
        def probe(witness,*args,timeout):
            self.assertEqual(args,("--verify-runtime","200","12345",str(image)))
            self.assertEqual(timeout,4)
            return {"outcome":values.pop(0)}
        def hasher(path,bound):
            self.assertEqual((path,bound),(image,134217728))
            return hashes.pop(0)
        def sampler(pid, label, folder, *, identity, read_gate):
            self.assertEqual(identity(pid+1),None)
            a=identity(pid)==label
            self.assertEqual(a,before)
            if a: calls.append(identity(pid)==label)
            return {"observed":calls==[True]}
        observed=native_main_sample(Path("/private/test/witness"),200,12345,image,"correct",image.parent,
            lambda:"assessments enabled",probe=probe,hash_file=hasher,sampler=sampler)
        self.assertEqual(observed,{"observed":after})
    def test_exact_identity(self):
        self.check(["runtime-identity-matched"]*2,["correct"]*2,True,True)
    def test_exit_or_reuse(self):
        self.check(["runtime-identity-matched","runtime-identity-unverified"],["correct"],True,False)
    def test_before_and_after_digest(self):
        self.check(["runtime-identity-matched"],["wrong"],False,False)
        self.check(["runtime-identity-matched"]*2,["correct","wrong"],True,False)
