import io,os,stat,tempfile,time,unittest,zipfile
from pathlib import Path
from collect_archive import expansion_state,archived_root_mode,observe_root_anchor,extra_entry_counts,archive_member_counts,extra_entry_classes
from archive_expansion import APP,ZIP
class ExpansionState(unittest.TestCase):
    def setUp(self):
        t=tempfile.TemporaryDirectory();self.addCleanup(t.cleanup)
        self.d=Path(t.name).resolve()
        self.a=self.d/ZIP;self.a.touch()
        self.b=self.d/APP;self.b.mkdir(mode=0o755);self.b.chmod(0o755)
        self.start=self.b.lstat()
    def state(self,based=None):
        return expansion_state(self.b,based or self.start,self.d,self.a)
    def test_expected_stable_state(self):
        self.assertEqual(self.state(),'stable')
    def test_extra_is_distinct_and_can_settle(self):
        extra=self.d/'inert-fixture'
        extra.touch()
        self.assertEqual(self.state(),'expanded-download-directory-extra')
        extra.unlink()
        self.assertEqual(self.state(),'stable')
    def test_changed_root_metadata_is_not_credited(self):
        os.utime(self.b,ns=(self.start.st_atime_ns,self.start.st_mtime_ns+10_000_000))
        self.assertEqual(self.state(),'expanded-root-metadata-moving')
        self.assertEqual(self.state(self.b.lstat()),'stable')
    def test_replaced_bundle_and_removed_zip_fail_closed(self):
        (self.d/APP).rename(self.d/'old')
        self.b.mkdir()
        with self.assertRaisesRegex(ValueError,'^expanded-bundle-replaced$'): self.state()
        self.a.unlink()
        with self.assertRaisesRegex(ValueError,'^expanded-files-missing$'): self.state(self.b.lstat())

    def test_safe_chmod_is_a_mutable_attribute_not_inode_replacement(self):
        self.b.chmod(0o700)
        self.assertEqual(self.state(),'expanded-root-mode-moving')
        self.assertEqual(self.state(self.b.lstat()),'stable')

    def test_unsafe_group_write_is_never_admitted(self):
        self.b.chmod(0o770)
        self.assertEqual(self.state(),'expanded-root-unsafe-mode')

    def test_archive_mode_compared_without_reading_payload(self):
        raw=io.BytesIO()
        root=zipfile.ZipInfo(APP+'/')
        root.create_system=3
        root.external_attr=(stat.S_IFDIR|0o775)<<16
        with zipfile.ZipFile(raw,'w') as z:z.writestr(root,b'')
        self.assertEqual(archived_root_mode(raw),'group-or-other-write')
        self.assertEqual(archived_root_mode(io.BytesIO(b'inert')),'not-readable')


    def test_transient_root_can_be_replaced_only_before_safe_admission(self):
        self.b.chmod(0o300)
        anchor,mode=observe_root_anchor(self.b,self.b.lstat(),None)
        self.assertIsNone(anchor)
        self.assertEqual(mode,'owner-read-or-search-missing')
        self.b.rename(self.d/'transient')
        self.b.mkdir(mode=0o755)
        anchor,mode=observe_root_anchor(self.b,self.b.lstat(),anchor)
        self.assertIsNotNone(anchor)
        self.assertEqual(mode,'safe')
        self.b.rename(self.d/'admitted')
        self.b.mkdir(mode=0o755)
        with self.assertRaisesRegex(ValueError,'^expanded-bundle-replaced$'):
            observe_root_anchor(self.b,self.b.lstat(),anchor)

    def test_symlink_is_never_admitted_even_before_pinning(self):
        self.b.rename(self.d/'actual')
        self.b.symlink_to(self.d/'actual',target_is_directory=True)
        with self.assertRaisesRegex(ValueError,'^expanded-bundle-path$'):
            observe_root_anchor(self.b,self.b.lstat(),None)


    def test_side_entry_observation_only_returns_type_counts(self):
        (self.d/'custom-hidden-name').touch()
        (self.d/'custom-scratch-directory').mkdir()
        (self.d/'not-followed').symlink_to(self.d/'unavailable-target')
        counts=extra_entry_counts(self.d,self.a,self.b)
        self.assertEqual(counts,dict(directory=1,regular=1,symlink=1,other=0,disappeared=0))
        self.assertNotIn('custom',str(counts))
        self.assertEqual(self.state(),'expanded-download-directory-extra')


    def test_archive_metadata_categories_do_not_echo_paths(self):
        raw=io.BytesIO()
        with zipfile.ZipFile(raw,'w') as z:
            for name in (APP+'/Contents/test','__MACOSX/._test','.DS_Store','__MACOSX-not-metadata/private'):
                z.writestr(name,b'')
        self.assertEqual(archive_member_counts(raw),dict(app=1,**{
            'resource-metadata':1,'finder-metadata':1,'unexpected':1}))

    def test_finder_name_does_not_waive_strict_final_shape(self):
        (self.d/'.DS_Store').touch()
        (self.d/'__MACOSX').symlink_to(self.d/'missing')
        self.assertEqual(extra_entry_classes(self.d,self.a,self.b),{
            'finder-metadata:regular':1,'resource-metadata:symlink':1})
        self.assertEqual(self.state(),'expanded-download-directory-extra')


    def test_only_verified_finder_metadata_may_coexist_with_zip_and_app(self):
        f=self.d/'.DS_Store'
        f.write_bytes(bytes.fromhex('0000000142756431')+bytes(32))
        f.chmod(0o600)
        probe=lambda: expansion_state(self.b,self.start,self.d,self.a,allow_finder_sidecar=True)
        self.assertEqual(probe(),'stable')
        self.assertEqual(self.state(),'expanded-download-directory-extra')
        f.chmod(0o700)
        self.assertEqual(probe(),'expanded-download-directory-extra')
        f.chmod(0o600)
        (self.d/'extra-ordinary-file').touch()
        self.assertEqual(probe(),'expanded-download-directory-extra')
        (self.d/'extra-ordinary-file').unlink()
        f.write_bytes(b'bad header'+bytes(32))
        self.assertEqual(probe(),'expanded-download-directory-extra')
        f.unlink()
        f.symlink_to(self.a)
        self.assertEqual(probe(),'expanded-download-directory-extra')
