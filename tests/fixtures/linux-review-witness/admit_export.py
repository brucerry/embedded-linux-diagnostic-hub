"""Test-controller only. Reject ambiguous accessible export controls."""
from dataclasses import dataclass

NAME = "Download QA results"

@dataclass(frozen=True)
class Observation:
    pid: int
    name: str
    role: str
    enabled: bool
    showing: bool
    actions: tuple

def admit_export(observations, owner_pid, expected_identity, identity_now):
    if type(owner_pid) is not int or owner_pid <= 1:
        raise ValueError("invalid owner")
    if not expected_identity or identity_now(owner_pid) != expected_identity:
        raise ValueError("process identity changed")
    matching = [node for node in observations if node.name == NAME]
    if len(matching) != 1:
        raise ValueError("missing or ambiguous export control")
    node = matching[0]
    if (node.pid != owner_pid or node.role != "push button" or node.enabled is not True
            or node.showing is not True or node.actions != ("press", "showContextMenu")):
        raise ValueError("unexpected export control")
    if identity_now(owner_pid) != expected_identity:
        raise ValueError("process identity changed")
    return node.actions.index("press")
