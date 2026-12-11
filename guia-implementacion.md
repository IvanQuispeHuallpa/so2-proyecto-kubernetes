# Alta disponibilidad con Kubernetes en cinco VPS

Guía de implementación real del proyecto de Sistemas Operativos II. El clúster se construyó y se probó el **11 de diciembre de 2026** sobre cinco VPS Debian del proveedor, con **k0s v1.37.3+k0s.0**, tres controladores con etcd, dos trabajadores y una malla privada **WireGuard** para todo el tráfico del clúster.

> Las direcciones públicas y las credenciales de los VPS **no se versionan**. Están en `VPS_IPs.txt`, incluido en `.git/info/exclude`. En esta guía se usan las direcciones privadas de la malla WireGuard (`10.203.77.0/24`), que son las que emplea el clúster.

## 1. Arquitectura implementada

| Nodo | Rol | IP WireGuard | Etiquetas | Servicios del host que se conservaron |
| --- | --- | --- | --- | --- |
| `huallpa` | Controlador 1 + etcd | `10.203.77.11` | — | MariaDB, Apache, Docker |
| `vilca` | Controlador 2 + etcd | `10.203.77.12` | — | poste.io |
| `bedoya` | Controlador 3 + etcd | `10.203.77.13` | — | MariaDB, Squid, Docker |
| `cortez2` | Trabajador | `10.203.77.21` | `rol=aplicacion` | HAProxy (API), MariaDB, Apache, Docker |
| `vm-debian` | Trabajador (detrás de NAT) | `10.203.77.22` | `rol=aplicacion` | poste.io |

Flujo de acceso y de datos:

```text
Administrador
    │  https://IP_PUBLICA_CORTEZ2:6443  (y https://10.203.77.21:6443)
    ▼
HAProxy en cortez2  ──TCP──▶  10.203.77.11:6443 (NLLB)
    │                         10.203.77.12:6443 (NLLB)
    │                         10.203.77.13:6443 (NLLB)
    ▼
k0s: 3 controladores (API + scheduler + controller-manager + etcd)
     2 trabajadores (kubelet + containerd + kube-router)
     Pods 10.244.0.0/16, Services 10.96.0.0/12
     Tráfico entre nodos y pods por wg0
```

Decisiones clave:

- **k0s** porque ya estaba instalado en cuatro de los cinco VPS y permite un clúster con etcd integrado sin kubeadm.
- **Tres controladores** para mantener quórum de etcd (2 de 3) ante la caída de un nodo.
- **WireGuard en malla completa** para que el API, etcd y el tráfico entre pods viajen cifrados por Internet, sin depender de una red privada del proveedor (que no existe entre estos VPS).
- **Node-local load balancing (NLLB)** de k0s: cada nodo escucha en `:6443` y reparte las conexiones entre los tres API servers. Esto evita que un kubeconfig apunte a un único controlador.
- **HAProxy en cortez2** como punto de entrada administrativo estable, con comprobación de salud de los tres controladores.
- **kube-router** (CNI incluido en k0s) con rutas directas a través de `wg0`.
- **Pod Security Admission `restricted`** y **NetworkPolicy de denegación por defecto** en el namespace `prod`.

## 2. Desviaciones respecto del diseño de la Unidad II

| Diseño original (Unidad II) | Implementación final | Motivo |
| --- | --- | --- |
| Proxmox + VLAN | Cinco VPS del proveedor + WireGuard | No hay red privada L2 entre los VPS; WireGuard ofrece un plano privado cifrado. |
| kubeadm | k0s | Menos componentes manuales, etcd integrado y binario único ya instalado. |
| K3s + Flannel VXLAN | k0s + kube-router | k0s era la base disponible; se evita VXLAN sobre Internet usando rutas directas por WireGuard. |
| HAProxy + Keepalived con VIP | NLLB + HAProxy sin VIP | La VIP flotante requiere una red L2 compartida que el proveedor no ofrece. |
| Cilium + políticas | kube-router + NetworkPolicy | Menor consumo en VPS de 1 vCPU; las políticas estándar de Kubernetes son suficientes para la demo. |
| Traefik + ServiceLB | Service `NodePort` 30080 | k0s no incluye Traefik; NodePort demuestra la publicación sin agregar un ingress controller. |
| Longhorn, CloudNativePG, Prometheus, Loki, Velero | Fuera del alcance de esta entrega | Los VPS tienen 1 vCPU y 1–2 GB de RAM; se documenta como ampliación. Se implementó respaldo de etcd con `k0s backup`. |
| 2 vCPU / 2 GB por nodo | 1 vCPU / ~1–2 GB, con swap adicional | Es el hardware contratado. Se agregó swap y perfiles de kubelet con `failSwapOn: false`. |

