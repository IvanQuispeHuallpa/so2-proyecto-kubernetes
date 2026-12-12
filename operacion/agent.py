import concurrent.futures as cf
import json
import subprocess
import time
import urllib.request
from pathlib import Path

URL = 'https://upt-k0s-control.onrender.com/agent'
K = ['/usr/local/bin/k0s', 'kubectl', '--request-timeout=4s']
API = K + ['--server=https://10.203.77.21:6443']
COOL = Path('/var/lib/upt-agent/until')
TOKEN = Path('/etc/upt-agent/token')
POOL = cf.ThreadPoolExecutor(6)


def run(args):
    return subprocess.check_output(args, timeout=9, stderr=subprocess.DEVNULL, text=True).strip()


def probe(n):
    try:
        ip = '10.203.77.' + str(n)
        if n in (11,12,13,21):
            return run(K + ['--server=https://'+ip+':6443','get','--raw=/readyz']) == 'ok'
        return run(['curl','-s','--max-time','3','-o','/dev/null','-w','%{http_code}',
                    'http://10.203.77.'+str(n-100)+':30080/'])
    except Exception:
        return False


def sample():
    s = dict(stamp=int(time.time()*1000),safe=False,workers=[],ready=0,desired=0)
    futures = [POOL.submit(probe,n) for n in (11,12,13,21,121,122)]
    try:
        items = json.loads(run(API+['-n','prod','get','deployments,nodes,pods','-o','json']))['items']
        d = next(x for x in items if x['kind']=='Deployment' and x['metadata']['name']=='web')
        s.update(desired=d['spec']['replicas'],ready=d['status'].get('availableReplicas',0))
        for legacy, name in (('cortez2','debian-ivan'),('vm-debian','debian-shadu')):
            node = next(x for x in items if x['kind']=='Node' and x['metadata']['name'].split('.')[0]==name)
            ok = any(c['type']=='Ready' and c['status']=='True' for c in node['status']['conditions'])
            pods = [p['metadata']['name'] for p in items if p['kind']=='Pod' and
                    p['metadata'].get('labels',{}).get('app')=='web' and
                    p['spec'].get('nodeName')==node['metadata']['name'] and not p['metadata'].get('deletionTimestamp')]
            s['workers'].append(dict(name=legacy,hostname=name,ok=ok,pods=pods))
        s['stable'] = (d['status'].get('observedGeneration')==d['metadata']['generation'] and
                       s['ready']==s['desired']==d['status'].get('updatedReplicas'))
    except Exception:
        s['stable'] = False
    a,b,c,s['api'],x,y = [f.result() for f in futures]
    s.update(control=[a,b,c],http=[x,y])
    s['cooldown'] = max(0,int(float(COOL.read_text())-time.time())) if COOL.exists() else 0
    s['safe'] = (all([a,b,c,s['api'],s['stable']]) and len(s['workers'])==2 and
                 all(w['ok'] for w in s['workers']) and x==y=='200' and s['cooldown']==0)
    return s


def apply(order):
    s = sample()
    action = order['action']
    remaining = order['expires']-time.time()*1000
    if not s['safe'] or s['desired']!=order['desired'] or not 0<remaining<=32000:
        return 'Orden caducada o estado no estable.'
    if action=='pause' and s['ready']>=2:
        # Prueba de escritura de admisión sin persistir objetos.
        run(API+['-n','prod','create','configmap','upt-test-'+str(time.time_ns()),'--dry-run=server'])
        COOL.write_text(str(time.time()+100))
        unit = 'upt-recover-'+str(time.time_ns())
        run(['systemd-run','--unit='+unit,'--on-active=30s','--timer-property=AccuracySec=1s',
             '/usr/bin/systemctl','start','k0scontroller'])
        run(['systemctl','is-active',unit+'.timer'])
        run(['systemctl','stop','--no-block','k0scontroller'])
        return 'Parada de vilca solicitada. Reinicio programado en 30 s.'
    if action in ('scale1','scale2','scale3','scale4'):
        COOL.write_text(str(time.time()+12))
        run(API+['-n','prod','scale','deployment/web','--current-replicas='+str(s['desired']),'--replicas='+action[-1]])
        return 'Cambio aceptado a '+action[-1]+' réplicas.'
    return 'Operación no permitida.'


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args):
        return None


if __name__=='__main__':
    opener = urllib.request.build_opener(NoRedirect)
    headers = {'Authorization':'Bearer '+TOKEN.read_text().strip(),'Content-Type':'application/json'}
    result = None
    while True:
        try:
            state = sample()
            state['result'] = result
            req = urllib.request.Request(URL,json.dumps(state).encode(),headers)
            with opener.open(req,timeout=15) as res:
                order = json.loads(res.read(4096))
            if order and (not result or result['id']!=order['id']):
                result = dict(id=order['id'],message='No se pudo confirmar la operación. Verifica el estado.')
                result['message'] = apply(order)
                print(result,flush=True)
                continue
        except Exception as e:
            print(type(e).__name__,getattr(e,'code',''),flush=True)
        time.sleep(4)

