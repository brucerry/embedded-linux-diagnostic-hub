import copy
import hashlib
import json
from pathlib import Path
import runpy
import tempfile
import unittest
import zipfile


scripts = Path(__file__).resolve().parents[2] / 'scripts' / 'ci'
selector = runpy.run_path(str(scripts / 'stage-same-run-managed-appimage.py'))
reader = runpy.run_path(str(scripts / 'verify-linux-managed-appimage-ci-input.py'))
support = selector['support']


class SameRunManagedInputTest(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name).resolve()
        self.head = '1' * 40
        self.archive = self.root / 'upload.zip'
        self.repository = {'id': support['REPOSITORY_ID']}
        files = {support['APPIMAGE']: b'fixture image', support['TAR']: b'fixture folder archive'}
        hashes = {name: hashlib.sha256(data).hexdigest() for name, data in files.items()}
        with zipfile.ZipFile(self.archive, 'w') as upload:
            for name, data in files.items():
                upload.writestr(name, data)
                upload.writestr(name + '.sha256', f'{hashes[name]}  {name}\n')
            upload.writestr('linux-build-info.json', json.dumps({
                'version': '0.6.0', 'commit': support['SOURCE'], 'platform': 'linux',
                'arch': 'x64', 'assets': hashes,
            }))
        self.digest = hashlib.sha256(self.archive.read_bytes()).hexdigest()
        self.expected = {'runId': '19', 'workflowSHA': self.head, 'artifactId': 42, 'sha256': self.digest}
        self.run_record = {
            'id': 19, 'run_attempt': 1, 'event': 'push', 'path': selector['WORKFLOW'],
            'head_branch': selector['BRANCH'], 'head_sha': self.head,
            'repository': self.repository, 'head_repository': self.repository,
        }
        names = ('Verify the frozen package source', 'Check the approved Linux fast policy',
                 'Build and verify the exact candidate packages', 'Record source and checksums',
                 'Upload the frozen candidate pair')
        self.job = {'id': 9, 'run_id': 19, 'run_attempt': 1, 'head_sha': self.head,
                    'name': selector['PACKAGE_JOB'], 'status': 'completed', 'conclusion': 'success',
                    'steps': [{'name': name, 'conclusion': 'success'} for name in names]}
        self.artifact = {'id': 42, 'name': support['ARTIFACT'], 'expired': False,
                         'digest': 'sha256:' + self.digest, 'size_in_bytes': self.archive.stat().st_size,
                         'workflow_run': {'id': 19, 'head_sha': self.head,
                                          'repository_id': self.repository['id'],
                                          'head_repository_id': self.repository['id']}}

    def select(self, run=None, jobs=None, artifact=None):
        return selector['select_upload'](
            self.expected, run or self.run_record,
            jobs or {'total_count': 1, 'jobs': [self.job]}, artifact or self.artifact,
        )

    def test_readback_binds_the_package_to_the_same_run(self):
        selection, producer = self.select()
        destination = self.root / 'release'
        binding = support['stage'](selection, self.archive, destination, managed_pair=True,
                                   same_run_producer=producer)
        self.assertEqual(binding['runId'], '19')
        self.assertEqual(binding['jobId'], '9')
        data = json.dumps(binding).encode()
        (destination / support['MANAGED_BINDING']).write_bytes(data)
        digest = hashlib.sha256(data).hexdigest()
        receipt, _ = reader['verify_inputs'](destination, digest, self.expected)
        self.assertEqual(receipt, binding)
        with self.assertRaisesRegex(reader['Refusal'], 'same-run-selection'):
            reader['verify_inputs'](destination, digest, {**self.expected, 'runId': '20'})
        (destination / support['APPIMAGE']).write_bytes(b'fixture imagf')
        with self.assertRaisesRegex(reader['Refusal'], 'package-changed'):
            reader['verify_inputs'](destination, digest, self.expected)

    def test_refuses_cross_run_upload_and_unqualified_or_ambiguous_job(self):
        artifact = copy.deepcopy(self.artifact)
        artifact['workflow_run']['id'] = 20
        with self.assertRaisesRegex(selector['Refusal'], 'artifact-mismatch'):
            self.select(artifact=artifact)
        with self.assertRaisesRegex(selector['Refusal'], 'artifact-mismatch'):
            self.select(artifact={**self.artifact, 'id': 43})
        with self.assertRaisesRegex(selector['Refusal'], 'workflow-mismatch'):
            self.select(run={**self.run_record, 'run_attempt': 2})
        job = copy.deepcopy(self.job)
        job['steps'][-1]['conclusion'] = 'skipped'
        with self.assertRaisesRegex(selector['Refusal'], 'step-unqualified'):
            self.select(jobs={'total_count': 1, 'jobs': [job]})
        with self.assertRaisesRegex(selector['Refusal'], 'producer-ambiguous'):
            self.select(jobs={'total_count': 2, 'jobs': [self.job, {**self.job, 'id': 10}]})

    def test_folder_only_stage_binds_same_run_without_extracting_appimage(self):
        selection, producer = self.select()
        destination = self.root / 'folder'
        binding = support['stage'](selection, self.archive, destination, same_run_producer=producer)
        self.assertEqual(binding['kind'], 'same-run-linux-folder-actions-input')
        self.assertEqual(binding['runId'], '19')
        self.assertEqual(binding['jobId'], '9')
        self.assertEqual(binding['package']['name'], support['TAR'])
        self.assertEqual((destination / support['TAR']).read_bytes(), b'fixture folder archive')
        self.assertFalse((destination / support['APPIMAGE']).exists())


if __name__ == '__main__':
    unittest.main()