## 3. Preparación de los hosts

Sistema base: Debian 12/13, systemd, acceso SSH con `sudo`. Los servicios previos (correo, web, MariaDB, Docker) **no se detuvieron ni modificaron**.

### 3.1 Swap para nodos pequeños

Los trabajadores tienen poca memoria (cortez2 ~960 MB, vm-debian ~900 MB). Se creó swap adicional y se ajustó la tendencia a usarlo:

```bash
sudo fallocate -l 1G /swapfile-so2 || sudo dd if=/dev/zero of=/swapfile-so2 bs=1M count=1024 status=none
sudo chmod 600 /swapfile-so2
sudo mkswap /swapfile-so2
sudo swapon /swapfile-so2
echo '/swapfile-so2 none swap sw 0 0' | sudo tee -a /etc/fstab
echo 'vm.swappiness=10' | sudo tee /etc/sysctl.d/99-so2.conf
sudo sysctl -q vm.swappiness=10
free -m
```

En cortez2 se añadieron 2 GB; en huallpa, vilca y bedoya 1 GB. vm-debian ya tenía 2 GB de swap. k0s acepta swap en los trabajadores mediante un perfil de kubelet (sección 5).

### 3.2 WireGuard y k0s

```bash
sudo apt-get update -qq
sudo apt-get install -y -qq wireguard-tools
command -v wg && command -v wg-quick

# k0s (misma versión en los cinco nodos)
curl -sSLf -o /usr/local/bin/k0s \
  'https://github.com/k0sproject/k0s/releases/download/v1.37.3%2Bk0s.0/k0s-v1.37.3+k0s.0-amd64'
sudo chmod +x /usr/local/bin/k0s
k0s version

# k0sctl solo en el nodo administrativo (huallpa)
curl -sSLf -o /usr/local/bin/k0sctl \
  https://github.com/k0sproject/k0sctl/releases/latest/download/k0sctl-linux-amd64
sudo chmod +x /usr/local/bin/k0sctl
k0sctl version
```

### 3.3 Acceso por clave entre nodos

`k0sctl` se conecta por SSH a los cinco hosts. Se generó una clave en huallpa y se distribuyó la parte pública:

```bash
ssh-keygen -t ed25519 -N '' -C so2-lab-bootstrap -f /root/.ssh/id_k0s
# Copiar /root/.ssh/id_k0s.pub a authorized_keys de root en los cuatro nodos restantes.
# En vm-debian el acceso es con el usuario carlos:
echo 'carlos ALL=(ALL) NOPASSWD:ALL' | sudo tee /etc/sudoers.d/90-k0sctl-lab
sudo chmod 440 /etc/sudoers.d/90-k0sctl-lab
sudo visudo -cf /etc/sudoers.d/90-k0sctl-lab
```

Comprobación:

```bash
ssh -i /root/.ssh/id_k0s root@10.203.77.12 hostname
ssh -i /root/.ssh/id_k0s carlos@10.203.77.22 'sudo -n hostname'
```

### 3.4 Firewall

En los hosts con `ufw` (huallpa y bedoya) se permitieron únicamente los puertos necesarios. En vilca, cortez2 y vm-debian la política de entrada ya era permisiva y no se añadieron reglas que afectaran los servicios existentes.

```bash
ufw allow 51820/udp
for p in 6443 9443 2379 2380 8132 10250; do
  ufw allow from 10.203.77.0/24 to any port "$p" proto tcp
done
ufw allow 30080/tcp
ufw status
```

> Los puertos del clúster se abren **solo al rango WireGuard**. Nunca se exponen 2379/2380/10250 a Internet. El API se publica por HAProxy únicamente en cortez2.

## 4. Malla WireGuard

### 4.1 Direcciones

