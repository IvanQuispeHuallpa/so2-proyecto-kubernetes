const http=require('node:http'), crypto=require('node:crypto');
const hashes=require('./verificadores.json');
const origin='https://so2-proyecto-kubernetes.onrender.com';
let state=null, seen=0, pending=null, last=null;
http.createServer(async(req,res)=>{
  const reply=(code,data)=>{res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data))};
  if(req.headers.origin && req.headers.origin!==origin)return reply(403,'Origen inválido');
  res.setHeader('Access-Control-Allow-Origin',origin);
  res.setHeader('Access-Control-Allow-Headers','Authorization, Content-Type');
  res.setHeader('Access-Control-Allow-Methods','GET,POST');
  if(req.method==='OPTIONS')return reply(200,{});
  if(req.url==='/')return reply(200,{service:'UPT k0s'});
  if(req.url==='/web'||req.url.startsWith('/edge/')){
    try{await require('./continuidad.cjs')(req,res,reply,hashes.operador)}
    catch{if(!res.headersSent)reply(503,'Servicio temporalmente no disponible')}
    return;
  }
  const agent=req.url==='/agent';
  const hash=crypto.createHash('sha256').update((req.headers.authorization||'').replace(/^Bearer /,'')).digest('hex');
  if(!crypto.timingSafeEqual(Buffer.from(hash),Buffer.from(hashes[agent?'agente':'operador'])))return reply(401,'Clave incorrecta');
  try {
    let raw='';
    for await(const chunk of req){raw+=chunk;if(raw.length>16384)return reply(413,'Límite excedido')}
    const body=JSON.parse(raw||'{}'),now=Date.now();
    if(pending && pending.expires<now){last={id:pending.id,message:'Sin confirmación. Comprueba el estado.'};pending=null}
    if(agent && req.method==='POST'){
      if(Math.abs(now-body.stamp)>25000||!Number.isFinite(body.stamp))return reply(409,'Reloj desfasado');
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
}).listen(process.env.PORT||8080,'0.0.0.0');

