from copy import deepcopy
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase, main, mock
import json
import check_bound_runtime as wrapper
from bind import EXE, NAMES, FILES_FOR_IMAGE, STDLIB_FOR_IMAGE

class TestWrapper(TestCase):
    def test_local_files_and_refusals(self):
        with TemporaryDirectory() as d:
            root = Path(d)
            source = root / "payload"
            source.write_bytes(b"fixture")
            mark = root / "manifest.json"
            receipt = {'executable':EXE,'executableSha256':sha256(b'fixture').hexdigest(),
                       'version':'3.13.5','socketpair':True,'modules':{n:{'kind':'builtin'} for n in NAMES}}
            shared = dict(path=str(source),bytes=7,sha256=receipt['executableSha256'])
            inventory = {'schemaVersion':1,'files':{p:dict(shared) for p in FILES_FOR_IMAGE+STDLIB_FOR_IMAGE}}
            def write(m): mark.write_text(json.dumps(m))
            with mock.patch.object(wrapper,'observe',return_value=receipt), mock.patch.object(wrapper,'make',side_effect=lambda *args: json.loads(mark.read_text())):
                write(inventory)
                self.assertEqual(wrapper.run(mark, mark),15)
                source.write_bytes(b'changed')
                with self.assertRaisesRegex(ValueError,'digest drift'): wrapper.run(mark, mark)
                source.write_bytes(b'fixture')
                changed=deepcopy(inventory)
                del changed['files']['usr/bin/Xvfb']
                write(changed)
                with self.assertRaisesRegex(ValueError,'missing required'): wrapper.run(mark, mark)
                write(inventory)
                links=root/'linked.json'
                links.symlink_to(mark)
                with self.assertRaisesRegex(ValueError,'unsafe runtime manifest'): wrapper.run(links, mark)
                with mock.patch.object(wrapper,'make',return_value={}):
                    with self.assertRaisesRegex(ValueError,'recollection mismatch'): wrapper.run(mark, mark)
                receipt['executableSha256']='0'*64
                with self.assertRaisesRegex(ValueError,'wrong interpreter'): wrapper.run(mark, mark)

if __name__=='__main__': main()
