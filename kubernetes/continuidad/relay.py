"""Reenvía exclusivamente la página local de nginx. Sin acceso al API de Kubernetes."""
import json
import re
import time
from pathlib import Path
from urllib import request

class Fixed(request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None

opener = request.build_opener(Fixed)
token = Path('/auth/token').read_text().strip()
url = 'https://upt-k0s-control.onrender.com/edge/poll'
headers = {'Authorization':'Bearer '+token, 'Content-Type':'application/json'}
job = {}
while True:
    try:
        ident = job.get('id','health')
        if not re.fullmatch('health|[a-f0-9-]{36}',ident):
            ident = 'health'
        try:
            with opener.open('http://127.0.0.1:8080/?id='+ident,timeout=1) as r:
                body = r.read(240).decode().strip()
            ok = body=='Alta disponibilidad con Kubernetes | nginx | '+ident
        except Exception:
            body,ok = '',False
        data = json.dumps(dict(ok=ok,id=ident,body=body)).encode()
        with opener.open(request.Request(url,data,headers),timeout=13) as r:
            job = json.loads(r.read(256))
    except Exception as e:
        print(type(e).__name__,getattr(e,'code',''),flush=True)
        job = {}
        time.sleep(3)

