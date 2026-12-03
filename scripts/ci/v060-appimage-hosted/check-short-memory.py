"""Validate bounded, diagnostic-only Linux memory observations."""
import json,pathlib,re,sys
root=pathlib.Path(sys.argv[1])
rows=[]
for mode in ('normal','forced'):
    with (root/(mode+'-1.json')).open('rb') as f: raw=f.read(16385)
    assert 0<len(raw)<=16384
    row=json.loads(raw)
    s=row['shortMemory']
    assert row['case']=='native-fuse-gui' and row['mode']==mode
    assert row['gcExposed'] is (mode=='forced') and row['releaseAcceptance'] is False
    assert all(row[k] is True for k in ('normalExit','chromiumSandbox','mountReleased'))
    assert all(row['witness'][k] is True for k in ('pidIdentityStable','executableMapped','asarMatched','ffmpegMapped','loaderMapped'))
    assert s['reviewedPolicy'] is False and s['scope']=='main-and-primary-renderer-only'
    assert type(s['cases']) is int and s['cases']==3 and len(s['samples'])==3
    assert type(s['gcInvocations']) is int and s['gcInvocations']==(3 if mode=='forced' else 0)
    for sample in s['samples']:
        assert set(sample)=={'mainRSS','mainPeak','rendererRSS','rendererPeak'}
        assert all(type(i) is int and 0<i<=2**63-1 for i in sample.values())
        assert sample['mainRSS']<=sample['mainPeak'] and sample['rendererRSS']<=sample['rendererPeak']
    assert len(s['processCensus'])==2
    for c in s['processCensus']:
        assert c['electronMetricsWithinObservedTree'] is True and c['primaryRendererMatched'] is True
        assert type(c['visibleProcesses']) is int and 2<=c['visibleProcesses']<=32
        assert type(c['electronReported']) is int and 2<=c['electronReported']<=c['visibleProcesses']
        assert type(c['rssSumBytes']) is int and c['rssSumBytes']>0
        assert c['wholeAppShutdownQualified'] is False and c['aggregateUniqueBytesNotMeasured'] is True
    rows.append(row)
for field in ('profile','mount'):
    assert rows[0]['run'][field]!=rows[1]['run'][field]
for k in ('processStartDigest','artifactSHA256'):
    assert all(re.fullmatch(r'[a-f0-9]{64}',x['witness'][k]) for x in rows)
assert rows[0]['witness']['processStartDigest']!=rows[1]['witness']['processStartDigest']
assert rows[0]['witness']['artifactSHA256']==rows[1]['witness']['artifactSHA256']
print(json.dumps(dict(shortDiagnosticVerified=True,launches=2,cyclesPerMode=3,scope='main-and-primary-renderer-only',
                      artifactSHA256=rows[0]['witness']['artifactSHA256'],releaseAcceptance=False)))