| Nodo | Dirección `wg0` | Rol |
| --- | --- | --- |
| huallpa | `10.203.77.11/24` | Controlador |
| vilca | `10.203.77.12/24` | Controlador |
| bedoya | `10.203.77.13/24` | Controlador |
| cortez2 | `10.203.77.21/24` | Trabajador, subred de pods `10.244.0.0/24` |
| vm-debian | `10.203.77.22/24` | Trabajador, subred de pods `10.244.1.0/24` |

Todas las claves privadas se generaron **en el propio nodo** y nunca salieron de él. Solo se intercambiaron las claves públicas.

```bash
sudo mkdir -p /etc/wireguard && sudo chmod 700 /etc/wireguard
sudo sh -c 'umask 077; wg genkey > /etc/wireguard/wg0.key'
sudo wg pubkey < /etc/wireguard/wg0.key
```

### 4.2 Configuración de ejemplo (huallpa)

`/etc/wireguard/wg0.conf`, modo `600`:

```ini
[Interface]
Address = 10.203.77.11/24
ListenPort = 51820
PrivateKey = <clave-privada-de-huallpa>
MTU = 1420
SaveConfig = false
# kube-router administra las rutas de pods; wg-quick no debe duplicarlas.
Table = off

[Peer]
# vilca
PublicKey = <clave-publica-de-vilca>
AllowedIPs = 10.203.77.12/32
Endpoint = IP_PUBLICA_VILCA:51820
PersistentKeepalive = 25

[Peer]
# bedoya
PublicKey = <clave-publica-de-bedoya>
AllowedIPs = 10.203.77.13/32
Endpoint = IP_PUBLICA_BEDOYA:51820
PersistentKeepalive = 25

[Peer]
# cortez2 (nodo + su subred de pods)
PublicKey = <clave-publica-de-cortez2>
AllowedIPs = 10.203.77.21/32, 10.244.0.0/24
Endpoint = IP_PUBLICA_CORTEZ2:51820
PersistentKeepalive = 25

[Peer]
# vm-debian (detrás de NAT: keepalive obligatorio)
PublicKey = <clave-publica-de-vm-debian>
AllowedIPs = 10.203.77.22/32, 10.244.1.0/24
Endpoint = IP_PUBLICA_VM_DEBIAN:51820
PersistentKeepalive = 25
```

Cada nodo repite la estructura con su propia clave, su dirección y los otros cuatro como peers. En los controladores los peers de trabajadores incluyen además su subred de pods.

**Punto crítico:** WireGuard aplica *cryptokey routing*. Si un peer solo permite `10.203.77.21/32`, los paquetes dirigidos a `10.244.0.x` se descartan aunque exista una ruta por `wg0`. Por eso cada trabajador añade su subred de pods a `AllowedIPs`. `Table = off` evita que `wg-quick` compita con las rutas que instala kube-router.

### 4.3 Activación y verificación

```bash
sudo systemctl enable --now wg-quick@wg0
sudo wg show
for ip in 10.203.77.12 10.203.77.13 10.203.77.21 10.203.77.22; do ping -c1 -W2 "$ip"; done
```

Resultado obtenido: **20 de 20 enlaces correctos** (cada uno de los cinco nodos alcanza a los otros cuatro). Latencias observadas dentro de la malla:

| Origen | vilca | bedoya | cortez2 | vm-debian |
| --- | --- | --- | --- | --- |
| huallpa | 33 ms | 34 ms | 33 ms | 128 ms |
| vilca | — | 2.8 ms | 0.7 ms | 119 ms |
| bedoya | 34 ms | — | 1.2 ms | 88 ms |
| cortez2 | 33 ms | 0.6 ms | — | 120 ms |
| vm-debian | 128 ms | 119 ms | 88 ms | — |

> Si un trabajador se recrea y recibe otra subred de pods, hay que actualizar el `AllowedIPs` de su peer en los otros cuatro nodos. Para un laboratorio estable esto no ocurre; en producción se automatizaría con un agente de configuración.

## 5. Construcción del clúster con k0sctl

El archivo [`kubernetes/k0sctl.yaml`](../kubernetes/k0sctl.yaml) contiene la definición completa. Resumen de las decisiones:

