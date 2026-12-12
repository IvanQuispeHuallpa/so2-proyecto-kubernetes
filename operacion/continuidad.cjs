'use strict';
const crypto = require('node:crypto');
const hashes = require('./nodos.json');
const names = Object.keys(hashes);
const nodes = new Map(names.map(n=>[n,{seen:0,ok:false,served:0}]));
const waiting = new Map();
let experiment=null, cursor=0, active=0;
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const live=n=>n.ok && Date.now()-n.seen<14500;
const excluded=name=>experiment && experiment.end>Date.now() && experiment.name!==name;
function snapshot(){
  if(experiment && experiment.end<=Date.now())experiment=null;
  return {nodes:names.map(name=>{
    const n=nodes.get(name);
    return {name,up:live(n),excluded:!!excluded(name),seen:n.seen,served:n.served};
  }),remaining:experiment?Math.ceil((experiment.end-Date.now())/1000):0};
}
async function send(){
  const start=Date.now(), tried=new Set();
  while(Date.now()-start<8500){
    let found=false;
    for(let i=0;i<names.length;i++){
      const name=names[cursor++%names.length], n=nodes.get(name);
      if(!n.poll || !live(n) || excluded(name) || tried.has(name))continue;
      found=true;
      tried.add(name);
      const id=crypto.randomUUID();
      const done=new Promise(resolve=>waiting.set(id,{name,resolve}));
      n.poll({id});
      const body=await Promise.race([done,sleep(2200)]);
      waiting.delete(id);
      if(body && !excluded(name)){
        n.served++;
        return {name,body,ms:Date.now()-start};
      }
      n.ok=false;
      break;
    }
    if(!found)await sleep(80);
  }
}
module.exports=async(req,res,reply,operator)=>{
  if(req.url==='/web' && req.method==='GET'){
    if(active>=12)return reply(429,'Servicio ocupado');
    active++;
    try{
      const result=await send();
      if(!result)return reply(503,'Sin respuesta de nginx');
      res.writeHead(200,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store',
        'X-UPT-Node':result.name,'X-UPT-Ms':String(result.ms),'Access-Control-Expose-Headers':'X-UPT-Node, X-UPT-Ms'});
      res.end(result.body+'\nNodo: '+result.name+'\n');
    }finally{active--}
    return;
  }
  const hash=crypto.createHash('sha256').update((req.headers.authorization||'').replace(/^Bearer /,'')).digest('hex');
  const agent=names.find(n=>hashes[n]===hash);
  if(!agent && hash!==operator)return reply(401,'Acceso denegado');
  let data='';
  for await(const chunk of req){data+=chunk;if(data.length>2048)return reply(413,'Límite excedido')}
  const input=JSON.parse(data||'{}');
  if(agent){
    if(req.url!=='/edge/poll'||req.method!=='POST')return reply(403,'Ruta inválida');
    const n=nodes.get(agent);
    n.seen=Date.now();n.ok=input.ok===true;
    const job=waiting.get(input.id);
    if(job?.name===agent && input.body==='Alta disponibilidad con Kubernetes | nginx | '+input.id){
      job.resolve(input.body);
    }
    if(n.poll)n.poll({});
    let timer;
    const finish=msg=>{
      clearTimeout(timer);
      if(n.poll===finish)delete n.poll;
      if(!res.destroyed)reply(200,msg);
    };
    n.poll=finish;
    timer=setTimeout(()=>finish({}),6000);
    res.on('close',()=>{clearTimeout(timer);if(n.poll===finish)delete n.poll});
    return;
  }
  if(req.url==='/edge/status' && req.method==='GET')return reply(200,snapshot());
  if(req.url==='/edge/test' && req.method==='POST'){
    if(input.name===null)experiment=null;
    else if(experiment && experiment.end>Date.now())return reply(409,'Ya hay una prueba activa.');
    else if(names.includes(input.name)&&names.every(name=>live(nodes.get(name)))){
      experiment={name:input.name,end:Date.now()+30000};
    }else return reply(409,'El nodo no está disponible.');
    return reply(200,snapshot());
  }
  reply(404,'Ruta inválida');
};

