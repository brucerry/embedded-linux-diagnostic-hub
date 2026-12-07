"""Bind macOS 26 actual runner versions before any app launch."""
import json,os,platform,re,subprocess
from pathlib import Path
from collect_venue import require_public_first_open_job

def parse(os_version,browser,driver,build):
    if not re.fullmatch(r"26\.[0-9]{1,2}(?:\.[0-9]{1,2})?",os_version):
        raise ValueError("wrong-macos-major")
    if not re.fullmatch(r"[0-9]{1,4}(?:\.[0-9]{1,5}){3}",browser) or browser!=driver:
        raise ValueError("unmatched-browser-tools")
    if not re.fullmatch(r"[0-9A-Z]{4,12}[a-z]?",build):
        raise ValueError("unverified-macos-build")
    return dict(osVersion=os_version,osBuild=build,chromeForTesting=browser,chromeDriver=driver)

def read(*args):
    a=subprocess.run(args,capture_output=True,check=True,timeout=5)
    if a.stderr or not 0<len(a.stdout)<=512:
        raise ValueError("unverified-venue-version")
    return a.stdout.decode("ascii").strip()

def main():
    require_public_first_open_job(os.environ)
    if platform.system()!="Darwin" or platform.machine()!="arm64":
        raise ValueError("wrong-macos-venue")
    cr=Path("/Applications/Google Chrome for Testing.app")
    driver=Path("/usr/local/share/chromedriver-mac-arm64/chromedriver")
    archive=Path("/System/Library/CoreServices/Applications/Archive Utility.app")
    if not (cr.is_dir() and os.access(driver,os.X_OK) and archive.is_dir()):
        raise ValueError("required-venue-tool-unavailable")
    c=read("/usr/libexec/PlistBuddy","-c","Print :CFBundleShortVersionString",str(cr/"Contents/Info.plist"))
    d=read(str(driver),"--version").split(None,2)
    if len(d)<2 or d[0]!="ChromeDriver":
        raise ValueError("unverified-driver")
    obs=parse(read("/usr/bin/sw_vers","-productVersion"),c,d[1],read("/usr/bin/sw_vers","-buildVersion"))
    print("::notice title=Verified macOS 26 runner provenance::"+json.dumps(obs,sort_keys=True))
if __name__=="__main__":main()
