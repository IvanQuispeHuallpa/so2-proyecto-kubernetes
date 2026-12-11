# Evidencias de la implementación

Registro de las pruebas ejecutadas sobre el clúster real el **11 de diciembre de 2026**. El procedimiento completo está en la [guía de implementación](guia-implementacion.md).

| Dato | Valor |
| --- | --- |
| Distribución | k0s `v1.37.3+k0s.0` (Kubernetes `v1.37.3`) |
| Sistema operativo | Debian 12 y Debian 13 |
| Controladores | 3 (huallpa, vilca, bedoya) con etcd |
| Trabajadores | 2 (cortez2, vm-debian) |
| Red privada | WireGuard `10.203.77.0/24` |
| Pods / Services | `10.244.0.0/16` / `10.96.0.0/12` |
| Aplicación | `prod/web`, 2 réplicas, NodePort 30080 |

## 1. Topología verificada

| Nodo | Rol | IP WireGuard | Pod CIDR | Estado |
| --- | --- | --- | --- | --- |
| huallpa | Controlador + etcd | `10.203.77.11` | — | activo |
| vilca | Controlador + etcd | `10.203.77.12` | — | activo |
| bedoya | Controlador + etcd | `10.203.77.13` | — | activo |
| cortez2 | Trabajador + HAProxy | `10.203.77.21` | `10.244.0.0/24` | Ready |
| vm-debian | Trabajador (NAT) | `10.203.77.22` | `10.244.1.0/24` | Ready |

## 2. Malla WireGuard

Cada uno de los cinco nodos tiene **cuatro peers** y alcanza a los otros cuatro. Se verificaron **20 de 20 enlaces**.

```text
$ wg show wg0 peers | wc -l      # en cada nodo
4
$ wg show wg0 latest-handshakes | wc -l
4
```

Latencias medidas dentro de la malla:

| Origen | vilca | bedoya | cortez2 | vm-debian |
| --- | --- | --- | --- | --- |
| huallpa | 33 ms | 34 ms | 33 ms | 128 ms |
| vilca | — | 2.8 ms | 0.7 ms | 119 ms |
| bedoya | 34 ms | — | 1.2 ms | 88 ms |
| cortez2 | 33 ms | 0.6 ms | — | 120 ms |
| vm-debian | 128 ms | 119 ms | 88 ms | — |

La comunicación entre pods de nodos distintos funciona en ambos sentidos. La causa de la configuración especial es el *cryptokey routing* de WireGuard: cada peer de trabajador incluye su subred de pods en `AllowedIPs`, y `Table = off` deja las rutas de pods a kube-router.

```text
$ ip route | grep 10.244
10.244.0.0/24 via 10.203.77.21 dev wg0
10.244.1.0/24 via 10.203.77.22 dev wg0
```

## 3. Plano de control

```text
$ export KUBECONFIG=/root/kubeconfig-ha.yaml
$ k0s kubectl get nodes -o wide
NAME                STATUS   ROLES    AGE   VERSION       INTERNAL-IP    CONTAINER-RUNTIME
cortez2.sytes.net   Ready    <none>   35m   v1.37.3+k0s   10.203.77.21   containerd://2.3.8
vm-debian           Ready    <none>   34m   v1.37.3+k0s   10.203.77.22   containerd://2.3.8

$ k0s etcd member-list
{"members":{"bedoya.sytes.net":"https://10.203.77.13:2380",
            "huallpa.sytes.net":"https://10.203.77.11:2380",
            "vilca.sytes.net":"https://10.203.77.12:2380"}}

$ k0s kubectl get --raw /readyz
ok
```

Componentes del plano de control y de red observados en `kube-system`: CoreDNS 2/2, kube-router 2/2, kube-proxy 2/2, konnectivity-agent 2/2, metrics-server 1/1 y `nllb-*` en cada trabajador.

## 4. Caída y recuperación de controladores

### 4.1 Caída de vilca (c2)

Se detuvo el servicio con `systemctl stop k0scontroller`. El API siguió respondiendo a través de HAProxy y el clúster conservó el quórum (2 de 3 miembros):

