"""Offline, bounded projection of already identity-bound native process censuses."""
from pathlib import PurePosixPath

def project(before, after, *, pid, root, bundle, renderer, gpu):
    if type(pid) is not int or pid <= 1 or root[1] != str(bundle/"Contents/MacOS"/bundle.stem):
        raise ValueError("root-shape")
    base = bundle/"Contents/Frameworks"
    roles = {"renderer":renderer,"gpu":gpu}
    if renderer == gpu or any(not isinstance(v,PurePosixPath) or not v.is_relative_to(base)
                              or ".." in v.parts for v in roles.values()):
        raise ValueError("role-path")
    for census in (before,after):
        if len(census)>8192 or pid not in census or census[pid][1:] != root:
            raise ValueError("root-not-stable")
    def rooted(census, p):
        seen = set()
        for _ in range(32):
            if p == pid:
                return True
            if p not in census or p in seen:
                return False
            seen.add(p)
            p = census[p][0]
        return False
    result = {}
    for label,path in roles.items():
        samples = [{p:row[1] for p,row in rows.items()
                    if row[2] == str(path) and rooted(rows,p)} for rows in (before,after)]
        if set(samples[0].items()) & set(samples[1].items()):
            result[label] = "stable-owned-helper-observed"
        elif any(samples):
            result[label] = "transient-or-identity-changed"
        else:
            result[label] = "not-observed-in-two-censuses"
    return {"kind":"macos-native-startup-helper-observation",**result,"firstOpenQualified":False}
