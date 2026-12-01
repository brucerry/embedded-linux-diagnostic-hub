"""Download only exact public inputs for the build-only AppImage qualification."""
import hashlib, json, re, shutil, sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.error import HTTPError
from uuid import uuid4
from urllib.request import Request, HTTPRedirectHandler, build_opener
from urllib.parse import urlsplit

HERE = Path(__file__).resolve().parent
HOSTS = {'registry-1.docker.io','auth.docker.io','production.cloudflare.docker.com',
         'production.cloudfront.docker.com','docker-images-prod.6aa30f8b08e16409b46e0173d6de2f56.r2.cloudflarestorage.com',
         'dl-cdn.alpinelinux.org','github.com','release-assets.githubusercontent.com','codeload.github.com'}
CDN = 'https://dl-cdn.alpinelinux.org/alpine/v3.21'
LIBFUSE_ASSET = 'https://github.com/libfuse/libfuse/releases/download/fuse-3.15.0/fuse-3.15.0.tar.xz'

def allowed(url):
    u = urlsplit(url)
    return u.scheme == 'https' and u.hostname in HOSTS and u.port in (None, 443) and not u.username and not u.password

class Redirect(HTTPRedirectHandler):
    max_redirections = 4

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not allowed(newurl):
            raise ValueError('redirect outside official hosts')
        reply = super().redirect_request(req, fp, code, msg, headers, newurl)
        if reply and urlsplit(req.full_url).hostname != urlsplit(newurl).hostname:
            reply.remove_header('Authorization')
        return reply

def open_public(url, bearer=None):
    assert allowed(url)
    request = Request(url, headers={'Authorization': 'Bearer ' + bearer} if bearer else {})
    return build_opener(Redirect()).open(request, timeout=20)

def open_input(rel, url, bearer=None):
    try:
        return open_public(url, bearer)
    except HTTPError as error:
        if (url == LIBFUSE_ASSET and bearer is None and error.code == 618
                and urlsplit(error.url).hostname == 'release-assets.githubusercontent.com'
                and str(error.reason).strip().lower() == 'jwt:expired'):
            error.close()
            # Request a fresh redirect from GitHub, never replay the expired signed URL.
            print(f'{rel}: expired GitHub release redirect; requesting a fresh one', file=sys.stderr)
            try:
                return open_public(f'{url}?hub-fresh={uuid4().hex}')
            except HTTPError as fresh:
                fresh.close()
                raise RuntimeError(f'{rel}: fresh redirect request failed (HTTP {fresh.code})') from None
        error.close()
        raise RuntimeError(f'{rel}: download failed (HTTP {error.code})') from None

def fetch(out, rel, url, pin, bearer=None):
    dest = out / rel
    dest.parent.mkdir(parents=True, exist_ok=True)
    h = hashlib.sha256()
    count = 0
    with open_input(rel, url, bearer) as response, dest.open('xb') as f:
        assert allowed(response.url)
        for data in iter(lambda: response.read(1<<20), b''):
            count += len(data)
            if count > pin['bytes']:
                raise ValueError(f'input larger than expected: {rel}')
            h.update(data)
            f.write(data)
    if count != pin['bytes'] or h.hexdigest() != pin['sha256']:
        raise ValueError(f'input digest/size mismatch: {rel}')

def main():
    out = Path(sys.argv[1]).resolve(strict=True)
    assert out.is_dir() and not any(out.iterdir())
    pins = json.loads((HERE/'runtime-pin.json').read_bytes())['inputs']
    blob = pins['rootfs.tar.gz']
    with open_public('https://auth.docker.io/token?service=registry.docker.io&scope=repository:library/alpine:pull') as auth:
        info = json.loads(auth.read(16385))
    bearer = info['token']
    assert re.fullmatch(r'[A-Za-z0-9._-]{20,16384}', bearer)
    fetch(out, 'rootfs.tar.gz', 'https://registry-1.docker.io/v2/library/alpine/blobs/sha256:'+blob['sha256'], blob, bearer)
    for repo in ('main','community'):
        index = f'pins/{repo}/x86_64/APKINDEX.tar.gz'
        # The upstream index rotates independently of these frozen package bytes.
        # Preserve its original signature and still verify the pinned snapshot bytes.
        pin = pins[index]
        with (HERE/'signed-indexes'/f'{repo}.tar.gz').open('rb') as snapshot:
            index_bytes = snapshot.read(pin['bytes'] + 1)
        if len(index_bytes) != pin['bytes'] or hashlib.sha256(index_bytes).hexdigest() != pin['sha256']:
            raise ValueError(f'frozen Alpine index digest/size mismatch: {repo}')
        (out/index).parent.mkdir(parents=True)
        with (out/index).open('xb') as staged:
            staged.write(index_bytes)
        shutil.copyfile(out/index, out/f'pins/{repo}/APKINDEX.tar.gz')
    for rel, url in (
        ('offline-inputs-2/fuse-3.15.0.tar.xz', LIBFUSE_ASSET),
        ('offline-inputs-2/squashfuse-0.5.2.tar.gz','https://github.com/vasi/squashfuse/archive/0.5.2.tar.gz'),
    ):
        fetch(out, rel, url, pins[rel])
    rel = 'offline-inputs-2/apk-byte-lock.json'
    data = (HERE/'apk-byte-lock.json').read_bytes()
    assert len(data) == pins[rel]['bytes'] and hashlib.sha256(data).hexdigest() == pins[rel]['sha256']
    (out/rel).write_bytes(data)
    location = out/'pins/repositories.arch'
    location.write_text('file:///pins/main\nfile:///pins/community\n')
    rows = json.loads(data)['packages']
    assert len(rows)==97 and sum(row['archiveBytes'] for row in rows)==225861196
    def apk(row):
        repo, name = row['repo'], row['file']
        assert repo in ('main','community') and re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_.+\-]+\.apk', name)
        rel = f'pins/{repo}/x86_64/{name}'
        assert rel == row['path']
        fetch(out, rel, f'{CDN}/{repo}/x86_64/{name}', {'bytes':row['archiveBytes'], 'sha256':row['sha256']})
    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(apk, rows))
    print('97 official Alpine APKs and all auxiliary inputs match exact digests')

if __name__ == '__main__':
    main()
