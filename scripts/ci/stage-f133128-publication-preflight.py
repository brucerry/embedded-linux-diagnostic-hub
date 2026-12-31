"""Select the immutable f133128 package inputs for the read-only publication rehearsal."""

import argparse
from hashlib import sha256
import json
from pathlib import Path, PurePosixPath
import shutil
import stat
import subprocess
import tempfile
from zipfile import ZipFile


REPOSITORY = 'brucerry/embedded-linux-diagnostic-hub'
REPOSITORY_ID = 1405501450
ASSETS = {
    'Diagnostic-Hub.exe': '5a6892f4516398a563a67c53fef5d5c6fc095da5730fd49fe2e31474c12533e2',
    'Diagnostic-Hub-Windows-x64-Setup.exe': 'd2db1efde77d668115807ab47e938b7a6addcc6e51457e16797fc098831976e9',
    'Diagnostic-Hub-linux-x64.AppImage': '4fea6d188c56c0bde50d80fcafd07a263f1064605f993b3e93ade6355c7a2e2f',
    'Diagnostic-Hub-linux-x64.tar.gz': '8f28b4dcdae7598ae5510f62cadd3a8a571fd9a35fcadb9df5a5ac974198bb10',
    'Diagnostic-Hub-macos-arm64.zip': '666dd819884f1efb4c559fd72165621cdef3d34ab83b6ffc4f7d08e645bd5715',
    'Diagnostic-Hub-macos-x64.zip': 'af3da51911132345490bd743c08441aaa57bb07fe0eb0b24727e329212e4c813',
    'Diagnostic-Hub-Web-0.6.0.zip': '1dc2ceb97b4e8b764d93f51dca6a92365c4c810af81adbc15a0b1488a8d4585c',
    'Diagnostic-Hub-Gateway-0.6.0.tar.gz': 'd063f63a273d2be8e726c69d4614858f8d76322299c9ff616b2caf9ca2f021ce',
}
CARRIERS = {
    'win32-x64': {
        'artifact': 18304876747, 'run': 52902009440, 'job': 163778780732, 'bytes': 340286492,
        'outerSHA256': '96eff33e3d98e71c76c62fdc34d9cd4b627b11c822571add815f292e39b74532',
        'head': 'ec796d1fd46a49e7a490cdeccd5ffbce9c99ee1e',
        'assets': ('Diagnostic-Hub.exe', 'Diagnostic-Hub-Windows-x64-Setup.exe'),
        'descriptors': ('Diagnostic-Hub-Windows-x64-Setup.exe.info.json',),
        'step': 'Build the shipping Setup from the verified Windows payload',
    },
    'linux-x64': {
        'artifact': 18303903856, 'run': 52901254458, 'job': 163776322424, 'bytes': 247518589,
        'outerSHA256': '92d9c652392c68eabddd397393674f2bbe1d6c0b852a768f3a39cf416aefc962',
        'head': '6970fbf88ed4e4e355769fa9f068f8eb34b03480',
        'assets': ('Diagnostic-Hub-linux-x64.AppImage', 'Diagnostic-Hub-linux-x64.tar.gz'),
        'descriptors': ('linux-build-info.json',),
        'step': 'Build the exact Linux distribution archives',
    },
    'darwin-arm64': {
        'artifact': 18304432122, 'run': 52901770752, 'job': 163778006640, 'bytes': 134458012,
        'outerSHA256': '0d9ad44b84f5aab2a44ca7565ebe942d42de052a1bfc02b8f2b9cdf4d2817932',
        'head': 'f75104f9362bb9b2edeb6a8955e64bd5b3e7024c',
        'assets': ('Diagnostic-Hub-macos-arm64.zip',),
        'descriptors': ('macos-build-info-arm64.json',),
        'step': 'Replay the canonical nine-case installer suite on this build',
    },
    'darwin-x64': {
        'artifact': 18305396422, 'run': 52901770752, 'job': 163778007062, 'bytes': 140260528,
        'outerSHA256': '01bb1ab5f2a8908118cb29c92086fdb72b737f7ac2611af1afc4184aff0cb253',
        'head': 'f75104f9362bb9b2edeb6a8955e64bd5b3e7024c',
        'assets': ('Diagnostic-Hub-macos-x64.zip',),
        'descriptors': ('macos-build-info-x64.json',),
        'step': 'Replay the canonical nine-case installer suite on this build',
    },
    'web-gateway': {
        'artifact': 18303388209, 'run': 52901254458, 'job': 163776322507, 'bytes': 532956,
        'outerSHA256': '7212e87fdbf0938888ede6e33aea51bbf07f60bbf788a0d73c9313bf53b1b93b',
        'head': '6970fbf88ed4e4e355769fa9f068f8eb34b03480',
        'assets': ('Diagnostic-Hub-Web-0.6.0.zip', 'Diagnostic-Hub-Gateway-0.6.0.tar.gz'),
        'descriptors': (),
        'step': 'Build the shipping Web and Gateway archives',
    },
}


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def checksum(path):
    digest = sha256()
    with path.open('rb') as source:
        while chunk := source.read(1024 * 1024):
            digest.update(chunk)
    return digest.hexdigest()


