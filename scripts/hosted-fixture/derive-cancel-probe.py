"""Derive an explicitly cancel-only probe from the exact frozen PTY reader."""
import ast
import hashlib
from pathlib import Path
import sys

PIN = "905e047c66bdb7367205c610a0e43fd3e90b5ea4fa03d9256c3c889e36971a2a"


def derive(raw):
    assert hashlib.sha256(raw).hexdigest() == PIN
    source = raw.decode("utf8")
    edits = [
        ("    operation = request['operation']\n    require", "    operation = request['operation']\n"
         "    require(operation == 'install' and not update_c, 'PTY_CANCEL_ONLY')\n    require"),
        ("    consent = False", "    cancel_sent = False"),
        ("if not consent and expected_review", "if not cancel_sent and expected_review"),
        ("require(os.write(master, b'apply no-menu\\n') == 14, 'PTY_CONSENT_WRITE')",
         "require(os.write(master, b'\\n') == 1, 'PTY_CANCEL_WRITE')"),
        ("                    consent = True", "                    cancel_sent = True"),
        ("    if not consent:", "    if not cancel_sent:"),
        ("os.WEXITSTATUS(status) == 0 and consent,", "os.WEXITSTATUS(status) == 1 and cancel_sent,"),
        ("    result = {'operation': operation, 'helperExit': 0,", "    require(b'Linux setup cancelled before changes.' in output, 'PTY_CANCEL_ACK')\n"
         "    result = {'operation': operation, 'helperExit': 1,"),
        ("'consentSent': consent,", "'consentSent': False, 'cancelSent': cancel_sent,"),
    ]
    for before, after in edits:
        assert source.count(before) == 1, before
        source = source.replace(before, after)
    tree = ast.parse(source)
    writes = [x for x in ast.walk(tree) if isinstance(x, ast.Call)
              and isinstance(x.func, ast.Attribute) and x.func.attr == "write"
              and x.args and isinstance(x.args[0], ast.Name) and x.args[0].id == "master"]
    assert len(writes) == 1 and isinstance(writes[0].args[1], ast.Constant) and writes[0].args[1].value == b"\n"
    return source.encode()


if __name__ == "__main__":
    assert len(sys.argv) == 3
    source, output = map(Path, sys.argv[1:])
    with output.open("xb") as out:
        out.write(derive(source.read_bytes()))
