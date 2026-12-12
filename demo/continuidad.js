const edge=$('edge');
const out=$('outcome');
let edgeLast=0,watching=false;
function paint(data){
  if(!data.nodes)throw Error('Sin datos');
  edge.hidden=false;
  $('origins').replaceChildren();
  const available=data.nodes.filter(n=>n.up&&!n.excluded);
  $('total').textContent=available.length+' / 5';
  $('edgeTime').textContent=data.remaining?'Prueba activa · '+data.remaining+' s restantes':'Distribución automática';
  for(const n of data.nodes){
    const option=Array.from($('survivor').options).find(o=>o.value===n.name);
    if(option)option.disabled=!n.up;
    card('origins',n.name,!n.up?'Sin enlace':n.excluded?'Fuera de ruta':'En servicio',
      n.up&&!n.excluded,n.served+' respuestas');
  }
  $('run').disabled=!!data.remaining||available.length!==5;
  $('restore').disabled=!data.remaining;
  $('probe').disabled=!available.length;
  edgeLast=Date.now();
}
async function updateEdge(){
  try{paint(await api('/edge/status'))}
  catch{
    if(Date.now()-edgeLast>7000){
      $('edgeTime').textContent='Sin datos recientes';
      $('total').textContent='—';
      $('origins').replaceChildren();
      $('run').disabled=$('probe').disabled=$('restore').disabled=true;
    }
  }
}
function startEdge(){
  if(watching)return;
  watching=true;edge.hidden=false;
  const pollEdge=async()=>{await updateEdge();setTimeout(pollEdge,3000)};
  pollEdge();
}
async function testWeb(){
  $('probe').disabled=true;
  out.textContent='Consultando nginx…';
  const t=performance.now();
  try{
    const r=await fetch(base+'/web',{cache:'no-store',signal:AbortSignal.timeout(13000)});
    const node=r.headers.get('X-UPT-Node'),body=await r.text();
    if(!r.ok||!node||!body.includes('nginx'))throw Error('HTTP '+r.status);
    out.textContent='HTTP 200 · '+node+' · '+Math.round(performance.now()-t)+' ms · '+new Date().toLocaleTimeString();
  }catch(e){out.textContent='Sin respuesta confirmada · '+e.message}
  await updateEdge();
}
async function routeTo(name){
  $('run').disabled=true;
  try{
    const r=await api('/edge/test',{name});
    if(!r.nodes)throw Error(String(r));
    paint(r);await testWeb();
  }catch(e){out.textContent=e.message;await updateEdge()}
}
$('probe').onclick=testWeb;
$('run').onclick=()=>{
  const name=$('survivor').value;
  if(confirm('¿Enviar todo el tráfico de /web únicamente a '+name+' durante 30 segundos?'))routeTo(name);
};
$('restore').onclick=()=>routeTo(null);
