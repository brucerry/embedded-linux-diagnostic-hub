"""Check the actual frozen pair before native work and join the retained observation afterward."""

import argparse
import hashlib
import json
import os
import re
import runpy
from pathlib import Path


support = runpy.run_path(str(Path(__file__).with_name('stage-linux-folder-preservation-input.py')))
require, Refusal = support['require'], support['Refusal']
open_input, stable, copy_digest = support['open_input'], support['stable'], support['copy_digest']
APPIMAGE, TAR = support['APPIMAGE'], support['TAR']
OBSERVER = '2b7ee9024c6091262d34228ea458a12d105c85d5'
OBSERVER_SHA256 = '438418d14f11ca591b6d1aedc4ec0aa5931cf6c03801de120b56239236b6cbff'
OBSERVATION = 'managed-appimage-diagnostic.json'


def digest(data):
    return hashlib.sha256(data).hexdigest()


def read_small(path, maximum):
    stream, info = open_input(path, maximum)
    with stream:
        data = stream.read(info.st_size + 1)
        require(len(data) == info.st_size and stable(os.fstat(stream.fileno())) == stable(info)
                and stable(path.lstat()) == stable(info), 'ci-input-metadata-changed')
    return data


def verify_inputs(directory, expected_digest, same_run=None):
    binding_file = support['MANAGED_BINDING']
    metadata = {binding_file: read_small(directory / binding_file, 65536),
                'linux-build-info.json': read_small(directory / 'linux-build-info.json', 65536)}
    data = metadata[binding_file]
    require(digest(data) == expected_digest, 'managed-ci-binding-changed')
    binding = json.loads(data)
    require(binding['schemaVersion'] == 1
            and binding['sourceCommit'] == support['SOURCE'] and binding['sourceTree'] == support['TREE']
            and binding['runAttempt'] == '1'
            and binding['buildInfoSHA256'] == digest(metadata['linux-build-info.json'])
            and set(binding['packages']) == set(binding['checksumsSHA256']) == {APPIMAGE, TAR},
            'wrong-managed-ci-binding')
    if same_run is None:
        require(binding['kind'] == 'frozen-linux-managed-appimage-actions-input'
                and binding['runId'] == str(support['RUN_ID'])
                and binding['jobId'] == str(support['JOB_ID'])
                and binding['workflowSHA'] == support['WORKFLOW_SHA']
                and binding['githubArtifact'] == support['MANAGED_UPLOAD'], 'wrong-managed-ci-selection')
        checksums = support['MANAGED_PACKAGES']
    else:
        artifact = binding['githubArtifact']
        require(binding['kind'] == 'same-run-linux-managed-appimage-actions-input'
                and binding['runId'] == same_run['runId']
                and binding['workflowSHA'] == same_run['workflowSHA']
                and re.fullmatch(r'[1-9][0-9]{0,19}', binding['jobId']) is not None
                and artifact['id'] == same_run['artifactId'] and artifact['sha256'] == same_run['sha256']
                and type(artifact['bytes']) is int and 0 < artifact['bytes'] <= support['MAX_ZIP_BYTES'],
                'wrong-managed-same-run-selection')
        checksums = json.loads(metadata['linux-build-info.json'])['assets']
        require(set(checksums) == {APPIMAGE, TAR}, 'wrong-managed-same-run-package-set')
    for leaf, checksum in checksums.items():
        require(re.fullmatch(r'[0-9a-f]{64}', checksum) is not None, 'invalid-managed-ci-package-digest')
        stream, info = open_input(directory / leaf, support['MAX_PACKAGE_BYTES'])
        with stream:
            require(copy_digest(stream, None, info.st_size) == checksum
                    and stable(os.fstat(stream.fileno())) == stable(info)
                    and stable((directory / leaf).lstat()) == stable(info), 'managed-ci-package-changed')
        require(binding['packages'][leaf] == {'bytes': info.st_size, 'sha256': checksum},
                'managed-ci-package-identity-mismatch')
        sidecar = leaf + '.sha256'
        metadata[sidecar] = read_small(directory / sidecar, 256)
        require(metadata[sidecar] == f'{checksum}  {leaf}\n'.encode()
                and digest(metadata[sidecar]) == binding['checksumsSHA256'][leaf],
                'managed-ci-package-checksum-changed')
    return binding, metadata


