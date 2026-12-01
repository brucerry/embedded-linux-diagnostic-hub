"""Build a distinct private 0.6.1 updater fixture from the checked 0.6.0 source."""
import hashlib,json,os,shutil,subprocess,sys
from pathlib import Path
P=Path(__file__).resolve().parent
def sha(p):
 d=hashlib.sha256()
 with p.open('rb') as f:
  for b in iter(lambda:f.read(1<<20),b''):d.update(b)
 return d.hexdigest()

def main():
 node,src,appdir,runtime,out=(Path(x).resolve(strict=True) for x in sys.argv[1:])
 assert out.is_dir() and not any(out.iterdir()) and out.exists()
 assert sha(node)=='904a6d3484241d466989f9df9ba3aab822b1496191bdb28230eb491a55c32a52'
 assert sha(appdir/'resources/app.asar')=='345c0311f88423dacc1c88ad0880e0b4f83d54a8dc8d9927dbd2e1808df812be'
 assert sha(runtime)=='a2ec544005ca424d2262b1379e39abef4c21d310b8190aadbbcae8ea9c28f57e'
 env={'PATH':f'{node.parent}:/usr/bin:/bin','LANG':'C.UTF-8','TZ':'UTC','HOME':str(out),
      'CI':'true','NPM_CONFIG_OFFLINE':'true','NPM_CONFIG_IGNORE_SCRIPTS':'true','PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD':'1'}
 dst=out/'src'
 skip={'.git','dist','dist-electron','dist-linux-native'}
 shutil.copytree(src,dst,ignore=lambda where,names: skip.intersection(names) if Path(where)==src else ())
 pins=json.loads((P.parent/'linux-installer-rebuild/pins.json').read_bytes())['sourceProjections']
 for name in ('package.json','package-lock.json'):
  assert sha(dst/name)==pins[name]
 for name,n in (('package.json',1),('package-lock.json',2)):
  p=dst/name;b=p.read_bytes()
  assert b.count(b'"version": "0.6.0"')==n
  p.write_bytes(b.replace(b'"version": "0.6.0"',b'"version": "0.6.1"'))
 for args in ((node,'node_modules/vite/bin/vite.js','build'),(node,'scripts/build-desktop-rolldown.mjs')):
  subprocess.run(args,cwd=dst,env=env,check=True,timeout=120)
 assert sha(dst/'dist-electron/main.cjs')=='c4af06209202ea3799ff4df480b1f8a370091a54346d0f4a219f7bba8ffc220d'
 assert sha(dst/'dist-electron/linux-setup-install.cjs')=='64063eb62c1c7113c2ee0d026baa9ee9ab90c2162077ac765bb72f27f31c870d'
 stage=out/'future.AppDir'
 shutil.copytree(appdir,stage)
 subprocess.run([node,P/'pack-future.cjs',out,appdir/'resources/app.asar'],env=env,check=True,timeout=45)
 assert sha(Path('/usr/bin/mksquashfs'))=='403080bcd98ea7be2cbb261a10e99a89571e3a3beed6ab6cc3b88e01a0b51053'
 squash=out/'future.squashfs'
 subprocess.run(['/usr/bin/mksquashfs',stage,squash,'-noappend','-all-root','-no-xattrs',
                 '-no-progress','-processors','1','-mkfs-time','0','-all-time','0'],env=env,check=True,timeout=75)
 assert sha(squash)=='677125a935cd4e2a0608056501aadcd37e67df5f7c7669eb26aa2613e56842d0'
 image=out/'future.AppImage'
 with image.open('xb') as dst:
  for file in (runtime,squash):
   with file.open('rb') as f:shutil.copyfileobj(f,dst,1<<20)
 image.chmod(0o400)
 assert image.stat().st_size==133147128
 assert sha(image)=='6e5f826e16f46f1124fdea2e7c3803d2f4a13dbf8962a2b0a8266f1456008659'
 print('Distinct private future AppImage checksum verified. No execution or upload.')

if __name__=='__main__':main()
