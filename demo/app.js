const get = id => document.getElementById(id);
const nodes = ['huallpa','vilca','bedoya','cortez2','vm-debian'];
const addresses = [11,12,13,21,22];
const online = nodes.map(() => true);
let pods = [1,1];
let next = 0;
const votes = () => online.slice(0,3).filter(Boolean).length;
const quorum = () => votes() >= 2;
const api = () => quorum() && online[3];
const replicas = () => pods[0]+pods[1];

function record(message) {
  const item = document.createElement('li');
  item.textContent = message;
  get('log').prepend(item);
  if (get('log').children.length > 5) get('log').lastChild.remove();
}

function reconcile() {
  const desired = Number(get('count').value);
  if (!quorum()) return;
  const active = [0,1].filter(i => online[i+3]);
  if (!active.length) return;
  while (replicas() < desired) {
    const target = active.reduce((a,b) => pods[a] <= pods[b] ? a : b);
    pods[target]++;
  }
  while (replicas() > desired) pods[pods[0] > pods[1] ? 0 : 1]--;
}

function render() {
  const stats = [
    ['Votos etcd', votes()+' / 3',quorum()],
    ['API por HAProxy',api()?'Disponible':'Sin escritura',api()],
    ['Réplicas web',replicas()+' / '+get('count').value,replicas()===Number(get('count').value)],
    ['Web pública',online[3] && replicas()?'Disponible':'Sin acceso',online[3] && replicas()]
  ];
  get('stats').innerHTML = stats.map(([label,value,ok]) =>
    '<div>'+label+'<b class="'+(ok?'good':'bad')+'">'+value+'</b></div>').join('');
  nodes.forEach((name,i) => {
    const button = get(name);
    button.className = online[i]?'':'off';
    button.setAttribute('aria-pressed',String(!online[i]));
    const role = i<3?'API · etcd':pods[i-3]+' pods nginx'+(i===3?' · HAProxy':'');
    button.innerHTML = '<b>'+name+'</b><code>10.203.77.'+addresses[i]+'</code>'+role+
      '<b class="'+(online[i]?'good':'bad')+'">'+(online[i]?'● Activo':'○ Desconectado')+'</b>';
  });
  get('count').disabled = !api();
  const info = [quorum()?'etcd conserva la mayoría y admite cambios.':'Sin mayoría, etcd bloquea escrituras. Las réplicas existentes pueden seguir atendiendo tráfico.'];
  if (!online[3]) info.push('Al caer cortez2 se pierden HAProxy y la entrada pública. vm-debian está detrás de NAT.');
  if (quorum() && online[3]!==online[4]) info.push('El modelo supone capacidad suficiente para reponer los pods en el trabajador disponible.');
  if (!online[3] && !online[4]) info.push('No quedan trabajadores para ejecutar nginx.');
  get('explain').textContent = info.join(' ');
}

nodes.forEach((name,i) => {
  const button = document.createElement('button');
  button.id = name;
  get(i<3?'control':'workers').append(button);
  button.onclick = () => {
    online[i] = !online[i];
    if (i>=3 && !online[i]) pods[i-3]=0;
    reconcile();
    render();
    record(name+(online[i]?' volvió al clúster.':' se desconectó.'));
  };
});
get('count').onchange = () => {
  reconcile();
  render();
  record('Deployment web actualizado a '+get('count').value+' réplicas.');
};
get('request').onclick = () => {
  if (!online[3] || !replicas()) return record('Solicitud fallida. La entrada pública o sus destinos están fuera de servicio.');
  const worker = next++ % replicas() < pods[0] ? 3 : 4;
  record('HTTP 200 simulado · cortez2:30080 → Service web → nginx en '+nodes[worker]);
};
get('write').onclick = () => record(!online[3]?'HAProxy inaccesible.':quorum()?'Escritura simulada aceptada por etcd.':'Escritura rechazada por falta de quórum.');
get('reset').onclick = () => {
  online.fill(true);
  pods=[1,1];
  next=0;
  get('count').value='2';
  get('log').replaceChildren();
  render();
};
render();
