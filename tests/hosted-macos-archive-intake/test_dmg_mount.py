"""Synthetic plist records; no mount or application launch."""
from pathlib import Path
import unittest
from dmg_control import owned_mount

class OwnedMount(unittest.TestCase):
    def test_exact_unique_mount_only(self):
        image=Path("/private/work/exact.dmg")
        mount=Path("/Volumes/HubDmg-0123456789abcdef")
        observed={"image-path":str(image),"system-entities":[{"dev-entry":"/dev/disk4"},{"mount-point":str(mount)}]}
        unrelated={"image-path":"/private/work/other.dmg","system-entities":[{"mount-point":str(mount)}]}
        self.assertIs(owned_mount({"images":[unrelated]},image,mount),None)
        self.assertEqual(owned_mount({"images":[unrelated,observed]},image,mount),mount)
        self.assertIs(owned_mount({"images":[{"image-path":str(image),"system-entities":[]}]},image,mount),None)
        with self.assertRaisesRegex(ValueError,"dmg-image-ambiguous"):
            owned_mount({"images":[observed,observed]},image,mount)
        with self.assertRaisesRegex(ValueError,"dmg-mount-unexpected"):
            owned_mount({"images":[observed]},image,mount.parent/"wrong")
        with self.assertRaisesRegex(ValueError,"dmg-mount-unexpected"):
            owned_mount({"images":[dict(observed,**{"system-entities":[{"mount-point":str(mount)},{"mount-point":"/Volumes/extra"}]})]},image,mount)
