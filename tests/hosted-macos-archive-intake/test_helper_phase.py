import unittest
from pathlib import PurePosixPath as P
from helper_phase import project

b=P("/disposable/Diagnostic Hub.app")
root=("birth",str(b/"Contents/MacOS/Diagnostic Hub"))
r=b/"Contents/Frameworks/Renderer.app/Contents/MacOS/Renderer"
g=b/"Contents/Frameworks/GPU.app/Contents/MacOS/GPU"
def run(first,second,**kw):
    return project(first,second,**({"pid":101,"root":root,"bundle":b,"renderer":r,"gpu":g}|kw))
main={101:(1,*root)}
renderer={102:(101,"child",str(r))}
class Phase(unittest.TestCase):
    def test_stable(self):
        x=run(main|renderer,main|renderer)
        self.assertEqual(x["renderer"],"stable-owned-helper-observed")
        self.assertFalse(x["firstOpenQualified"])
        self.assertNotIn("/disposable",str(x))
    def test_reused_pid(self):
        x=run(main|renderer,main|{102:(101,"reused",str(r))})
        self.assertEqual(x["renderer"],"transient-or-identity-changed")
    def test_decoy(self):
        x=run(main|{102:(1,"decoy",str(r))},main)
        self.assertEqual(x["renderer"],"not-observed-in-two-censuses")
    def test_wrong_root(self):
        with self.assertRaisesRegex(ValueError,"root-not-stable"):
            run(main,{101:(1,"reused",root[1])})
    def test_outside(self):
        with self.assertRaisesRegex(ValueError,"role-path"):
            run(main,main,renderer=P("/outside"))
    def test_nested_gpu(self):
        rows=main|renderer|{103:(102,"gpu",str(g))}
        self.assertEqual(run(rows,rows)["gpu"],"stable-owned-helper-observed")
if __name__=="__main__":
    unittest.main()
