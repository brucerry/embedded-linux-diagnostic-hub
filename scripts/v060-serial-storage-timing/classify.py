import json, math, pathlib, sys
r=json.loads(pathlib.Path(sys.argv[1]).read_bytes())
assert r['source']=='d883ccc7af6c95bd2510eda1b1bbe9ab91bee330'
assert r['payload']==34603008 and r['bytes']==34603025 and r['state']=='complete' and r['officialSoakCredit']==0
assert r['sha']=='f7a3b49c6829d42703c6307cd22488f403316c6c8d14b853b6d308b3edf59ae8'
assert r['frames']==2113 and r['storeAppends']>=704
assert r['maxBatchCharged']<=65536 and r['maxBacklog']<=262144
assert r['exportMatches'] is True and r['cleanupVerified'] is True
t=r['completeCycleMs']; assert type(t) in (int,float) and math.isfinite(t) and 0<t<=100000
print('band='+('under-19-8' if t<19800 else 'at-least-19-8'))