```text
--- con c2 caido: API via HAProxy
NAME                STATUS   ROLES    AGE   VERSION
cortez2.sytes.net   Ready    <none>   22m   v1.37.3+k0s
vm-debian           Ready    <none>   21m   v1.37.3+k0s

--- con c2 caido: etcd
{"members":{"bedoya...":"https://10.203.77.13:2380",
            "huallpa...":"https://10.203.77.11:2380",
            "vilca...":"https://10.203.77.12:2380"}}

--- con c2 caido: aplicacion NodePort
cortez2=200 vmdebian=200
```

### 4.2 Caída de huallpa (c1)

Se repitió el ensayo deteniendo el controlador de huallpa. Desde vilca y bedoya se pudo consultar el API y listar los pods de la aplicación; el clúster continuó operando con los dos controladores restantes.

### 4.3 Recuperación

Tras `systemctl start k0scontroller`, los tres controladores volvieron a `active`, `/readyz` devolvió `ok` y etcd mantuvo sus tres miembros. La comprobación final se hizo con el kubeconfig que apunta a HAProxy.

## 5. Mantenimiento de un trabajador, PDB y actualización

```text
$ k0s kubectl -n prod get pdb web
NAME   MIN AVAILABLE   MAX UNAVAILABLE   ALLOWED DISRUPTIONS   AGE
web    1               N/A               1                     4m44s

$ k0s kubectl drain cortez2.sytes.net --ignore-daemonsets --delete-emptydir-data --timeout=150s
node/cortez2.sytes.net cordoned
evicting pod prod/web-...
pod/web-... evicted
node/cortez2.sytes.net drained

$ k0s kubectl -n prod get pods -o wide
NAME                   READY   STATUS    RESTARTS   AGE   IP            NODE
web-...-mltzq          1/1     Running   0          9s    10.244.1.12   vm-debian
web-...-p7qvj          1/1     Running   0          38s   10.244.1.11   vm-debian
```

- La réplica evacuada se reprogramó en vm-debian y el Deployment volvió a **2/2 Ready** con el nodo drenado.
- El PDB `minAvailable: 1` impidió dejar la aplicación sin réplicas.
- El NodePort respondió **200** durante el drenaje.
- Tras `uncordon` y `rollout restart`, las dos réplicas quedaron repartidas otra vez entre cortez2 y vm-debian.

La estrategia del Deployment es `maxUnavailable: 0` y `maxSurge: 1`; la dispersión entre nodos es `ScheduleAnyway` para que ambas réplicas puedan convivir en el nodo superviviente.

## 6. Seguridad: PSA y NetworkPolicy

### 6.1 Pod Security Admission `restricted`

```text
$ k0s kubectl -n prod run psa-test --image=busybox:1.36 --restart=Never \
    --overrides='{"spec":{"containers":[{"name":"c","image":"busybox:1.36",
    "securityContext":{"privileged":true}}]}}' -- sleep 5
Error from server (Forbidden): pods "psa-test" is forbidden:
violates PodSecurity "restricted:latest": privileged (...),
allowPrivilegeEscalation != false, unrestricted capabilities,
runAsNonRoot != true, seccompProfile (...)
```

El API rechazó el pod antes de crearlo.

### 6.2 NetworkPolicy de denegación por defecto

Se creó una sonda compatible con `restricted` (usuario 101, `drop: [ALL]`, `seccompProfile: RuntimeDefault`, sin privilegios) dentro del namespace `prod`:

```text
$ k0s kubectl -n prod exec probe -- nslookup web.prod.svc.cluster.local
Server:  10.96.0.10
Name:    web.prod.svc.cluster.local
Address: 10.104.150.3

$ k0s kubectl -n prod exec probe -- wget -q -T4 -O- http://web.prod.svc.cluster.local/
wget: can't connect to remote host (10.104.150.3): Connection refused

$ k0s kubectl -n prod exec probe -- wget -q -T4 -O- http://10.96.0.1:443/
wget: can't connect to remote host (10.96.0.1): Connection refused
```

Resultado: el DNS está permitido por `allow-dns-egress`, pero el egreso HTTP y el acceso al Service del API quedan denegados por `default-deny-all`. La sonda se eliminó al terminar.

## 7. Publicación de la aplicación