- `spec.api.sans` incluye las IP de WireGuard, las IP públicas y `127.0.0.1`, para que el API sea válido tanto por la malla como por HAProxy.
- `storage.type: etcd` y `etcd.peerAddress` con la IP WireGuard de cada controlador.
- `network.nodeLocalLoadBalancing.enabled: true` con Envoy: cada nodo enruta `:6443` a los tres controladores.
- `network.kuberouter.metricsPort: 8099` porque vm-debian ya usa `:8080` para poste.io.
- Perfil `lab-swap` con `failSwapOn: false` y `memorySwap.swapBehavior: LimitedSwap`.
- Trabajadores con `--kubelet-extra-args=--node-ip=<IP WireGuard>` para que kubelet registre la IP privada y kube-router construya las rutas sobre `wg0`.

Despliegue:

```bash
cd /root
k0sctl apply --config k0sctl.yaml --dry-run   # revisar el plan
k0sctl apply --config k0sctl.yaml
k0sctl kubeconfig --config k0sctl.yaml > kubeconfig-so2.yaml
export KUBECONFIG=/root/kubeconfig-so2.yaml
k0s kubectl get nodes -o wide
k0s etcd member-list
```

Salida esperada:

- `k0s status` muestra `Role: controller` en huallpa, vilca y bedoya.
- `k0s etcd member-list` devuelve exactamente `https://10.203.77.11:2380`, `.12:2380` y `.13:2380`.
- `kubectl get nodes` muestra `cortez2` y `vm-debian` en `Ready`, con `INTERNAL-IP` `10.203.77.21` y `10.203.77.22`.
- `kubectl -n kube-system get pods` muestra CoreDNS 2/2, kube-router, kube-proxy, konnectivity-agent, metrics-server y `nllb-*`.

### 5.1 Problemas reales encontrados y solución

| Síntoma | Causa | Solución aplicada |
| --- | --- | --- |
| `k0sctl apply` fallaba al unir controladores: `connection refused` a `:9443` | `ufw` de huallpa bloqueaba el puerto de la API interna | Reglas `ufw` solo desde `10.203.77.0/24` |
| `kube-router` en vm-debian en `CrashLoopBackOff`; pods sin IP (`no IP ranges specified`) | poste.io ya escuchaba en `0.0.0.0:8080`, puerto de métricas de kube-router | `network.kuberouter.metricsPort: 8099` y reaplicación de k0sctl |
| Ping entre pods de nodos distintos fallaba | `AllowedIPs` de WireGuard solo contenía las IP de nodo | Añadir `10.244.0.0/24` y `10.244.1.0/24` a los peers y `Table = off` |
| CoreDNS con una réplica `Pending` | La réplica antigua ocupaba el otro nodo y la afinidad exigía nodos distintos durante el rolling update | Se completó el rollout al quedar sano kube-router; no requiere intervención |

## 6. Verificación del plano de control

```bash
export KUBECONFIG=/root/kubeconfig-ha.yaml
k0s kubectl get --raw /readyz
k0s kubectl get nodes -o wide
k0s kubectl get pods -A -o wide
k0s etcd member-list
```

Resultados de la entrega:

- `/readyz` → `ok`.
- Dos nodos trabajadores `Ready`; tres controladores activos (`systemctl is-active k0scontroller` → `active`).
- etcd con tres miembros y quórum tras apagar y reiniciar controladores.
- CoreDNS 2/2, métricas y red de pods operativas.

## 7. Aplicación de demostración y seguridad

Orden de aplicación (el namespace debe existir antes de la NetworkPolicy):

```bash
k0s kubectl apply -f kubernetes/seguridad/networkpolicy-default-deny.yaml
k0s kubectl apply -f kubernetes/demo.yaml
k0s kubectl -n prod rollout status deploy/web --timeout=180s
```

La política crea:

- Namespace `prod` con `pod-security.kubernetes.io/enforce: restricted`.
- `default-deny-all` para ingress y egress.
- `allow-dns-egress` hacia CoreDNS en UDP/TCP 53.
- `allow-web-ingress` hacia los pods `app=web` en TCP 8080.

La aplicación ([`kubernetes/demo.yaml`](../kubernetes/demo.yaml)) usa:

- `nginxinc/nginx-unprivileged:1.27-alpine` escuchando en 8080.
- Dos réplicas con `nodeSelector: rol=aplicacion`.
- Dispersión suave entre nodos (`ScheduleAnyway`), para que ambas réplicas puedan convivir en el nodo superviviente si el otro cae.
- `runAsNonRoot`, `seccompProfile: RuntimeDefault`, `allowPrivilegeEscalation: false`, `readOnlyRootFilesystem: true` y `drop: [ALL]`.
- Sondas de disponibilidad y vida, recursos solicitados/límites y `emptyDir` en `/tmp`.
- `PodDisruptionBudget` con `minAvailable: 1`.
- Service `NodePort` 30080 → 8080.

