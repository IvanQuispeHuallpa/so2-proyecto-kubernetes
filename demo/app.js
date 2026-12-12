const $=id=>document.getElementById(id);
const base='https://upt-k0s-control.onrender.com';
let key='', desired, last='', generation=0, sending=false;
function record(text){
  const li=document.createElement('li');
  li.textContent=new Date().toLocaleTimeString()+' · '+text;
  $('log').prepend(li);
  if($('log').children.length>8)$('log').lastChild.remove();
}
function card(id,title,value,ok,detail=''){
  const el=document.createElement('article');
  const b=document.createElement('b'),code=document.createElement('code');
  b.className=ok?'good':'bad';b.textContent=value;code.textContent=detail;
  el.append(title,b,code);$(id).append(el);
}
function lock(){
  $('scale').disabled=$('pause').disabled=true;
}
async function api(path,data){
  const r=await fetch(base+path,{method:data?'POST':'GET',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
    body:data?JSON.stringify(data):undefined,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)});
  if(r.status===401)throw Error('Clave incorrecta.');
  const result=await r.json();
  if(!r.ok)throw Error(typeof result==='string'?result:'Error HTTP '+r.status);
  return result;
}
function show({state:s,fresh,busy,last:result}){
  telemetry(fresh?s:null);
  startEdge();
  lock();
  $('login').hidden=true;$('exit').hidden=false;
  $('panel').hidden=!s;
  if(!s){$('status').textContent='Esperando la primera medición del agente…';return}
  $('status').textContent=(fresh?'Datos reales · ':'Datos antiguos · controles bloqueados · ')+new Date(s.stamp).toLocaleString();
  $('panel').classList.toggle('old',!fresh);
  for(const id of ['stats','control','workers'])$(id).replaceChildren();
  if(!fresh){$('notice').textContent='Telemetría de vilca vencida. La prueba web independiente sigue disponible.';return}
  const n=s.control.filter(Boolean).length;
  card('stats','API de Kubernetes',n+' / 3',n===3,'Controladores preparados');
  card('stats','Acceso por HAProxy',s.api?'Disponible':'Sin respuesta',s.api,'Ruta al API de Kubernetes');
  card('stats','Réplicas disponibles',s.desired?s.ready+' / '+s.desired:'Sin datos',s.ready===s.desired&&!!s.desired);
  const http=s.http.filter(x=>x==='200').length;
  card('stats','Respuestas HTTP 200',http+' / 2',http===2,'Accesos internos a nginx');
  ['huallpa','vilca','bedoya'].forEach((name,i)=>card('control',name,s.control[i]?'● API listo':'○ Sin respuesta',s.control[i]));
  ['cortez2','vm-debian'].forEach((name,i)=>{
    const w=s.workers.find(x=>x.name===name||x.name===['debian-ivan','debian-shadu'][i]);
    card('workers',w?.hostname||['debian-ivan','debian-shadu'][i],w?(w.ok?'● Ready':'○ No listo'):'Sin datos',w?.ok,
      'HTTP '+(s.http[i]||'sin respuesta')+(w?' · '+w.pods.length+(w.pods.length===1?' pod':' pods'):'')+'\n'+(w?.pods.join('\n')||''));
  });
  if(desired!==s.desired && s.desired)$('count').value=String(s.desired);
  desired=s.desired;
  const enabled=fresh&&s.safe&&!busy&&!sending;
  $('scale').disabled=!enabled;
  $('pause').disabled=!enabled||s.ready<2;
  $('notice').textContent=busy?'Solicitud pendiente':s.cooldown?'Recuperación · '+s.cooldown+' s':!enabled?'Operación bloqueada hasta verificar el estado.':s.ready<2?'La pausa requiere dos réplicas disponibles.':'Controles habilitados';
  if(result&&last!==result.id){last=result.id;record(result.message)}
}
async function poll(id){
  try{
    const response=await api('/status');
    if(id!==generation)return;
    show(response);
  }catch(e){
    if(id!==generation)return;
    lock();$('panel').classList.add('old');
    if(!$('lab').hidden)telemetry(null);
    $('status').textContent=e.message==='Clave incorrecta.'?e.message:'Sin conexión. Render puede tardar en iniciar. Reintentando…';
    if(e.message==='Clave incorrecta.'){$('login').hidden=false;return}
  }
  if(id===generation)setTimeout(()=>poll(id),3000);
}
$('login').onsubmit=e=>{
  e.preventDefault();key=$('key').value.trim();$('key').value='';
  $('status').textContent='Conectando con Render…';poll(++generation);
};
$('exit').onclick=()=>location.reload();
async function send(action){
  const question=action==='pause'?'¿Detener el controlador real de vilca durante unos 30 segundos?':'¿Cambiar prod/web a '+action.slice(-1)+' réplicas reales?';
  if(!confirm(question))return;
  sending=true;lock();
  try{record(await api('/action',{action,desired}))}
  catch(e){record(e.message.startsWith('Acción bloqueada')?e.message:'Sin confirmación. Comprueba el estado antes de repetir.')}
  finally{sending=false}
}
$('scale').onclick=()=>send('scale'+$('count').value);
$('pause').onclick=()=>send('pause');
