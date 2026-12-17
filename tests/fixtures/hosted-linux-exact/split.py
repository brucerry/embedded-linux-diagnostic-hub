import sys
from verify import EXPECTED, check

def run(root):
    failed = False
    for label, (path, (length, digest)) in zip(('AppImage', 'ASAR'), EXPECTED.items(), strict=True):
        try:
            check(root, path, length, digest)
        except ValueError as error:
            state = {'unexpected-file':'file-shape-or-size', 'truncated':'short-read',
                     'changed-or-different':'digest-or-file-identity'}.get(str(error), 'error')
        except OSError:
            state = 'missing-or-unsafe'
        else:
            state = 'matched'
        print(f'::notice title=Exact Linux {label}::{state}', flush=True)
        failed |= state != 'matched'
    return int(failed)

if __name__ == '__main__':
    if len(sys.argv) != 2:
        raise SystemExit(2)
    raise SystemExit(run(sys.argv[1]))
