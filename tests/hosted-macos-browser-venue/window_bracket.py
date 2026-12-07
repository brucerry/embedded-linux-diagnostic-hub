"""Lead/target/tail wiring; CI-only and no release verdict."""
import json, os, subprocess
from pathlib import Path
from collect_venue import browser_fixture, require_public_first_open_job
from known_good import gui_facts, run_control, signature
from public_first_open import open_public
from witness_projection import observe_bracket

def gate():
    return subprocess.run(("/usr/sbin/spctl","--status"),capture_output=True,text=True,
                          check=True,timeout=3).stdout.strip()

def main():
    require_public_first_open_job(os.environ)
    bundle=Path(os.environ["HUB_PUBLIC_FIRST_OPEN_CONTROL"])
    witness=Path(os.environ["HUB_PUBLIC_FIRST_OPEN_WITNESS"])
    session=gui_facts()
    baseline=tuple(signature(bundle))
    def good(): return run_control(bundle,witness,baseline,session,gui_facts,gate)
    def published():
        download,row=browser_fixture(post_download=open_public)
        return dict(row,session=gui_facts(),identity="exact" if row.get("runtimeBytesMatched") else "unverified",
                    externalQuarantineLinked=row.get("quarantineEventLinked") is True,
                    cleanQuit=row.get("normalQuitObserved") is True)
    outcome=observe_bracket(good,published,good,gui_facts)
    print("::notice title=Same-session window calibration::"+json.dumps(outcome,sort_keys=True),flush=True)
    if outcome["result"].startswith("inconclusive"):
        raise SystemExit(1)

if __name__=="__main__":
    main()
