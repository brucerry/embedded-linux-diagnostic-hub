from witness_projection import public_window_evidence, observe_bracket
from unittest import TestCase, main
class Checks(TestCase):
 def test_receipt_dimensions(self):
    for outcome, wanted in [('app-window-observed','observed'),('app-window-unresolved','unresolved'),('window-census-unavailable','unavailable'),('window-identity-unverified','identity-unverified')]:
       d=public_window_evidence(dict(outcome=outcome,appKitFinished=False),True,'/raw/a','/raw/b',dict(outcome='open-unresolved'))
       self.assertEqual(d['windowStatus'],wanted)
       self.assertIs(d['appKitFinished'],False)
       self.assertEqual(d['runtimePathClass'],'different-runtime-path')
       self.assertNotIn('/raw',repr(d))
 def test_invalid_flag_and_identity(self):
    for row,stable in [(dict(outcome='app-window-observed',appKitFinished=0),True),(dict(outcome='app-window-observed'),False),(dict(outcome='unknown'),True)]:
       with self.assertRaises(ValueError): public_window_evidence(row,stable,'a','a',{})
 def test_bracket_truth(self):
    good=dict(identity='exact',runtimeBytesMatched=True,policyUnchanged=True,cleanQuit=True,ownedProcessesGone=True,launchCallbackObserved=True,windowStatus='observed',session='local',sha256='a'*64)
    target={**good,'externalQuarantineLinked':True,'windowStatus':'unresolved'}
    for a,b,c,order,want in [
       (good,target,good,'abc','window-not-observed'),
       ({**good,'windowStatus':'unavailable'},target,good,'a','inconclusive-leading'),
       (good,{**target,'cleanQuit':False},good,'ab','inconclusive-target'),
       (good,target,{**good,'sha256':'b'*64},'abc','inconclusive-trailing'),
       (good,{**target,'windowStatus':'unavailable'},good,'abc','inconclusive-observer'),
    ]:
       seen=[]
       def part(k,v):
          def f(): seen.append(k); return v
          return f
       self.assertEqual(observe_bracket(part('a',a),part('b',b),part('c',c),lambda:'local'),dict(result=want,firstOpenQualified=False))
       self.assertEqual(''.join(seen),order)
if __name__=='__main__': main()
