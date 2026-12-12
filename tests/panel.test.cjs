const test = require('node:test');
const assert = require('node:assert/strict');
const {once} = require('node:events');
const crypto = require('node:crypto');
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
// El proceso de pruebas usa verificadores efímeros, sin leer claves privadas.
const operator = crypto.randomUUID(), agent = crypto.randomUUID();
Object.assign(require('../operacion/verificadores.json'), {
  operador:hash(operator), agente:hash(agent)
});
const server = require('../operacion/server.cjs');

test('Control de acceso, telemetría y ciclo de una orden local', async t => {
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  const request = (path, token, data) => fetch('http://127.0.0.1:'+server.address().port+path,{
    method:data?'POST':'GET',
    headers:token?{Authorization:'Bearer '+token}:{},
    body:JSON.stringify(data)
  });
  const post = action => request('/action',operator,{action,desired:4});
  assert.equal((await request('/status')).status,401);
  assert.equal((await request('/wordpress')).status,401);
  assert.equal((await request('/wordpress',agent)).status,401);
  assert.equal((await request('/edge/status',agent)).status,401);
  assert.equal((await request('/edge/test',operator,{name:'vilca'})).status,409);
  assert.equal((await post('pause')).status,409);
  const state = {stamp:Date.now()-1000,control:[true,true,true],workers:[],http:['200','200'],api:true,stable:true,
    ready:4,desired:4,safe:true};
  const report = () => request('/agent',agent,state);
  assert.equal((await report()).status,200);
  assert.equal((await report()).status,409);
  assert.equal((await post('pause')).status,409);
  state.stamp++;
  state.workers=[{ok:true},{ok:true}];
  await report();
  assert.equal((await post('scale0')).status,409);
  assert.equal((await post('scale3')).status,202);
  assert.equal((await post('pause')).status,409);
  state.stamp++;
  const order = await (await report()).json();
  assert.equal(order.action,'scale3');
  state.stamp++;
  assert.equal(await (await report()).json(),null);
  state.stamp++;
  state.result={id:order.id,message:'ok'};
  await report();
  const status = await (await request('/status',operator)).json();
  assert.equal(status.busy,false);
  assert.equal(status.last.id,order.id);
});
