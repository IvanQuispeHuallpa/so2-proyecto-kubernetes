const readings=[], samples=[];
let batch=0, cancel=false;
const names=['huallpa','vilca','bedoya','debian-ivan','debian-shadu'];
function part(tag,text,cls){
  const el=document.createElement(tag);
  el.textContent=text;
  if(cls)el.className=cls;
  return el;
}
function telemetry(s){
  $('lab').hidden=false;
  $('stamp').textContent=s?'Captura · '+new Date(s.stamp).toLocaleTimeString():'Sin medición reciente';
  $('map').replaceChildren();
  $('history').classList.toggle('old',!s);
  if(!s)return;
  names.forEach((name,i)=>{
    const w=s.workers.find(x=>x.hostname===name||x.name===name);
    const ok=i<3?s.control[i]:w?.ok;
    const tile=part('div','');
    tile.append(part('small',i<3?'Controlador':'Trabajador'),part('b',name),
      part('span',i<3?(ok?'● API listo':'○ Sin respuesta'):w?(ok?'● Ready':'○ No listo'):'Sin datos',ok?'good':'bad'));
    if(w)tile.append(part('div','▣ '.repeat(w.pods.length)+' · '+w.pods.length+' pods web'));
    $('map').append(tile);
  });
  if(readings.at(-1)?.stamp===s.stamp)return;
  readings.push(s);
  if(readings.length>40)readings.shift();
  $('history').replaceChildren();
  for(const [label,get,max] of [['API listos',x=>x.control.filter(Boolean).length,3],['Réplicas web',x=>x.desired?x.ready:null,x=>x.desired],['HTTP 200',x=>x.http.filter(v=>v==='200').length,2]]){
    const row=part('div','', 'trend'), strip=part('div','');
    for(const x of readings){
      const m=typeof max==='function'?max(x):max;
      const v=get(x),item=part('i','');
      item.style.height=Math.max(10,Math.min(100,100*v/(m||1)))+'%';
      item.style.background=v===null?'#a5b4c3':v===m?'#087b71':'#d97706';
      item.title=new Date(x.stamp).toLocaleTimeString()+' · '+label+' '+(v===null?'sin datos':v+'/'+m);
      strip.append(item);
    }
    row.append(part('span',label),strip,part('b',get(s)===null?'—':get(s)+' / '+(typeof max==='function'?max(s):max)));
    $('history').append(row);
  }
}
function plot(rows){
  const good=rows.filter(x=>x.status===200);
  const avg=good.length?Math.round(good.reduce((sum,x)=>sum+x.ms,0)/good.length)+' ms':'—';
  $('summary').textContent=good.length+' de '+rows.length+' HTTP 200 · Media de éxitos '+avg+' · '+new Set(good.map(x=>x.node).filter(Boolean)).size+' nodos identificados';
  const peak=Math.max(1,...rows.map(x=>x.ms));
  $('chart').replaceChildren();
  for(const x of rows){
    const line=part('div','','measure'),bg=part('div',''),fill=part('i','');
    fill.style.width=100*x.ms/peak+'%';
    if(x.status!==200)fill.style.background='#b84530';
    bg.append(fill);
    line.append(part('span',x.node||'Sin identificar'),bg,part('span',x.ms+' ms · '+(x.status||'Error')));
    $('chart').append(line);
  }
  const x=rows.at(-1);
  $('detail').textContent=x.error|| (x.service==='wordpress'?(x.backup?'Última lectura por la réplica de respaldo.':'Última lectura sin señal de respaldo.'):'Respuesta de nginx recibida por Render.');
  $('csv').disabled=false;
}
$('start').onclick=async()=>{
  const service=$('service').value, count=Number($('amount').value),rows=[];
  batch++;cancel=false;
  for(const id of ['service','amount','start'])$(id).disabled=true;
  $('stop').disabled=false;
  $('chart').replaceChildren();$('detail').textContent='';$('summary').textContent='Consultando '+service+'…';
  try{
    for(let i=0;i<count&&!cancel;i++){
      const x={batch,time:new Date().toISOString(),service,status:0,node:'',backup:false};
      const t=performance.now();
      try{
        if(service==='wordpress')Object.assign(x,await api('/wordpress'));
        else{
          const r=await fetch(base+'/web',{cache:'no-store',signal:AbortSignal.timeout(13000)});
          x.status=r.status;x.node=r.headers.get('X-UPT-Node');
          if(!r.ok||!(await r.text()).includes('nginx'))throw Error('Respuesta nginx sin confirmar');
        }
        if(!names.includes(x.node))x.node='';
      }catch(e){x.error=e.message;x.node='';if(x.status===200)x.status=0}
      x.ms=Math.round(performance.now()-t);
      rows.push(x);samples.push(x);plot(rows);
    }
  }finally{
    for(const id of ['service','amount','start'])$(id).disabled=false;
    $('stop').disabled=true;
  }
};
$('stop').onclick=()=>{cancel=true;$('stop').disabled=true};
$('csv').onclick=()=>{
  const data=['serie,utc,servicio,http,nodo,ms,cabecera_respaldo',...samples.map(x=>[x.batch,x.time,x.service,x.status||'error',x.node,x.ms,x.service==='wordpress'&&x.status?(x.backup?'si':'no'):''].join(','))];
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([data.join('\r\n')],{type:'text/csv'}));
  a.download='pruebas-k0s-'+Date.now()+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
};
$('focus').onclick=()=>{
  const on=document.body.classList.toggle('presenting');
  $('focus').textContent=on?'Mostrar controles':'Modo exposición';
};
