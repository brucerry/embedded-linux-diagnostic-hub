"""Emit exactly one bounded non-sensitive reason for fixture admission failure."""
def diagnose(load,admit,verify_count):
    try: ready,registry=load()
    except (ImportError,OSError,AttributeError): return "loader"
    try: admit()
    except (KeyError,OSError,ValueError): return "session_socket"
    try:
        if not ready(): return "lib_init"
    except Exception:return "lib_init"
    try: count=registry()
    except Exception:return "registry_query"
    return verify_count(count)
def count_code(count):
    if type(count) is not int or count<0:return "registry_count"
    return "registry_nonempty" if count else "ready"
