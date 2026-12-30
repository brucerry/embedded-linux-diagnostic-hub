"""Read back profile preservation observations on this run's exact folder tarball."""

import json
import os
from pathlib import Path
import re
import runpy


scripts = Path(__file__).parent
reader = runpy.run_path(str(scripts / 'verify-linux-managed-appimage-ci-input.py'))
require, read_small, digest = reader['require'], reader['read_small'], reader['digest']
support = runpy.run_path(str(scripts / 'stage-linux-folder-preservation-input.py'))
BINDING = 'linux-folder-preservation-input.json'
REPORT = 'linux-folder-profile-swap-diagnostic.json'


def reference(path, data):
    return {'path': path, 'bytes': len(data), 'sha256': digest(data)}


def verify_observation(directory, operation, predecessor, context, source, package):
    data = read_small(directory / REPORT, 65536)
    observation = json.loads(data)
    require(observation['schemaVersion'] == 1
            and observation['kind'] == 'linux-folder-profile-swap-diagnostic'
            and observation['operation'] == operation and observation['lane'] == 'linux-x64'
            and observation['profileFixture'] == 'synthetic-known-hosts-and-production-update-report-writer'
            and observation['beforeVersion'] == predecessor and observation['afterVersion'] == '0.6.0'
            and observation['candidateArchive'] == package and observation['releaseAcceptance'] is False
            and all(observation[key] == value for key, value in context.items()),
            'wrong-folder-preservation-observation')
    require((observation['predecessorArchive'] == package) == (operation == 'repair'),
            'wrong-folder-predecessor-package')
    files = observation['filesBefore']
    require(set(files) == {'knownHosts', 'updateReport'} and files == observation['filesAfter'],
            'folder-profile-files-changed')
    for item in files.values():
        require(type(item['bytes']) is int and 0 < item['bytes'] <= 4 * 1024 ** 2
                and re.fullmatch('[0-9a-f]{64}', item['sha256']), 'invalid-folder-profile-file-digest')
    case_path = 'cases/linux-folder/' + operation + '.json'
    case_data = read_small(directory / case_path, 128 * 1024)
    case = json.loads(case_data)
    require(observation['caseEvidence'] == reference(case_path, case_data)
            and case['kind'] == 'installer-case-observation' and case['caseId'] == 'linux-folder:' + operation
            and case['package'] == package and case['lane'] == 'linux-x64'
            and all(case[key] == context[key] for key in ('sourceCommit', 'sourceTree', 'runId', 'runAttempt')),
            'folder-observation-case-mismatch')
    require(observation['serviceBinding'] == reference(BINDING, source)
            and read_small(directory / BINDING, 65536) == source, 'folder-observation-binding-mismatch')
    return {'operation': operation, 'reportSHA256': digest(data), 'caseSHA256': digest(case_data)}


def main():
    root = Path.cwd()
    release = root / 'release'
    tar = support['TAR']
    source = read_small(release / BINDING, 65536)
    binding = json.loads(source)
    context = {'sourceCommit': support['SOURCE'], 'sourceTree': support['TREE'],
               'runId': os.environ['GITHUB_RUN_ID'], 'runAttempt': os.environ['GITHUB_RUN_ATTEMPT'],
               'observerCommit': os.environ['GITHUB_SHA']}
    require(context['runAttempt'] == '1' and digest(source) == os.environ['HUB_FOLDER_PRESERVATION_INPUT_SHA256']
            and binding['kind'] == 'frozen-linux-folder-actions-input'
            and binding['sourceCommit'] == context['sourceCommit'] and binding['sourceTree'] == context['sourceTree']
            and binding['runId'] == str(support['RUN_ID']) and binding['runAttempt'] == '1'
            and binding['jobId'] == str(support['JOB_ID']) and binding['workflowSHA'] == support['WORKFLOW_SHA']
            and binding['githubArtifact'] == support['FOLDER_UPLOAD'], 'folder-package-binding-mismatch')
    package = binding['package']
    require(package['name'] == tar, 'wrong-folder-package')
    package_file = release / tar
    stream, stat = support['open_input'](package_file, support['MAX_PACKAGE_BYTES'])
    with stream:
        require(stat.st_size == package['bytes']
                and support['copy_digest'](stream, None, stat.st_size) == package['sha256']
                and support['stable'](os.fstat(stream.fileno())) == support['stable'](stat)
                and support['stable'](package_file.lstat()) == support['stable'](stat),
                'folder-package-changed-after-observation')
    prefix = root / 'validation' / f"linux-folder-witness-{context['runId']}-1"
    observations = [verify_observation(prefix.with_name(prefix.name + '-' + role), op, version,
                                       context, source, package)
                    for role, op, version in [('repair', 'repair', '0.6.0'),
                                              ('distinct-update', 'update-distinct-version', '0.5.99')]]
    result = {'schemaVersion': 1, 'kind': 'linux-folder-profile-preservation-readback',
              **context, 'archive': package, 'githubArtifact': binding['githubArtifact'],
              'producerRunId': binding['runId'], 'producerJobId': binding['jobId'],
              'producerWorkflowSHA': binding['workflowSHA'], 'bindingSHA256': digest(source),
              'observations': observations, 'releaseAcceptance': False}
    support['write_fresh'](root / 'validation' / 'linux-folder-same-run-preservation.json',
                           (json.dumps(result, separators=(',', ':')) + '\n').encode())


if __name__ == '__main__':
    try:
        main()
    except (OSError, ValueError, KeyError, TypeError):
        raise SystemExit('Same-run Linux folder profile preservation readback refused.') from None