def verify_observation(receipt, binding):
    require(receipt['schemaVersion'] == 1 and receipt['kind'] == 'linux-managed-appimage-native-lifecycle-diagnostic'
            and receipt['sourceCommit'] == support['SOURCE'] and receipt['releaseAcceptance'] is False
            and receipt['status'] == 'diagnostic-complete', 'managed-native-observation-incomplete')
    cases = receipt['cases']
    candidate = binding['packages']
    for source in (cases['install']['source'], cases['uninstall']['source'],
                   cases['distinctUpdate']['candidateSource'], cases['interruptedRecovery']['source']):
        require(source['sourceCommit'] == support['SOURCE'] and source['version'] == '0.6.0'
                and source['exactInputs'] == candidate, 'native-observer-used-different-ci-package')
    update = cases['distinctUpdate']
    predecessor = update['predecessorSource']
    require(predecessor['sourceCommit'] == support['SOURCE'] and predecessor['version'] == '0.5.99'
            and all(predecessor['exactInputs'][leaf] != candidate[leaf] for leaf in candidate),
            'managed-predecessor-not-distinct')
    for installed in (cases['install']['installed'], cases['repair']['active'], update['active']):
        image = installed['payload'][APPIMAGE]
        require(installed['version'] == '0.6.0'
                and {k: image[k] for k in ('bytes', 'sha256')} == candidate[APPIMAGE],
                'native-installed-appimage-did-not-match-ci-bytes')
    launch = cases['launch']
    require(launch['normalClose'] == {'exitCode': 0, 'launchGroupGone': True}
            and launch['busyRefusal']['installedUnchanged'] is True
            and launch['privateNamespaceImmediatelyAfterClose']['remainingDescendants'] == 0
            and update['uninstall']['currentAbsent'] is True
            and cases['interruptedRecovery']['finalProgress']['phase'] == 'complete',
            'managed-native-lifecycle-observations-incomplete')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory', type=Path)
    parser.add_argument('binding_digest')
    parser.add_argument('--evidence', type=Path)
    parser.add_argument('--same-run', action='store_true')
    args = parser.parse_args()
    os.umask(0o077)
    selection = None
    if args.same_run:
        selector = runpy.run_path(str(Path(__file__).with_name('stage-same-run-managed-appimage.py')))
        selection = selector['expected_upload'](os.environ)
    binding, metadata = verify_inputs(args.directory.absolute(), args.binding_digest, selection)
    if args.evidence:
        path = args.evidence.absolute()
        require(path.resolve(strict=True) == path, 'aliased-managed-observation-directory')
        provenance = path / 'ci-package-input'
        provenance.mkdir(mode=0o700)
        for name, data in metadata.items():
            support['write_fresh'](provenance / name, data)
        observation = read_small(path / OBSERVATION, 1024 * 1024)
        verify_observation(json.loads(observation), binding)
        result = {'schemaVersion': 1, 'kind': 'linux-managed-appimage-ci-package-readback',
                  'status': 'bound-native-observations', 'releaseAcceptance': False,
                  'diagnosticRunId': os.environ['GITHUB_RUN_ID'], 'diagnosticRunAttempt': os.environ['GITHUB_RUN_ATTEMPT'],
                  'observerBaseCommit': OBSERVER, 'observerSHA256': OBSERVER_SHA256,
                  'nativeObservationSHA256': digest(observation),
                  'ciBindingSHA256': args.binding_digest, 'packages': binding['packages']}
        if args.same_run:
            result['producerJobId'] = binding['jobId']
            result['githubArtifact'] = binding['githubArtifact']
        support['write_fresh'](provenance / 'readback.json', (json.dumps(result) + '\n').encode())
    print('Verified the frozen CI managed AppImage input pair.')


if __name__ == '__main__':
    try:
        main()
    except Refusal as error:
        raise SystemExit(str(error)) from None
    except (AttributeError, KeyError, OSError, TypeError, ValueError):
        raise SystemExit('Frozen CI managed AppImage evidence refused.') from None