Verificación:

```bash
k0s kubectl -n prod get pods -o wide
k0s kubectl -n prod get deploy,svc,pdb
curl -s -o /dev/null -w '%{http_code}\n' http://10.203.77.21:30080/
curl -s -o /dev/null -w '%{http_code}\n' http://10.203.77.22:30080/
curl -s -o /dev/null -w '%{http_code}\n' http://IP_PUBLICA_CORTEZ2:30080/
```

Resultados obtenidos:

- Dos pods `1/1 Running`, uno en cada trabajador.
- NodePort responde **200** por `10.203.77.21`, `10.203.77.22` y por la IP pública de cortez2.
- Desde un cliente externo (Windows del laboratorio) la IP pública de cortez2 también devuelve **200**.
- La IP pública de vm-debian no responde porque está detrás de NAT y el proveedor no reenvía el puerto; el servicio sigue disponible por cortez2.

Pruebas de seguridad:

```bash
# PSA: un pod privilegiado debe ser rechazado.
k0s kubectl -n prod run psa-test --image=busybox:1.36 --restart=Never \
  --overrides='{"spec":{"containers":[{"name":"c","image":"busybox:1.36","securityContext":{"privileged":true}}]}}' -- sleep 5

# NetworkPolicy: DNS permitido, egreso HTTP denegado por defecto.
k0s kubectl -n prod run probe --image=busybox:1.36 --restart=Never -- sleep 600
k0s kubectl -n prod exec probe -- nslookup web.prod.svc.cluster.local
k0s kubectl -n prod exec probe -- wget -q -T4 -O- http://web.prod.svc.cluster.local/
```

Resultados: PSA devuelve `Forbidden: violates PodSecurity "restricted"`; la sonda resuelve `web.prod.svc.cluster.local` pero no puede conectarse por HTTP, confirmando la denegación de egreso.

## 8. HAProxy para el acceso administrativo

Configuración desplegada en cortez2 (`/etc/haproxy/haproxy.cfg`):

```haproxy
global
    log /dev/log local0
    chroot /var/lib/haproxy
    stats socket /run/haproxy/admin.sock mode 660 level admin
    stats timeout 30s
    user haproxy
    group haproxy
    daemon

defaults
    log global
    mode tcp
    option tcplog
    option dontlognull
    timeout connect 5s
    timeout client 1m
    timeout server 1m

frontend k8s-api
    bind 10.203.77.21:6443
    bind IP_PUBLICA_CORTEZ2:6443
    default_backend k8s-controllers

backend k8s-controllers
    mode tcp
    balance roundrobin
    option tcp-check
    tcp-check connect
    server c1-huallpa 10.203.77.11:6443 check inter 3s rise 2 fall 2
    server c2-vilca   10.203.77.12:6443 check inter 3s rise 2 fall 2
    server c3-bedoya  10.203.77.13:6443 check inter 3s rise 2 fall 2

listen stats
    bind 127.0.0.1:8404
    mode http
    stats enable
    stats uri /stats
    stats refresh 5s
```

Activación:

```bash
sudo haproxy -c -f /etc/haproxy/haproxy.cfg
sudo systemctl enable --now haproxy
sudo systemctl restart haproxy
ss -lntp | grep -E ':6443|:8404'
curl -sk -o /dev/null -w '%{http_code}\n' https://10.203.77.21:6443/version
```

Kubeconfig administrativo apuntando al balanceador:

```bash
cp /root/kubeconfig-so2.yaml /root/kubeconfig-ha.yaml
sed -i 's#server: https://[^ ]*#server: https://IP_PUBLICA_CORTEZ2:6443#' /root/kubeconfig-ha.yaml
export KUBECONFIG=/root/kubeconfig-ha.yaml
k0s kubectl get nodes
```

El certificado del API incluye en `spec.api.sans` tanto `10.203.77.21` como la IP pública de cortez2, por lo que la validación TLS funciona sin `--insecure-skip-tls-verify`.

## 9. Pruebas de aceptación y evidencias

Todas las pruebas se ejecutaron sobre el clúster real. El registro resumido está en [`docs/evidencias.md`](evidencias.md).