```text
$ curl -s -m 5 -o /dev/null -w 'cortez2=%{http_code} vmdebian=%{http_code}\n' \
    http://10.203.77.21:30080/ http://10.203.77.22:30080/
cortez2=200 vmdebian=200

$ curl -s -m 5 -o /dev/null -w 'publico=%{http_code}\n' http://IP_PUBLICA_CORTEZ2:30080/
publico=200
```

La IP pública de vm-debian no acepta el NodePort porque el proveedor la mantiene detrás de NAT y no reenvía el puerto; el servicio sigue disponible por la IP pública de cortez2. La prueba desde un equipo Windows externo también devolvió **200**.

El API a través de HAProxy responde `401` en `/version` sin credenciales, lo que confirma que el TLS y la autenticación funcionan; con el kubeconfig administrativo las consultas devuelven los nodos y pods.

## 8. Respaldo y restauración de validación

```text
$ k0s backup --save-path /root/backups
$ ls -lh /root/backups/
-rw-r--r-- 1 root root 769K k0s_backup_2026-12-11T13_27_49_000Z.tar.gz

$ sha256sum k0s_backup_2026-12-11T13_27_49_000Z.tar.gz
10e1cdf44a789a426662e30803df4279a5f9a6813fa9f462b7086b214f05bed6
```

Contenido: `etcd-snapshot.db` y el material `pki/` (CA, certificados y claves). Antes del respaldo se creó el ConfigMap testigo `testigo-entrega` con la marca `20261211T182750Z`.

La restauración se validó en **vilca**, con el servicio detenido y un `--data-dir` aislado para no tocar el estado del clúster:

```text
$ systemctl stop k0scontroller
$ k0s restore /root/k0s_backup_2026-12-11T13_27_49_000Z.tar.gz \
    --data-dir /tmp/k0s-restore-test --config-out /tmp/k0s-restore-test/k0s.yaml
$ find /tmp/k0s-restore-test -maxdepth 2 -type d
/tmp/k0s-restore-test
/tmp/k0s-restore-test/etcd
/tmp/k0s-restore-test/etcd/member
/tmp/k0s-restore-test/manifests
/tmp/k0s-restore-test/pki
```

La restauración reconstruyó el directorio de etcd, el material PKI, los manifiestos y el `k0s.yaml` con `metricsPort: 8099` y `nodeLocalLoadBalancing`; ocupó 69 MB. Después se reinició vilca y el clúster volvió a mostrar los tres miembros de etcd y los dos trabajadores `Ready`.

> No se sobrescribió `/var/lib/k0s` de ningún controlador en producción. El procedimiento de recuperación completo está documentado en la guía; una restauración in-place debe ensayarse en un laboratorio aislado antes de aplicarla.

## 9. Limitaciones conocidas

- Los trabajadores tienen 1 vCPU y alrededor de 1 GB de RAM; se añadió swap y `vm.swappiness=10`, pero no conviene programar más cargas.
- vm-debian está detrás de NAT: no recibe tráfico entrante por su IP pública. La publicación externa usa cortez2.
- HAProxy en cortez2 es un punto único para el acceso **administrativo**; el plano de control sigue siendo accesible por NLLB en cada nodo y por las IP de WireGuard.
- etcd tolera la caída de **un** controlador (2 de 3). No se promete continuidad con dos controladores caídos.
- El respaldo incluye claves privadas: debe guardarse cifrado y fuera de los VPS.

## 10. Reproducción rápida

```bash
# 1. Estado del clúster
export KUBECONFIG=/root/kubeconfig-ha.yaml
k0s kubectl get nodes -o wide
k0s etcd member-list
k0s kubectl get --raw /readyz

# 2. Aplicación y seguridad
k0s kubectl apply -f kubernetes/seguridad/networkpolicy-default-deny.yaml
k0s kubectl apply -f kubernetes/demo.yaml
k0s kubectl -n prod rollout status deploy/web --timeout=180s
k0s kubectl -n prod get deploy,svc,pdb,pods -o wide

# 3. Publicación
curl -s -o /dev/null -w '%{http_code}\n' http://10.203.77.21:30080/

# 4. Respaldo
sudo k0s backup --save-path /root/backups
```
