"""Bind frozen Linux folder case observations to an already verified Actions upload."""

import json
import os
import runpy
from pathlib import Path


pair = runpy.run_path(str(Path(__file__).with_name('verify-linux-managed-appimage-ci-input.py')))
require, read_small, digest = pair['require'], pair['read_small'], pair['digest']


def main():
    run_id, attempt = os.environ['GITHUB_RUN_ID'], os.environ['GITHUB_RUN_ATTEMPT']
    binding_hash = os.environ['HUB_LINUX_SAME_RUN_BINDING_SHA256']
    root = Path.cwd()
    binding_bytes = read_small(root / 'release' / pair['support']['MANAGED_BINDING'], 65536)
    require(digest(binding_bytes) == binding_hash, 'folder-package-binding-changed')
    binding = json.loads(binding_bytes)
    selection = {
        'sourceCommit': os.environ['CANDIDATE_SOURCE'], 'sourceTree': os.environ['CANDIDATE_TREE'],
        'runId': run_id, 'runAttempt': attempt,
    }
    require(all(binding[key] == value for key, value in selection.items())
            and binding['workflowSHA'] == os.environ['GITHUB_SHA'], 'wrong-folder-package-run')
    name = pair['TAR']
    package = {'name': name, **binding['packages'][name]}
    prefix = root / 'validation' / f'linux-folder-witness-{run_id}-{attempt}'
    index_file = prefix.with_name(prefix.name + '-diagnostic-index.json')
    update_file = prefix.with_name(prefix.name + '-distinct-update') / 'linux-folder-distinct-version-diagnostic.json'
    index_bytes, update_bytes = (read_small(file, 1024 * 1024) for file in (index_file, update_file))
    index, update = json.loads(index_bytes), json.loads(update_bytes)
    require(all(index[key] == update[key] == value for key, value in selection.items())
            and index['releaseAcceptance'] is False and update['releaseAcceptance'] is False,
            'wrong-folder-observation-run')
    require(index['kind'] == 'linux-folder-same-run-diagnostic-index'
            and index['status'] == 'installer-lifecycle-unqualified'
            and index['version'] == '0.6.0' and index['artifact'] == package
            and [entry['role'] for entry in index['suites']] == ['lifecycle', 'repair', 'recovery'],
            'wrong-folder-native-case-index')
    previous, current = update['predecessor'], update['successor']
    require(update['kind'] == 'linux-folder-synthetic-predecessor-distinct-update-diagnostic'
            and current['artifact'] == package and current['version'] == '0.6.0'
            and previous['version'] == '0.5.99' and previous['artifact']['name'] == name
            and previous['artifact']['sha256'] != package['sha256']
            and update['exitCode'] == 0 and update['signal'] is None
            and update['installOwnerRetained'] is True and update['previousOwnedRootRetained'] is True
            and update['applicationLaunched'] is False and update['finalized'] is False,
            'wrong-folder-distinct-version-diagnostic')
    result = {
        'schemaVersion': 1, 'kind': 'linux-folder-same-run-package-readback',
        **selection, 'workflowSHA': binding['workflowSHA'], 'producerJobId': binding['jobId'],
        'githubArtifact': binding['githubArtifact'], 'archive': package, 'ciBindingSHA256': binding_hash,
        'nativeCaseIndexSHA256': digest(index_bytes),
        'distinctVersionSummarySHA256': digest(update_bytes),
        'releaseAcceptance': False,
    }
    output = root / 'validation' / 'linux-folder-same-run-input.json'
    pair['support']['write_fresh'](output, (json.dumps(result, separators=(',', ':')) + '\n').encode())


if __name__ == '__main__':
    try:
        main()
    except (OSError, ValueError, KeyError, TypeError, pair['Refusal']):
        raise SystemExit('The same-run Linux folder observations did not match the frozen upload.') from None
