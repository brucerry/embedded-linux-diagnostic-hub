"""Create and admit a local review AppImage without launching or installing it."""
import hashlib, json, os, pathlib, shutil, stat, subprocess
import sys
if len(sys.argv)!=5: raise SystemExit("usage: compose-review.py STOCK_IMAGE PINNED_RUNTIME REVIEW_ASAR EMPTY_PRIVATE_DIR")
stock_image,rt,new,q=map(pathlib.Path,sys.argv[1:])
assert all(x.resolve(strict=True)==x for x in (stock_image,rt,new,q)), "indirect input"
qmode=q.stat()
assert stat.S_ISDIR(qmode.st_mode) and qmode.st_uid==os.getuid() and stat.S_IMODE(qmode.st_mode)==0o700
assert not any(q.iterdir()), "output directory must be empty"
a=pathlib.Path(__file__).resolve().parent
def h(p):
    digest=hashlib.sha256()
    with p.open("rb") as f:
        for data in iter(lambda:f.read(1048576),b""): digest.update(data)
    return digest.hexdigest()
base="7229b9e18d6a07f032c84497218533fc43dd5e0e7047ecb1c6d93f08b368d3db"
runtime="a2ec544005ca424d2262b1379e39abef4c21d310b8190aadbbcae8ea9c28f57e"
asar="6139ae175b1209f57ca571b09e64940599537a2c252ccfe4f5db108c28571b4f"
stock_asar="b168e09a808436097ab8738579621763f5e0b929addf07d7a60a6e6540fe9ade"
source="d883ccc7af6c95bd2510eda1b1bbe9ab91bee330"
review="bbf5abfc26582d0a98d7ead081c4508baae6c648"
manifest=a/"retained-input-manifest.json"
assert h(manifest)=="82238739c037e72a3acee51c4d0123d96d0859b755515e16e1062eb9cdd63e08"
m=json.loads(manifest.read_text())
assert (m["source"],m["imageSHA256"],m["runtimeSHA256"])==(source,base,runtime)
assert h(stock_image)==base
os.umask(0o022)
f=q/"stock-readback"
with (q/"stock-extract.log").open("xb") as log:
    subprocess.run(["unsquashfs","-o","870904","-processors","2","-d",str(f),str(stock_image)],stdout=log,check=True,timeout=90)
def inventory(root):
    assert root.resolve(strict=True)==root
    out={}
    for x in [root]+sorted(root.rglob("*")):
        s=x.lstat()
        kind="file" if stat.S_ISREG(s.st_mode) and s.st_nlink==1 else "directory" if stat.S_ISDIR(s.st_mode) else None
        assert kind and not s.st_mode & 0o7000, x.name
        row={"mode":stat.S_IMODE(s.st_mode),"kind":kind}
        if kind=="file": row.update(bytes=s.st_size,sha256=h(x))
        out[x.relative_to(root).as_posix()]=row
    return out
p="resources/app.asar"
before=inventory(f); assert len(before)==87, len(before)
assert before=={x["path"]:{k:y for k,y in x.items() if k!="path"} for x in m["rows"]}
assert before[p]["sha256"]==stock_asar
assert not new.is_symlink() and h(new)==asar
assert not rt.is_symlink() and h(rt)==runtime and rt.stat().st_size==870904
out=q/"staged"
assert not out.exists()
shutil.copytree(f,out)
tmp=out/"resources"/".new.review.asar"
shutil.copyfile(new,tmp)
tmp.chmod(before[p]["mode"])
tmp.replace(out/p)
after=inventory(out)
assert list(after)==list(before) and [k for k in before if before[k]!=after[k]]==[p]
assert before[p]["mode"]==after[p]["mode"]
with (q/"compose.log").open("wb") as log:
    subprocess.run(["mksquashfs",str(out),str(q/"payload.squashfs"),"-noappend","-all-root","-no-xattrs",
                    "-no-progress","-processors","2","-mkfs-time","0","-all-time","0"],stdout=log,check=True,timeout=120)
img=q/"Diagnostic-Hub-v060-transport-review.AppImage"
with img.open("xb") as stream:
    for part in (rt,q/"payload.squashfs"):
        with part.open("rb") as block: shutil.copyfileobj(block,stream)
with (q/"extract.log").open("wb") as log:
    subprocess.run(["unsquashfs","-o","870904","-processors","2","-d",str(q/"readback"),str(img)],stdout=log,check=True,timeout=90)
assert inventory(q/"readback")==after
assert inventory(f)==before and h(stock_image)==base
assert h(img)=="3029cbedd145f2a49bfa249edbc65245a8920badeaf1fd5a7aeaba72ee449f57", "review image bytes differ from local reviewed build"
img.chmod(0o500)
outrow={"kind":"review_appimage","frozen_source":source,"review_commit":review,"compile_reference_ci":47226554830,
        "frozen_image_sha256":base,"review_image_sha256":h(img),"review_image_bytes":img.stat().st_size,
        "runtime_sha256":runtime,"review_asar_sha256":asar,"outer_members_including_root":len(before),
        "outer_changes":[p],"frozen_unchanged":True,"published":False,"launched":False,"qualified":False}
(q/"receipt.json").write_text(json.dumps(outrow,sort_keys=True,indent=2)+"\n")
print(json.dumps(outrow))
