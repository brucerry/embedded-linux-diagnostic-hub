"""Diagnostic admission for one exact packaged 33 MiB workload, not a release gate."""
from decimal import Decimal
import json,re,sys
p=sys.argv[1]
def require(x, message):
    if not x:raise ValueError(message)
try:
    with open(p,'rb') as f:raw=f.read(8193)
    require(0<len(raw)<=8192,'receipt size')
    def unique(pairs):
        answer={}
        for key,value in pairs:
            require(key not in answer,'duplicate receipt key')
            answer[key]=value
        return answer
    x=json.loads(raw,parse_float=Decimal,object_pairs_hook=unique,parse_constant=lambda n: (_ for _ in ()).throw(ValueError(n)))
    require(set(x)=={'source','artifactSHA256','payloadBytes','verifiedPayloadSHA256','byteExact',
                    'openedFromPackagedUI','normalExit','chromiumSandbox','roleMode','phaseMs'},'wrong evidence schema')
    require(x['source']=='d883ccc7af6c95bd2510eda1b1bbe9ab91bee330','wrong source')
    require(x['artifactSHA256']=='7229b9e18d6a07f032c84497218533fc43dd5e0e7047ecb1c6d93f08b368d3db','wrong AppImage')
    require(type(x['payloadBytes']) is int and x['payloadBytes']==34603008,'missing required payload')
    require(x['verifiedPayloadSHA256']=='b5e8701486cce57d439e5a6f4c1a0ed99b997e71a4d64e8d0c54c3b5d8312508','fixture payload digest mismatch')
    require(all(x[k] is True for k in ('byteExact','openedFromPackagedUI','normalExit','chromiumSandbox')),'incomplete capture, package or cleanup evidence')
    require(x['roleMode'] in ('normal','forced'),'wrong mode')
    phases=x['phaseMs']
    require(set(phases)=={'start','captureComplete','exportComplete','cleanupComplete'},'phase evidence missing')
    seq=[phases[k] for k in ('start','captureComplete','exportComplete','cleanupComplete')]
    require(all(type(x) in (int,Decimal) and 0<=x<=120000 for x in seq)
            and all(a<b for a,b in zip(seq,seq[1:])), 'nonmonotonic or out-of-bound timestamps')
    elapsed=seq[-1]-seq[0]
except (ValueError,OSError,TypeError,KeyError,RecursionError) as e:
    print('Timing receipt refused: '+str(e),file=sys.stderr);sys.exit(1)
print(json.dumps({'kind':'exact-package-33MiB-diagnostic','elapsedMs':str(elapsed),
                  'phasesMs':{k:str(b-a) for k,a,b in zip(
                      ('capture','export','verificationAndCleanup'),seq,seq[1:])},
                  'diagnosticUnderAverageBudget':elapsed<19800,'formalCaseCredit':0,'releaseAcceptance':False}))
