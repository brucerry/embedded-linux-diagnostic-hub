"""Require two fresh native observations per mode; no release authority."""
import json,pathlib,re,sys
p=pathlib.Path(sys.argv[1])
rows=[]
for mode in ('normal','forced'):
    pair=[]
    for n in (1,2):
        with (p/f'{mode}-{n}.json').open('rb') as f: raw=f.read(16385)
        assert len(raw)<=16384
        x=json.loads(raw)
        assert x['case']=='native-fuse-gui' and x['mode']==mode
        assert x['gcExposed'] is (mode=='forced') and x['releaseAcceptance'] is False
        assert all(x[k] is True for k in ('normalExit','chromiumSandbox','mountReleased'))
        assert all(x['witness'][k] is True for k in ('pidIdentityStable','executableMapped','asarMatched','ffmpegMapped','loaderMapped'))
        assert re.fullmatch(r'[0-9a-f]{64}',x['fingerprint'])
        pair.append(x)
    assert pair[0]['fingerprint']==pair[1]['fingerprint']
    rows.extend(pair)
assert rows[0]['fingerprint']!=rows[2]['fingerprint']
assert len({x['witness']['artifactSHA256'] for x in rows})==1
for seq in ([(x['run']['profile']) for x in rows], [x['run']['mount'] for x in rows],
            [x['witness']['processStartDigest'] for x in rows]):
    assert len(set(seq))==4 and all(re.fullmatch(r'[0-9a-f]{64}',x) for x in seq)
print(json.dumps(dict(modeFingerprintsStable=True,modesDistinct=True,launches=4,
                      assetSHA256=rows[0]['witness']['artifactSHA256'],reviewedPolicy=False,releaseAcceptance=False)))
