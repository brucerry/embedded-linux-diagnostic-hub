import hashlib, tempfile, unittest
from pathlib import Path
from first_open import check_session, scope, verify_images
from archive_expansion import APP

class FirstOpen(unittest.TestCase):
    def test_session_must_be_fresh_and_quarantine_bound(self):
        s={"sha256":"a","size":1,"payloadIdentity":{"inventorySHA256":"b","files":265}}
        r=dict(archiveSHA256="a",bytes=1,expandedPayloadSHA256="b",expandedPayloadFiles=265,
               appOpened=False,appLaunched=False,externalDownloadProven=False,releaseAcceptance=False,
               gatekeeperQualified=False,archiveUtilityUsed=True,expandedRootModeClass="safe",
               originClass="exact-loopback",quarantineClass="browser-marked",
               expandedBundleQuarantine="browser-event-matches",quarantineEventLinked=True)
        g=lambda:"assessments enabled"
        check_session(s,r,g)
        for key,value in (("appOpened",True),("quarantineEventLinked",False),
                          ("expandedBundleQuarantine","present-unbound"),("archiveSHA256","wrong")):
            with self.subTest(key=key),self.assertRaises(ValueError):
                check_session(s,{**r,key:value},g)

    def test_runtime_relocation_does_not_bypass_byte_match(self):
        with tempfile.TemporaryDirectory() as d:
            b=Path(d).resolve()/APP
            x=b/"Contents/MacOS/Diagnostic Hub"
            r=b/"Contents/Resources/app.asar"
            x.parent.mkdir(parents=True);r.parent.mkdir(parents=True)
            x.write_bytes(b"binary");r.write_bytes(b"payload")
            p=dict(executableSHA256=hashlib.sha256(b"binary").hexdigest(),
                   asarSHA256=hashlib.sha256(b"payload").hexdigest())
            verify_images(b,x,p)
            r.write_bytes(b"modified")
            with self.assertRaisesRegex(ValueError,"open-runtime-digest"):
                verify_images(b,x,p)

    def test_descendants_and_path_scoped_helpers(self):
        b=Path("/tmp/Diagnostic Hub.app")
        rows={10:(1,"t0",str(b)+"/Contents/MacOS/Diagnostic Hub"),11:(10,"t1","helper"),
              12:(11,"t2","grandchild"),13:(1,"t3",str(b)+"/Contents/Frameworks/helper"),
              14:(1,"t4","unrelated")}
        self.assertEqual(set(scope(rows,10,b)),{10,11,12,13})


    def test_browser_session_must_close_before_unique_first_open_call(self):
        import ast, inspect
        from collect_archive import browser_fixture, close_browser_session
        from unittest.mock import Mock
        src=inspect.getsource(browser_fixture)
        calls={n.func.id:n.lineno for n in ast.walk(ast.parse(src))
               if isinstance(n,ast.Call) and isinstance(n.func,ast.Name) and
               n.func.id in ("close_browser_session","observe_first_open")}
        self.assertLess(calls["close_browser_session"],calls["observe_first_open"])
        request=Mock(return_value=None)
        close_browser_session(1234,"/session/example",request)
        request.assert_called_once_with(1234,"DELETE","/session/example")
        with self.assertRaisesRegex(ValueError,"browser-session-close-unverified"):
            close_browser_session(1234,"/session/example",Mock(side_effect=TimeoutError))
        with self.assertRaisesRegex(ValueError,"browser-session-close-response"):
            close_browser_session(1234,"/session/example",Mock(return_value={"not":"empty"}))

    def test_visible_window_observer_requires_same_process_and_exact_outcome(self):
        from first_open import window_observed
        from unittest.mock import Mock
        from subprocess import TimeoutExpired
        p=Path("/tmp/Diagnostic Hub.app")
        probe=Mock(return_value={"outcome":"app-window-observed"})
        self.assertTrue(window_observed(p,42,12345,p,"birth",probe,Mock(return_value="birth")))
        probe.assert_called_once_with(p,"--observe-window","42","12345",str(p),timeout=11)
        self.assertFalse(window_observed(p,42,12345,p,"birth",probe,Mock(side_effect=["birth","other"])))
        self.assertFalse(window_observed(p,42,12345,p,"birth",Mock(return_value={"outcome":"app-window-unresolved"}),Mock(return_value="birth")))
        self.assertFalse(window_observed(p,42,12345,p,"birth",Mock(side_effect=TimeoutExpired("witness",11)),Mock(return_value="birth")))

    def test_diagnostic_success_requires_visible_window_and_full_retirement(self):
        from first_open import require_successful_observation
        passed=dict(outcome="running-identity-observed",attempted=True,runtimeBytesMatched=True,
                    windowVerified=True,normalQuitObserved=True,ownedProcessesGone=True,
                    gatekeeperPolicyUnchanged=True,gatekeeperQualified=False)
        require_successful_observation(passed)
        for k in ("attempted","runtimeBytesMatched","windowVerified","normalQuitObserved","ownedProcessesGone","gatekeeperPolicyUnchanged"):
            with self.subTest(k=k),self.assertRaisesRegex(ValueError,"stock-first-open-unverified"):
                require_successful_observation({**passed,k:False})
        with self.assertRaisesRegex(ValueError,"stock-first-open-unverified"):
            require_successful_observation({**passed,"failure":"unexpected"})

    def test_no_callback_remains_unverified_even_with_launch_events(self):
        from first_open import require_successful_observation
        base=dict(outcome="open-unresolved",callbackReturned=False,attempted=True,
                  runtimeBytesMatched=False,windowVerified=False,normalQuitObserved=False,
                  ownedProcessesGone=False,gatekeeperPolicyUnchanged=True,gatekeeperQualified=False)
        for kind in ("none-visible","one-fresh-candidate","ambiguous"):
            with self.subTest(kind=kind),self.assertRaisesRegex(ValueError,"stock-first-open-unverified"):
                require_successful_observation(base|dict(bundleProcessObservation=kind,
                    launchEventObserved=True,terminationEventObserved=True))

    def test_callbackless_candidate_requires_unambiguous_bundle_and_process(self):
        from first_open import candidate_runtime,require_successful_observation
        b=Path("/tmp/AppTranslocation/example/Diagnostic Hub.app")
        p=b/"Contents/MacOS/Diagnostic Hub"
        base=dict(outcome="open-unresolved",callbackReturned=False,bundleProcessObservation="one-fresh-candidate",
                  runtimeBundleIdentifier="example.hub",pid=100,launchEpochMs=2000,runtimeBundle=str(b),executable=str(p))
        self.assertEqual(candidate_runtime(base,"example.hub",p.name),(100,2000,b,p))
        for k in ("none-visible","ambiguous"):
            self.assertIsNone(candidate_runtime(base|{"bundleProcessObservation":k},"example.hub",p.name))
        for patch in ({"pid":True},{"runtimeBundleIdentifier":"wrong"},{"executable":"/other/Diagnostic Hub"},{"launchEpochMs":0}):
            with self.subTest(patch=patch),self.assertRaises(ValueError):
                candidate_runtime(base|patch,"example.hub",p.name)
        full=dict(attempted=True,runtimeBytesMatched=True,windowVerified=True,normalQuitObserved=True,
                  ownedProcessesGone=True,gatekeeperPolicyUnchanged=True,gatekeeperQualified=False)
        with self.assertRaisesRegex(ValueError,"stock-first-open-unverified"):
            require_successful_observation(base|full)

    def test_window_categories_are_distinct_and_bounded(self):
        from first_open import window_evidence
        from subprocess import TimeoutExpired
        from unittest.mock import Mock
        p=Path("/tmp/Diagnostic Hub.app")
        base=(p,9,11,p,"birth")
        for state in ("app-window-observed","app-window-unresolved","window-census-unavailable","window-identity-unverified"):
            self.assertEqual(window_evidence(*base,Mock(return_value={"outcome":state}),Mock(return_value="birth")),state)
        self.assertEqual(window_evidence(*base,Mock(return_value={"outcome":"private detail"}),Mock(return_value="birth")),"window-observer-invalid-response")
        self.assertEqual(window_evidence(*base,Mock(side_effect=TimeoutExpired("x",11)),Mock(return_value="birth")),"window-observer-timeout")
        self.assertEqual(window_evidence(*base,Mock(return_value={"outcome":"app-window-observed"}),Mock(side_effect=["birth","reused"])),"window-identity-unverified")

    def test_unresolved_window_appkit_class_not_a_window_pass(self):
        from first_open import window_evidence
        from unittest.mock import Mock
        p=Path("/tmp/Diagnostic Hub.app")
        row=dict(outcome="app-window-unresolved",appKitFinished=True,appHidden=False,activationClass="regular")
        details={}
        def read(r, proc):
            return window_evidence(p,9,11,p,"birth",Mock(return_value=r),proc,details=details)
        self.assertEqual(read(row,Mock(return_value="birth")),"app-window-unresolved")
        self.assertEqual(details,dict(appKitFinished=True,appHidden=False,activationClass="regular"))
        details.clear()
        self.assertEqual(read(row|{"appHidden":0},Mock(return_value="birth")),"window-observer-invalid-response")
        self.assertEqual(read(row,Mock(side_effect=["birth","other"])),"window-identity-unverified")
        self.assertFalse(details)