| Prueba | Procedimiento | Resultado |
| --- | --- | --- |
| Malla WireGuard | `wg show` y ping a los otros cuatro nodos desde cada VPS | 5/5 nodos con 4 peers y **20/20** enlaces correctos. |
| Quórum de etcd | `k0s etcd member-list` | 3 miembros: huallpa, vilca, bedoya. |
| Caída del controlador c2 (vilca) | `systemctl stop k0scontroller` en vilca; consultas desde huallpa | API por HAProxy sigue respondiendo; etcd conserva 3 miembros; app 200. |
| Caída del controlador c1 (huallpa) | `systemctl stop k0scontroller` en huallpa; consultas desde vilca y bedoya | API por HAProxy sigue respondiendo; pods de la app visibles; etcd conserva 3 miembros. |
| Recuperación de controladores | `systemctl start k0scontroller` y espera | Los tres vuelven a `active`; `/readyz` → `ok`; etcd con 3 miembros. |
| Mantenimiento de un trabajador | `kubectl drain cortez2 --ignore-daemonsets --delete-emptydir-data` | Réplica evacuada y reprogramada en vm-debian; **2/2 Ready**; NodePort responde 200 durante el drenaje; PDB `minAvailable: 1` respetado. |
| Actualización sin corte | `kubectl rollout restart deploy/web` | Rolling update con `maxUnavailable: 0`; pods finales repartidos entre los dos trabajadores. |
| Acceso externo | `curl` desde el equipo Windows a `IP_PUBLICA_CORTEZ2:30080` | HTTP **200**. |
| PSA restricted | Pod privilegiado en `prod` | Rechazado por el API con mensaje de violación de `restricted`. |
| NetworkPolicy | Sonda sin etiquetas: DNS y HTTP | DNS resuelve; HTTP al Service denegado. |
| Respaldo | `k0s backup --save-path /root/backups` | Archivo de **769 KB** con `etcd-snapshot.db` y `pki/`; SHA-256 calculado. |
| Restauración de validación | `k0s restore` en vilca con servicio detenido y `--data-dir` aislado | Reconstruyó `etcd/member`, `pki`, manifiestos y `k0s.yaml` (69 MB); el clúster conservó sus 3 miembros. |

Evidencia de quórum (extracto real):

```text
$ k0s etcd member-list
{"members":{"bedoya.sytes.net":"https://10.203.77.13:2380",
            "huallpa.sytes.net":"https://10.203.77.11:2380",
            "vilca.sytes.net":"https://10.203.77.12:2380"}}

$ export KUBECONFIG=/root/kubeconfig-ha.yaml
$ k0s kubectl get --raw /readyz
ok
```

## 10. Respaldo y recuperación

### 10.1 Crear el respaldo

```bash
sudo mkdir -p /root/backups && sudo chmod 700 /root/backups
sudo k0s backup --save-path /root/backups
ls -lh /root/backups/
f=$(ls -t /root/backups/*.tar.gz | head -1)
tar tzf "$f" | head
sha256sum "$f"
```

El archivo contiene `etcd-snapshot.db` y el material `pki/` (CA, certificados y claves). **Debe almacenarse cifrado y fuera de los VPS**, porque incluye secretos del clúster.

Antes del respaldo se creó un recurso testigo para verificar una restauración:

```bash
k0s kubectl create configmap testigo-entrega -n default \
  --from-literal=marca="$(date -u +%Y%m%dT%H%M%SZ)"
k0s kubectl -n default get configmap testigo-entrega -o jsonpath='{.data.marca}'
```

Valor registrado en la entrega: `20261211T182750Z`.

### 10.2 Procedimiento de restauración

`k0s restore` debe ejecutarse **con el servicio detenido**, sobre un controlador, y con el mismo `--data-dir`. En un clúster de tres miembros no se restaura “en caliente” sobre un miembro activo: se prepara un controlador limpio o se sigue el procedimiento de recuperación ante desastre.

```bash
# 1. Detener k0s en el controlador que se restaurará.
sudo systemctl stop k0scontroller

# 2. Restaurar el archivo (ejemplo en huallpa).
sudo k0s restore /root/backups/k0s_backup_2026-12-11T13_27_49_000Z.tar.gz

# 3. Arrancar y comprobar.
sudo systemctl start k0scontroller
sudo k0s status
export KUBECONFIG=/root/kubeconfig-so2.yaml
k0s kubectl get nodes
k0s kubectl -n default get configmap testigo-entrega -o jsonpath='{.data.marca}'
```

