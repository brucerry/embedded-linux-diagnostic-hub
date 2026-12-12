"""Bounded passive stock-to-control registry preflight in the same guest."""
from read_registry_ownership import scope
from passive_atspi import init, desktop, children

def prove_empty():
    scope()
    if init() not in (0,1):
        raise ValueError("registry init failed")
    root=desktop(0)
    if not root or sum(1 for _ in children(root,8))!=0:
        raise ValueError("registry is unavailable or not empty")
    return "GUEST_PRIVATE_REGISTRY_EMPTY"

if __name__=="__main__":
    print(prove_empty(),flush=True)
