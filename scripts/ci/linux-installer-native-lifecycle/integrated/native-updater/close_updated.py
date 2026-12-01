import os
import sys
sys.path.insert(0, "/work")
from x11_delete import select,request_delete
t='Diagnostic Hub · Embedded Linux'
windows=select(os.environ,t)
assert len(windows)==1
request_delete(os.environ,windows[0])