Para validar el respaldo sin poner en riesgo el clúster, se detuvo vilca y se restauró el archivo en un directorio aislado:

```bash
sudo systemctl stop k0scontroller
sudo k0s restore /root/backups/k0s_backup_2026-12-11T13_27_49_000Z.tar.gz \
  --data-dir /tmp/k0s-restore-test \
  --config-out /tmp/k0s-restore-test/k0s.yaml
sudo find /tmp/k0s-restore-test -maxdepth 2 -type d
sudo systemctl start k0scontroller
```

La restauración reconstruyó `etcd/member`, `pki/`, los manifiestos y un `k0s.yaml` con `metricsPort: 8099` y NLLB; ocupó 69 MB. Después de reiniciar vilca, el clúster volvió a mostrar los tres miembros de etcd y los dos trabajadores `Ready`. **No se sobrescribió `/var/lib/k0s` de ningún controlador.**

Para una recuperación real se conserva una copia de `/var/lib/k0s` antes de reincorporar los otros dos controladores y se sigue el procedimiento oficial de recuperación de etcd. La restauración in-place **no se ejecutó sobre el clúster de entrega** para no poner en riesgo el entorno; se documenta y se deja el respaldo validado. En un laboratorio aislado debe ensayarse antes de confiar en ella.

Referencia: [k0s backup and restore](https://docs.k0sproject.io/stable/backup-restore/).

## 11. Operación y diagnóstico

```bash
# Estado local del nodo
sudo k0s status
sudo systemctl status k0scontroller --no-pager   # controladores
sudo systemctl status k0sworker --no-pager       # trabajadores

# Estado del clúster
export KUBECONFIG=/root/kubeconfig-ha.yaml
k0s kubectl get nodes -o wide
k0s kubectl get pods -A -o wide
k0s kubectl get events -A --sort-by=.lastTimestamp
k0s kubectl -n prod get endpointslices -l kubernetes.io/service-name=web

# Red
sudo wg show
sudo wg show wg0 latest-handshakes
ip route | grep 10.244
curl -sk -o /dev/null -w '%{http_code}\n' https://IP_PUBLICA_CORTEZ2:6443/version

# Registros
sudo journalctl -u k0scontroller -n 100 --no-pager
sudo journalctl -u k0sworker -n 100 --no-pager
```

Diagnóstico rápido:

- **Pod `Pending`**: `describe pod` y eventos; revisar `rol=aplicacion`, recursos y PDB.
- **`ImagePullBackOff`**: DNS del nodo y salida a Internet del trabajador.
- **Pod sin IP / `no IP ranges specified`**: kube-router caído; revisar `metricsPort` y logs.
- **Falla la comunicación entre pods de nodos distintos**: `AllowedIPs` de WireGuard y rutas `10.244.0.0/16`.
- **Error de certificado al usar HAProxy**: confirmar que la IP pública está en `spec.api.sans`.
- **`CrashLoopBackOff` de kube-router**: conflicto de puerto 8080/8099 con servicios del host.

## 12. Referencias

- [k0s: alta disponibilidad del plano de control](https://docs.k0sproject.io/stable/high-availability/)
- [k0s: instalación con k0sctl](https://docs.k0sproject.io/stable/k0sctl-install/)
- [k0s: requisitos del sistema](https://docs.k0sproject.io/stable/system-requirements/)
- [k0s: respaldo y restauración](https://docs.k0sproject.io/stable/backup-restore/)
- [k0s: perfiles de trabajador y swap](https://docs.k0sproject.io/stable/configuration/#worker-profiles)
- [kube-router: routing y políticas](https://github.com/cloudnativelabs/kube-router)
- [WireGuard: cryptokey routing](https://www.wireguard.com/#cryptokey-routing)
- [Kubernetes: Pod Security Standards](https://kubernetes.io/docs/concepts/security/pod-security-standards/)
- [Kubernetes: Network Policies](https://kubernetes.io/docs/concepts/services-networking/network-policies/)
- [Kubernetes: Pod Disruption Budgets](https://kubernetes.io/docs/concepts/workloads/pods/disruptions/)
- [Informe técnico de la Unidad II](fuentes/Documento_Tecnico_II_Unidad.pdf)
