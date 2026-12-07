from unittest import TestCase
from comparison import compare,should_open_untouched
class Paths(TestCase):
 def ready(self,route):
    return dict(runtimeBytesMatched=True,normalQuitObserved=True,ownedProcessesGone=True,
                gatekeeperPolicyUnchanged=True,fullInventoryMatched=True,windowObservation="app-window-unresolved",
                outcome="open-unresolved",windowVerified=False,quarantineClass=route,inventorySHA256="a"*64,
                session=(501,10,11),runtimePathDiffers=False)
 def test_classification(self):
    d=self.ready("browser-event-matches"); p=self.ready("none-ever-download")
    self.assertTrue(should_open_untouched(d))
    self.assertEqual(compare(d,p)["result"],"both-unresolved")
    positive=dict(windowObservation="app-window-observed",windowVerified=True,outcome="running-identity-observed")
    self.assertEqual(compare(d,{**p,**positive})["result"],"browser-route-only-unresolved")
    self.assertEqual(compare({**d,**positive},{**p,**positive})["result"],"both-visible")
    self.assertFalse(compare({**d,**positive},{**p,**positive})["releaseAcceptance"])
 def test_fail_closed(self):
    d=self.ready("browser-event-matches"); p=self.ready("none-ever-download")
    for k,v in (("fullInventoryMatched",False),("normalQuitObserved",False),("windowObservation","window-census-unavailable"),
                ("ownedProcessesGone",False),("gatekeeperPolicyUnchanged",False),("quarantineClass","cleared")):
       with self.subTest(k=k):
          self.assertFalse(should_open_untouched({**d,k:v}))
    for k,v in (("inventorySHA256","b"*64),("session",(1,2,3)),("runtimePathDiffers",True),
                ("quarantineClass","cleared"),("windowVerified",True)):
       with self.subTest(k=k):
          self.assertEqual(compare(d,{**p,k:v})["result"],"inconclusive")
