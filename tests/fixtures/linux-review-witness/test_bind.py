import copy, unittest
from bind import bind, EXE, ROOT, NAMES

class TestBinding(unittest.TestCase):
    def setUp(self):
        self.sha = 'b' * 64
        self.files = {EXE[1:]: {'bytes': 123, 'sha256': self.sha}}
        self.man = {'schemaVersion': 1,'files': self.files}
        self.rec = {'executable': EXE, 'executableSha256': self.sha, 'version':'3.13.5',
                    'socketpair':True, 'modules':{n:{'kind':'builtin'} for n in NAMES}}
    def test_builtin(self):
        self.assertEqual(bind(self.man,self.rec,set()),5)
    def test_dynamic(self):
        ext=ROOT+'_socket.cpython-313-x86_64-linux-gnu.so'
        self.files[ext[1:]]={'bytes':234,'sha256':self.sha}
        with self.assertRaisesRegex(ValueError,'conflicting'):
            bind(self.man,self.rec,set())
        self.rec['modules']['_socket']={'kind':'file','path':ext,'sha256':self.sha}
        with self.assertRaisesRegex(ValueError,'unverified extension'):
            bind(self.man,self.rec,set())
        self.assertEqual(bind(self.man,self.rec,{ext}),5)
        self.rec['modules']['_socket']['sha256']='a'*64
        with self.assertRaisesRegex(ValueError,'unverified extension'):
            bind(self.man,self.rec,{ext})
    def test_negative(self):
        for key,value in [('executable','/usr/local/bin/python'),('version','3.12.16'),
                          ('executableSha256','a'*64),('socketpair',1),('modules',{})]:
            r=copy.deepcopy(self.rec);r[key]=value
            with self.subTest(key=key), self.assertRaises(ValueError):bind(self.man,r,set())

if __name__ == '__main__': unittest.main()
