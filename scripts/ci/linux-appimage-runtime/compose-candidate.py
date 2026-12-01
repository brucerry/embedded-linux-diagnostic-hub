"""Build the exact private AppImage candidate; no execution or upload."""
import hashlib, json, os, shutil, stat, subprocess, sys
from pathlib import Path
P = Path(__file__).resolve().parent
REPO = P.parents[2]
PIN = json.loads((P/'runtime-pin.json').read_bytes())['output']
DESKTOP = b"""[Desktop Entry]
Name=Diagnostic Hub
Comment=Diagnostic workbench for embedded Linux
Type=Application
Exec=diagnostic-hub %U
Icon=diagnostic-hub
Categories=Development;
Terminal=false
StartupWMClass=diagnostic-hub-native
"""
TOOLS = {
    'desktop-file-validate': 'aae934897d0eed4e7f8f6ff6d2e6a5a173cd298d0043fbc1f66567f47c5ccf7c',
    'mksquashfs': '403080bcd98ea7be2cbb261a10e99a89571e3a3beed6ab6cc3b88e01a0b51053',
}
PAYLOAD_SHA = 'c30e3acdbc1f84aae9d0314ccc97e70969d8046fdb853b67a3016c0c864e48a0'
IMAGE_SHA = '20486ab2bdc09a40caf6cec3666bd7485e1f5548fa3c67e98071a3dfbb6fd50a'

def sha(path):
    d = hashlib.sha256()
    with path.open('rb') as f:
        for data in iter(lambda:f.read(1<<20), b''):
            d.update(data)
    return d.hexdigest()

def main():
    runtime, folder, out = (Path(x).resolve(strict=True) for x in sys.argv[1:])
    assert out.is_dir() and not any(out.iterdir())
    assert runtime.is_file() and runtime.stat().st_size == PIN['bytes'] and sha(runtime) == PIN['sha256']
    rows = json.loads((P.parent/'linux-installer-rebuild/appdir-pins.json').read_bytes())['files']
    keys = set()
    for f in folder.rglob('*'):
        s = f.lstat()
        assert f.resolve(strict=True) == f and f.is_relative_to(folder)
        if stat.S_ISDIR(s.st_mode):
            assert f.relative_to(folder).as_posix() in ('resources','locales')
            continue
        rel = f.relative_to(folder).as_posix()
        row = rows[rel]
        assert stat.S_ISREG(s.st_mode) and s.st_nlink == 1 and not (s.st_mode & 0o7022)
        assert (s.st_size,stat.S_IMODE(s.st_mode),sha(f)) == (row['bytes'],int(row['mode'],8),row['sha256'])
        keys.add(rel)
    assert keys == set(rows) and len(keys) == 80
    stage = out/'Diagnostic-Hub.AppDir'
    shutil.copytree(folder,stage)
    (stage/'diagnostic-hub.desktop').write_bytes(DESKTOP)
    logo = REPO/'public/app-icon.png'
    assert sha(logo) == 'd022375d1b59ea9af3a23b9b8f54d03b23281a592e99a28b520d28337d1cd85a'
    for name in ('diagnostic-hub.png','.DirIcon'):
        shutil.copyfile(logo,stage/name)
    for name in ('diagnostic-hub.desktop','diagnostic-hub.png','.DirIcon'):
        (stage/name).chmod(0o644)
    env = {'LANG':'C.UTF-8','TZ':'UTC','PATH':'/usr/bin:/bin'}
    for name, pin in TOOLS.items():
        assert sha(Path('/usr/bin')/name)==pin
    subprocess.run(['/usr/bin/desktop-file-validate',stage/'diagnostic-hub.desktop'],env=env,check=True,timeout=12)
    squash = out/'payload.squashfs'
    subprocess.run(['/usr/bin/mksquashfs',stage,squash,'-noappend','-all-root','-no-xattrs',
                    '-no-progress','-processors','1','-mkfs-time','0','-all-time','0'],env=env,check=True,timeout=75)
    assert sha(squash)==PAYLOAD_SHA
    image = out/'Diagnostic-Hub-linux-x64.AppImage'
    with image.open('xb') as result:
        for src in (runtime,squash):
            with src.open('rb') as f: shutil.copyfileobj(f,result,1<<20)
    image.chmod(0o600)
    assert sha(image)==IMAGE_SHA
    print(json.dumps({'imageSHA256':IMAGE_SHA,'squashfsSHA256':PAYLOAD_SHA,'executed':False,'uploaded':False}))

if __name__ == '__main__':
    main()
