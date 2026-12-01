"""Checks for the pinned AppImage runtime downloader's release redirect handling."""
import contextlib
import hashlib
import importlib.util
import io
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from urllib.error import HTTPError

FETCH = (Path(__file__).resolve().parents[2] /
         'scripts/ci/linux-appimage-runtime/fetch-inputs.py')
SPEC = importlib.util.spec_from_file_location('appimage_fetch', FETCH)
downloader = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(downloader)


class Response(io.BytesIO):
    url = 'https://release-assets.githubusercontent.com/fixture'


def expired(url=Response.url):
    return HTTPError(url, 618, 'jwt:expired', None, io.BytesIO())


class AppImageRuntimeFetch(unittest.TestCase):
    def setUp(self):
        self.rel = 'offline-inputs-2/fuse-3.15.0.tar.xz'
        self.asset = downloader.LIBFUSE_ASSET
        self.payload = b'pinned bytes'
        self.pin = {'bytes': len(self.payload),
                    'sha256': hashlib.sha256(self.payload).hexdigest()}

    def test_expired_asset_retries_from_origin_and_checks_pin(self):
        for payload, matches in ((self.payload, True), (b'wrong bytes!', False)):
            with self.subTest(matches=matches), tempfile.TemporaryDirectory() as temp:
                out = Path(temp)
                first = expired(Response.url + '?test-marker')
                def respond(url, bearer=None):
                    if url == self.asset:
                        raise first
                    self.assertRegex(url, '^' + self.asset.replace('.', r'\.') +
                                     r'\?hub-fresh=[a-f0-9]{32}$')
                    self.assertFalse((out / self.rel).exists())
                    self.assertIsNone(bearer)
                    return Response(payload)
                with patch.object(downloader, 'open_public', side_effect=respond) as call:
                    with contextlib.redirect_stderr(io.StringIO()) as diagnostic:
                        if matches:
                            downloader.fetch(out, self.rel, self.asset, self.pin)
                            self.assertEqual((out / self.rel).read_bytes(), self.payload)
                        else:
                            with self.assertRaisesRegex(ValueError, 'digest/size mismatch'):
                                downloader.fetch(out, self.rel, self.asset, self.pin)
                    self.assertIn(self.rel, diagnostic.getvalue())
                    self.assertNotIn('test-marker', diagnostic.getvalue())
                self.assertEqual(call.call_count, 2)
                self.assertTrue(first.fp.closed)

    def test_only_known_expired_redirect_is_retried(self):
        cases = (
            (self.asset, expired('https://github.com/fixture')),
            ('https://github.com/other', expired()),
            (self.asset, HTTPError(Response.url, 403, 'Forbidden', None, io.BytesIO())),
        )
        for url, error in cases:
            with self.subTest(url=url, code=error.code):
                with patch.object(downloader, 'open_public', side_effect=error) as call:
                    with self.assertRaisesRegex(RuntimeError, f'HTTP {error.code}'):
                        downloader.open_input(self.rel, url)
                call.assert_called_once()

    def test_second_expired_redirect_is_terminal(self):
        with patch.object(downloader, 'open_public',
                          side_effect=[expired(), expired(Response.url + '?test-marker')]) as call:
            with contextlib.redirect_stderr(io.StringIO()):
                with self.assertRaisesRegex(RuntimeError, 'fresh redirect request failed') as caught:
                    downloader.open_input(self.rel, self.asset)
            self.assertNotIn('test-marker', str(caught.exception))
            self.assertEqual(call.call_count, 2)


if __name__ == '__main__':
    unittest.main()
