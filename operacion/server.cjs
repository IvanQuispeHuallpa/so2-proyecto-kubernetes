const http=require('node:http'), crypto=require('node:crypto');
const hashes=require('./verificadores.json');
const origin='https://so2-proyecto-kubernetes.onrender.com';
let state=null, seen=0, pending=null, last=null;
const server=http.createServer(async(req,res)=>{
  const reply=(code,data)=>{res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data))};
  if(req.headers.origin && req.headers.origin!==origin)return reply(403,'Origen inválido');
  res.setHeader('Access-Control-Allow-Origin',origin);
  res.setHeader('Access-Control-Allow-Headers','Authorization, Content-Type');
  res.setHeader('Access-Control-Allow-Methods','GET,POST');
  if(req.method==='OPTIONS')return reply(200,{});
  if(req.url==='/')return reply(200,{service:'UPT k0s'});
  if(!req.headers.authorization?.startsWith('Bearer ') && req.url!=='/web')return reply(401,'Falta autenticación');
  if(req.url==='/web'||req.url.startsWith('/edge/')){
    try{await require('./continuidad.cjs')(req,res,reply,hashes.operador)}
    catch{if(!res.headersSent)reply(503,'Servicio temporalmente no disponible')}
    return;
  }
  const agent=req.url==='/agent';
  const hash=crypto.createHash('sha256').update((req.headers.authorization||'').replace(/^Bearer /,'')).digest('hex');
  if(!crypto.timingSafeEqual(Buffer.from(hash),Buffer.from(hashes[agent?'agente':'operador'])))return reply(401,'Clave incorrecta');
  if(req.url==='/wordpress' && req.method==='GET'){
    try{
      const wp=await fetch('https://huallpa.sytes.net/wordpress/',{
        redirect:'manual',signal:AbortSignal.timeout(8000),headers:{'Cache-Control':'no-cache'}
      });
      const node=(wp.headers.get('x-wordpress-node')||'').split('.')[0];
      await wp.body?.cancel();
      return reply(200,{status:wp.status,
        node:['huallpa','vilca','bedoya','debian-ivan','debian-shadu'].includes(node)?node:null,
        backup:wp.headers.get('x-wordpress-db')==='respaldo'});
    }catch{return reply(502,'WordPress no respondió a Render.')}
  }
  try {
    let raw='';
    for await(const chunk of req){raw+=chunk;if(raw.length>16384)return reply(413,'Límite excedido')}
    const body=JSON.parse(raw||'{}'),now=Date.now();
    if(pending && pending.expires<now){last={id:pending.id,message:'Sin confirmación. Comprueba el estado.'};pending=null}
    if(agent && req.method==='POST'){
      if(Math.abs(now-body.stamp)>25000||!Number.isFinite(body.stamp))return reply(409,'Reloj desfasado');
      if(state && body.stamp<=state.stamp)return reply(409,'Medición duplicada o anterior');
      if(!Array.isArray(body.control)||body.control.length!==3||!Array.isArray(body.workers)||
        !Array.isArray(body.http)||body.http.length!==2)return reply(400,'Medición incompleta');
      body.safe=body.safe===true && body.api===true && body.control.every(x=>x===true) &&
        body.workers.length===2 && body.workers.every(w=>w.ok===true) &&
        body.http.every(code=>code==='200') && body.ready===body.desired && body.stable===true;
      state=body;seen=now;
      if(pending && body.result?.id===pending.id){last=body.result;pending=null}
      const order=pending&&!pending.sent?{...pending}:null;
      if(order)pending.sent=true;
      return reply(200,order);
    }
    const fresh=state && now-seen<18000 && now-state.stamp<25000;
    if(req.url==='/status'&&req.method==='GET')return reply(200,{state,fresh:!!fresh,busy:!!pending,last});
    if(req.url==='/action'&&req.method==='POST'){
      if(!fresh||pending||!state.safe||!['scale1','scale2','scale3','scale4','pause'].includes(body.action)||
        body.desired!==state.desired|| (body.action==='pause'&&state.ready<2))return reply(409,'Acción bloqueada. Actualiza el estado.');
      pending={id:crypto.randomUUID(),action:body.action,desired:state.desired,expires:now+30000};
      return reply(202,'Solicitud en espera del agente.');
    }
    reply(404,'Ruta inválida');
  }catch{reply(400,'Solicitud inválida')}
});
if(require.main===module)server.listen(process.env.PORT||8080,'0.0.0.0');
module.exports=server;