def get(endpoint):
    command = ['gh', 'api', f'repos/{REPOSITORY}/actions/{endpoint}']
    try:
        return json.loads(subprocess.check_output(command, stderr=subprocess.DEVNULL, timeout=30))
    except (subprocess.SubprocessError, ValueError):
        raise RuntimeError('Could not verify the selected Actions provenance') from None


def read_member(archive, lane, name, output):
    matches = [item for item in archive.infolist() if PurePosixPath(item.filename).name == name]
    if lane.startswith('darwin-') and name.endswith('.json'):
        matches = [item for item in matches if PurePosixPath(item.filename).parts[-2:] == ('release', name)]
    require(len(matches) == 1, f'Expected a unique original {name}')
    member, = matches
    relative = PurePosixPath(member.filename)
    require(not relative.is_absolute() and '..' not in relative.parts and
            '\\' not in member.filename and not member.is_dir() and
            not stat.S_ISLNK(member.external_attr >> 16), f'Unsafe archive entry for {name}')
    cap = 320 * 1024**2 if name in ASSETS else 64 * 1024
    require(0 < member.file_size <= cap, f'Archive size outside the bound for {name}')
    with archive.open(member) as source, output.open('xb') as target:
        shutil.copyfileobj(source, target, 1024 * 1024)
    require(output.stat().st_size == member.file_size, f'Truncated archive entry for {name}')


def stage(lane, destination, scratch):
    pin = CARRIERS[lane]
    job = get(f'jobs/{pin["job"]}')
    require(job['id'] == pin['job'] and job['run_id'] == pin['run'] and
            job['head_sha'] == pin['head'] and job['run_attempt'] == 1 and
            job['conclusion'] == 'success' and any(
                step['name'] == pin['step'] and step['conclusion'] == 'success' for step in job['steps']
            ), f'Wrong build job for {lane}')
    artifact = get(f'artifacts/{pin["artifact"]}')
    workflow = artifact['workflow_run']
    require(artifact['id'] == pin['artifact'] and artifact['size_in_bytes'] == pin['bytes'] and
            artifact['digest'] == f'sha256:{pin["outerSHA256"]}' and not artifact['expired'] and
            workflow['id'] == pin['run'] and workflow['head_sha'] == pin['head'] and
            workflow['repository_id'] == workflow['head_repository_id'] == REPOSITORY_ID,
            f'Wrong Actions carrier for {lane}')
    with tempfile.TemporaryDirectory(prefix='hub-assets-', dir=scratch) as temporary:
        carrier = Path(temporary) / 'carrier.zip'
        with carrier.open('xb') as target:
            try:
                subprocess.run(['gh', 'api', f'repos/{REPOSITORY}/actions/artifacts/{pin["artifact"]}/zip'],
                               stdout=target, stderr=subprocess.DEVNULL, timeout=180, check=True)
            except subprocess.SubprocessError:
                raise RuntimeError(f'Could not read the verified {lane} carrier') from None
        require(carrier.stat().st_size == pin['bytes'] and checksum(carrier) == pin['outerSHA256'],
                f'Carrier bytes changed for {lane}')
        with ZipFile(carrier) as archive:
            require(len(archive.infolist()) <= 512, f'Carrier file count outside the bound for {lane}')
            for name in (*pin['assets'], *(asset + '.sha256' for asset in pin['assets']), *pin['descriptors']):
                read_member(archive, lane, name, destination / name)
        for name in pin['assets']:
            digest = ASSETS[name]
            require(checksum(destination / name) == digest and
                    (destination / (name + '.sha256')).read_bytes() == f'{digest}  {name}\n'.encode(),
                    f'Package or original checksum changed for {name}')
    print(f'Verified original {lane} packages from build {pin["run"]}.')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('lane', choices=['all', *CARRIERS])
    parser.add_argument('destination', type=Path)
    parser.add_argument('scratch', type=Path)
    args = parser.parse_args()
    args.destination.mkdir()
    for lane in CARRIERS if args.lane == 'all' else (args.lane,):
        stage(lane, args.destination, args.scratch)


if __name__ == '__main__':
    main()
