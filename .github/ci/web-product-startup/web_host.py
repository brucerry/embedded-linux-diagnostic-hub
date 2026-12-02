"""Serve only checked Web ZIP assets on private loopback; no shell downloads or Gateway."""
import hashlib, http.server, io, json, pathlib, re, threading, zipfile

def serve():
    pin=json.loads(pathlib.Path('/expected.json').read_text())
    raw=pathlib.Path('/input.zip').read_bytes()
    sha=hashlib.sha256(raw).hexdigest()
    assert sha==pin['archive']['sha256']=='52d999bc69ee212064e8a77a21f8b60a2c9b1b336da4595363665c7e867f6a43'
    assert len(raw)==pin['archive']['bytes']==474308
    allow={}
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        assert set(z.namelist())=={e['path'] for e in pin['payload']}
        for e in pin['payload']:
            member=e['path']; data=z.read(member)
            assert len(data)==e['bytes'] and hashlib.sha256(data).hexdigest()==e['sha256']
            if re.fullmatch(r'index\.html|app-icon\.(?:svg|ico|png)|assets/[A-Za-z0-9_.-]+\.(?:js|css)', member):
                allow['/'+member]=data
    served=[]
    kinds={'html':'text/html; charset=utf-8','js':'text/javascript; charset=utf-8',
           'css':'text/css; charset=utf-8','svg':'image/svg+xml','png':'image/png','ico':'image/x-icon'}
    class Handler(http.server.BaseHTTPRequestHandler):
        def log_message(self,*args): pass
        def do_GET(self):
            if self.path not in allow or self.headers.get('Host') != '127.0.0.1:'+str(self.server.server_port):
                self.send_error(404)
                return
            src=allow[self.path]
            self.send_response(200)
            self.send_header('Content-Type',kinds[self.path.rsplit('.',1)[-1]])
            self.send_header('Content-Length',str(len(src)))
            self.send_header('Cache-Control','no-store')
            self.send_header('X-Content-Type-Options','nosniff')
            self.end_headers()
            self.wfile.write(src)
            assert len(served)<100
            served.append(self.path)

    server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Handler)
    thread=threading.Thread(target=server.serve_forever, kwargs={'poll_interval':.05},daemon=True)
    thread.start()
    return server, thread, served, sha
