"""Same-job build comparison; no file or launch policy changes."""
import json, os, re, stat, subprocess
from pathlib import Path
from comparison import compare, should_open_untouched
from collect_venue import guard

BRANCH="refs/heads/ci/v060-macos27-untouched-route-pair-20261207"

def admission(env, original):
    guard(env.get("GITHUB_REPOSITORY")=="brucerry/embedded-linux-diagnostic-hub" and
          env.get("GITHUB_REF")==BRANCH and env.get("GITHUB_RUN_ATTEMPT")=="1" and env.get("GITHUB_EVENT_NAME")=="push"
          and env.get("RUNNER_ENVIRONMENT")=="github-hosted" and env.get("RUNNER_OS")=="macOS" and
          env.get("RUNNER_ARCH")=="ARM64","comparison-venue")
    want=Path(env["GITHUB_WORKSPACE"]).resolve(strict=True)/"release/mac-arm64/Diagnostic Hub.app"
    guard(original==want and original.resolve(strict=True)==original and original.is_dir(),"comparison-original-path")

def gui_facts():
    uid=os.getuid()
    s=os.stat("/dev/console")
    guard(uid!=0 and s.st_uid==uid and stat.S_ISCHR(s.st_mode),"comparison-gui")
    subprocess.run(("/bin/launchctl","print",f"gui/{uid}"),stdout=subprocess.DEVNULL,
                   stderr=subprocess.DEVNULL,check=True,timeout=3)
    return (uid,s.st_dev,s.st_ino,s.st_rdev)

def inventory(bundle, expected):
    node=Path(os.environ["HUB_NODE"])
    guard(node.is_absolute() and os.access(node,os.X_OK),"comparison-node")
    proc=subprocess.run((str(node),str(Path(__file__).with_name("verify-runtime-inventory.mjs").resolve(strict=True)),
                        str(bundle)),input=json.dumps(expected).encode("ascii"),capture_output=True,timeout=25,check=True)
    guard(not proc.stderr and 0<len(proc.stdout)<=65,"comparison-runtime-inventory")
    sha=proc.stdout.decode("ascii").strip()
    guard(re.fullmatch("[a-f0-9]{64}",sha) and sha==expected["inventorySHA256"],"comparison-runtime-inventory")
    return sha

def run_pair(download, original_open):
    if not should_open_untouched(download):
        return dict(result="inconclusive",releaseAcceptance=False)
    return compare(download,original_open())
