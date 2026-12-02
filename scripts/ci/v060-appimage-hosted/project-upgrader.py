"""Project the frozen product smoke test into a private controller-only source tree."""
import hashlib
import sys
from pathlib import Path

p = Path(sys.argv[1])
raw = p.read_bytes()
assert hashlib.sha256(raw).hexdigest() == "c3e2685457c833d641f3b19f1fda9ea3246f349e75e68cbb01286f01c2886710"
source = raw.decode()
anchor = "import { createHash }"
result = "        console.log(\n            'Actual portable update passed:"
assert source.count(anchor) == source.count(result) == 1
source = source.replace(anchor, "import { execFileSync } from 'node:child_process';\n" + anchor)
source = source.replace(result, """        const session = await receiver.newBrowserCDPSession();
        const system = await session.send('SystemInfo.getProcessInfo');
        const browser = system.processInfo.filter((p) => p.type === 'browser');
        expect(browser).toHaveLength(1);
        const pid = browser[0]!.id;
        expect(Number.isInteger(pid) && pid > 1).toBe(true);
        execFileSync('/usr/bin/python3', ['-EB', process.env.HUB_NATURAL_CLOSE_SCRIPT!, String(pid),
                    temporary, downloaded, evidence], { stdio: 'inherit', timeout: 22000 });
""" + result)
p.write_text(source)
