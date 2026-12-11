# Alta disponibilidad con Kubernetes

Guía de implementación en cinco VPS Linux con K3s, etcd integrado y dos réplicas de la aplicación web. Ejecute cada bloque en el nodo indicado. Las direcciones privadas son ejemplos.

**Distribución:** cp1, cp2 y cp3 mantienen el plano de control. wk1 y wk2 ejecutan la aplicación. Para acceso transparente ante la caída de un servidor, prepare el balanceador privado de la sección 10 antes de instalar.

**Orden de trabajo:** prepare los VPS y las reglas de red (1–3), construya el clúster (4–5), guarde el respaldo con su token (7 y 11) y recién entonces realice las pruebas de fallo (6). Use los controles 8–12 para recopilar evidencias.

## Del diseño de la Unidad II al laboratorio actual

La figura 1 del informe (p. 13) separa acceso, control, aplicaciones y servicios de plataforma. La figura 2 (p. 14) distribuye máquinas virtuales entre hosts Proxmox. En esta implementación cada VPS ya es una máquina Linux del proveedor. La figura 4 (p. 21) sirve para identificar qué flujos deben permanecer privados. [Consultar las figuras originales](fuentes/Documento_Tecnico_II_Unidad.pdf#page=13).

| Función y tecnología del diseño | Implementación en cinco VPS | Cómo se comprueba o cuándo se incorpora |
| --- | --- | --- |
| Virtualización con Proxmox y segmentación por VLAN | El proveedor aloja cinco VPS conectados por red privada. Sus reglas de red limitan el acceso por origen. | Registrar red, zona y dominio de fallo de cada VPS. |
| Kubernetes, runtime y etcd | K3s con containerd en los cinco nodos. Solo cp1–cp3 votan en etcd. | Revisar roles de nodo y confirmar una escritura mientras se interviene un servidor. |
| HAProxy y Keepalived para el API | El procedimiento principal usa un balanceador TCP privado gestionado. Si el proveedor admite una IP privada flotante entre trabajadores, se puede instalar HAProxy y Keepalived en wk1 y wk2. | La variante requiere aprobar la movilidad de la IP y el tráfico VRRP con el proveedor. HAProxy escucharía en esa IP:6443 y apuntaría a los tres cp:6443. Probar conmutación antes de usarla como dirección de registro. |
| Cilium y políticas de red | Este recorrido instala Flannel VXLAN y el controlador de políticas integrado en K3s. La política del repositorio crea un entorno restringido en prod. | Comprobar tráfico entre pods de agentes distintos. Una instalación con Cilium requiere diseñar el CNI antes de crear el clúster. |
| MetalLB y Traefik | Se aprovechan Traefik y ServiceLB incluidos en K3s. El Ingress de la sección 9 publica la demo por HTTP privado. | Verificar la ruta por nombre de host. MetalLB requeriría un rango de IP anunciado por la red del proveedor y desactivar ServiceLB. |
| Longhorn y CloudNativePG | La demo web carece de estado. Estos componentes corresponden a una ampliación para volúmenes replicados y PostgreSQL. | Antes de instalarlos, dimensionar disco, memoria y dominios de fallo. Dos agentes solo ofrecen dos ubicaciones independientes para réplicas de datos. |
| Prometheus, Grafana y Loki | La aceptación inicial usa sondas HTTP, eventos y registros. | Para mantener históricos, dimensionar almacenamiento y retención e incorporar métricas y registros. |
| Velero y MinIO | El laboratorio respalda etcd y conserva la copia externa junto con un mecanismo separado para recuperar el token. | Para aplicaciones con datos, incorporar respaldo de recursos y volúmenes y validar una restauración independiente de la copia de etcd. |

## 1. Topología y recursos

En el panel del proveedor cree primero una red privada y cinco instancias Linux con systemd en esa red. Seleccione SSD, inyecte su clave SSH y asigne cp1, cp2, cp3, wk1 y wk2 como nombres. Asocie las reglas de red descritas a continuación antes del arranque de K3s. Anote para cada instancia el identificador, zona, IP de gestión, IP privada y dispositivo de disco. Valide el acceso por SSH y sudo antes de continuar.

La figura 2 separa el balanceo, el control y las cargas entre hosts físicos. En el laboratorio, cp1, cp2 y cp3 ejecutan K3s server y etcd. wk1 y wk2 ejecutan K3s agent. Solicite dominios de fallo diferentes al proveedor y registre cuáles corresponden a cada nodo.

[Figura 2. Despliegue del diseño original (PDF, página 14)](fuentes/Documento_Tecnico_II_Unidad.pdf#page=14)

Use Linux de 64 bits con systemd, discos SSD y red privada entre los cinco VPS. Reserve por servidor al menos 2 vCPU y 2 GB RAM para K3s, con margen adicional para el sistema. Dimensione los agentes según las aplicaciones. Registre RAM, CPU, disco, versión de Linux e IP antes de instalar.

## 2. Red y acceso administrativo

Direcciones de ejemplo en una red privada /24: cp1 .11, cp2 .12, cp3 .13, wk1 .21 y wk2 .22, bajo 10.20.0.0/24. Sustituya estas direcciones en todos los comandos. Evite solapar la red privada con las redes predeterminadas de pods 10.42.0.0/16 y servicios 10.43.0.0/16.

La figura 4 distingue gestión, tráfico de nodos y almacenamiento. En los VPS use la red privada del proveedor y sus reglas de entrada. Permita SSH TCP 22 solo desde administración, TCP 6443 hacia los servidores desde nodos y administración, TCP 2379–2380 solo entre servidores y TCP 10250 y UDP 8472 entre las cinco IP privadas. Mantenga VXLAN fuera de Internet.

Para un punto de acceso estable configure un balanceador TCP privado del proveedor en el puerto 6443 con los tres servidores como destinos y comprobación de salud. Use su nombre DNS como API en los comandos. Sin balanceador, use inicialmente la IP de cp1 y registre las otras IP para acceso directo durante mantenimiento.

## 3. Preparación de cada VPS

Ejecute todos los bloques de instalación en una sesión root con Bash. Asigne a cada host su nombre y su IP privada real. Identifique la interfaz que alcanza otro nodo privado y confirme sincronización horaria, espacio y acceso HTTPS al instalador y al registro de imágenes.

```bash
read -rp "Nombre único de este nodo (cp1/cp2/cp3/wk1/wk2): " NODO
hostnamectl set-hostname "$NODO"
ip -br addr
ip route get 10.20.0.12   # usar otro nodo privado
timedatectl status
df -h /var
free -h
nproc
```

Seleccione una versión publicada de K3s con el mismo valor en los cinco nodos. Descargue y revise el instalador antes de ejecutarlo. En Bash, introduzca los valores del nodo actual:

```bash
read -rp "Versión exacta K3s (v…+k3s…): " INSTALL_K3S_VERSION
export INSTALL_K3S_VERSION
read -rp "IP privada local: " NODE_IP
read -rp "Interfaz privada: " IFACE
read -rp "DNS o IP privada de acceso al API: " API
curl -fsSLo /root/install-k3s.sh https://get.k3s.io
less /root/install-k3s.sh
```

## 4. Construcción del plano de control

En cp1 inicialice una sola vez el clúster etcd. Use los mismos parámetros de red y el mismo nombre de acceso al API en los tres servidores.

```bash
sh /root/install-k3s.sh server --cluster-init \
  --node-ip "$NODE_IP" --advertise-address "$NODE_IP" \
  --flannel-iface "$IFACE" --tls-san "$API"
systemctl is-active k3s
k3s kubectl get nodes -o wide
```

Obtenga como administrador el token de /var/lib/rancher/k3s/server/token de cp1 mediante un canal privado. En cp2 y después en cp3, introduzca ese valor sin eco y únase por la IP de cp1. No incluya el token en evidencias.

```bash
read -rsp "Token de unión: " K3S_TOKEN; echo
export K3S_TOKEN
sh /root/install-k3s.sh server --server https://10.20.0.11:6443 \
  --node-ip "$NODE_IP" --advertise-address "$NODE_IP" \
  --flannel-iface "$IFACE" --tls-san "$API"
unset K3S_TOKEN
k3s kubectl get nodes -o wide
```

Antes de añadir agentes, confirme tres nodos Ready con los roles de servidor y etcd. Si falla la unión, revise versión, reloj, conectividad, token y journalctl -u k3s -n 80.

## 5. Agentes y aplicación de prueba

En wk1 y wk2 complete la preparación de la sección 3 e introduzca el token de unión. API debe resolver y responder desde ambos agentes.

```bash
read -rsp "Token de unión: " K3S_TOKEN; echo
export K3S_TOKEN
sh /root/install-k3s.sh agent --server "https://${API}:6443" \
  --node-ip "$NODE_IP" --flannel-iface "$IFACE"
unset K3S_TOKEN
systemctl is-active k3s-agent
```

En cp1, con Git instalado, descargue el manifiesto del proyecto y despliegue la demo en default. La política de seguridad del repositorio corresponde al namespace prod.

```bash
git clone https://github.com/IvanQuispeHuallpa/so2-proyecto-kubernetes.git
cd so2-proyecto-kubernetes
k3s kubectl label nodes wk1 wk2 rol=aplicacion --overwrite
k3s kubectl apply -n default -f kubernetes/demo.yaml
k3s kubectl rollout status -n default deployment/web --timeout=180s
k3s kubectl get nodes -o wide
k3s kubectl get pods -n default -l app=web -o wide
```

Compruebe dos réplicas Ready en trabajadores distintos. El servicio es ClusterIP. Para la prueba local abra dos terminales en el mismo servidor:

```bash
k3s kubectl port-forward -n default service/web 8080:80
# Segunda terminal
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:8080
```

## 6. Aceptación y pruebas de continuidad

Registre fecha UTC, versión, nodos, pods y endpoints antes y después de cada prueba. Conserve los registros depurados junto al identificador de la ejecución. Un port-forward depende del pod seleccionado y debe restablecerse si ese pod desaparece.

Para medir el servicio desde dentro del clúster, abra una sesión de prueba con el siguiente comando. Deje correr el bucle mientras otro operador realiza una única intervención. Anote el nodo del cliente para distinguir su propia caída.

```bash
k3s kubectl run sonda --image=busybox:1.36 --restart=Never -- \
  sh -c 'while true; do date -u; wget -q -T 2 -O /dev/null http://web && echo OK || echo FALLO; sleep 1; done'
k3s kubectl get pod sonda -o wide
k3s kubectl logs -f sonda
```

En una ventana autorizada y con los tres servidores sanos, detenga k3s en un solo servidor. Desde otro servidor confirme la capacidad de escribir creando un ConfigMap de prueba. Arranque el servicio intervenido y espere tres servidores Ready antes de otro ensayo.

**En el servidor que se va a detener:**

```bash
systemctl stop k3s
```

**Desde otro servidor sano:**

```bash
k3s kubectl create configmap prueba-quorum --from-literal=estado=ok
k3s kubectl get configmap prueba-quorum
k3s kubectl delete configmap prueba-quorum
```

**En el servidor detenido:**

```bash
systemctl start k3s
```

Para mantenimiento de un agente, ejecute cordon, luego drain con --ignore-daemonsets en un trabajador del laboratorio. Revise eventos si la evacuación queda bloqueada. Verifique pods, endpoints y lecturas de la sonda. Al terminar ejecute uncordon sobre el mismo nodo. Criterios: escritura aceptada con dos servidores, peticiones registradas y recuperación de cinco nodos Ready.

Comandos de mantenimiento para wk1. Use un trabajador del laboratorio sin datos locales que deban preservarse. El drenaje puede dejar una réplica en espera por falta de capacidad.

```bash
k3s kubectl cordon wk1
k3s kubectl drain wk1 --ignore-daemonsets --timeout=180s
k3s kubectl get pods -o wide
k3s kubectl uncordon wk1
k3s kubectl get nodes
k3s kubectl delete pod sonda
```

## 7. Respaldo, recuperación y diagnóstico

Guarde un snapshot antes de intervenir. Copie el archivo generado y el token de servidor a almacenamiento cifrado externo. El snapshot de etcd contiene el estado del clúster. Los volúmenes de aplicaciones requieren su propio respaldo.

```bash
k3s etcd-snapshot save --name antes-mantenimiento
k3s etcd-snapshot ls
ls -lh /var/lib/rancher/k3s/server/db/snapshots/
```

Ensaye restauración en una red aislada con la misma versión, el token original, la configuración del servidor y una copia verificada del snapshot. Detenga K3s en los servidores de ese entorno. En el primer servidor ejecute la restauración y reinicie el servicio.

```bash
k3s server --cluster-reset --cluster-reset-restore-path=/ruta/snapshot
systemctl start k3s
```

En los otros servidores del ensayo conserve una copia de su directorio de base de datos y retírelo de la ruta activa con K3s detenido antes de reincorporarlos, siguiendo el procedimiento oficial. Compruebe nodos, recursos y lecturas de la aplicación. Registre la hora del snapshot, de la restauración y de la primera petición correcta.

Si una réplica queda Pending, examine describe pod y las etiquetas de wk1/wk2. Si aparece ImagePullBackOff, revise DNS y salida al registro. Para Service sin respuesta compruebe endpointslices y readiness. Ante errores de certificado revise el nombre de acceso y tls-san.

```bash
k3s kubectl get events -A --sort-by=.lastTimestamp
k3s kubectl get endpointslices -l kubernetes.io/service-name=web
journalctl -u k3s-agent -n 80 --no-pager
```

## 8. Inventario y comprobación de rutas

| Nodo | IP privada de ejemplo | Servicios | Etiqueta de trabajo |
| --- | --- | --- | --- |
| cp1 | 10.20.0.11 | K3s server y etcd inicial | Sin rol=aplicacion |
| cp2 | 10.20.0.12 | K3s server y etcd | Sin rol=aplicacion |
| cp3 | 10.20.0.13 | K3s server y etcd | Sin rol=aplicacion |
| wk1 | 10.20.0.21 | K3s agent | rol=aplicacion |
| wk2 | 10.20.0.22 | K3s agent | rol=aplicacion |

Tras instalar el primer servidor, compruebe desde cada nodo que la ruta usa la NIC privada y que el API escucha en TCP 6443. Antes de instalar K3s una conexión rechazada puede indicar que aún no existe el servicio. Una espera agotada tras la instalación exige comprobar la ruta y las reglas en ambos extremos.

```bash
ip route get 10.20.0.11
# Desde cp2, cp3 y los agentes, con netcat instalado
nc -vz -w 3 10.20.0.11 6443
# En el servidor que debe atender
ss -lnt | grep 6443
systemctl status k3s --no-pager
```

## 9. Comprobación de la red de pods y del Service

El selector del Service debe coincidir con la etiqueta app=web del Deployment. El controlador publica EndpointSlices con las direcciones de los pods que pasan la comprobación de disponibilidad. Un Service existente sin endpoints listos no constituye una aplicación operativa.

```bash
k3s kubectl -n default get service web -o wide
k3s kubectl -n default get pods -l app=web --show-labels -o wide
k3s kubectl -n default get endpointslice -l kubernetes.io/service-name=web -o yaml
```

Compruebe desde dentro del namespace tanto la resolución DNS como HTTP. Si resuelve el nombre y no responde la IP del pod remoto, revise VXLAN y la interfaz seleccionada. Si responde el pod y falla el Service, examine selector, puertos y estado de readiness.

```bash
k3s kubectl run prueba-red --image=busybox:1.36 --restart=Never -- sleep 300
k3s kubectl wait --for=condition=Ready pod/prueba-red --timeout=90s
k3s kubectl exec prueba-red -- nslookup web.default.svc.cluster.local
k3s kubectl exec prueba-red -- wget -S -O /dev/null http://web
k3s kubectl delete pod prueba-red
```

### Publicar la demo con Traefik en la red privada

Ejecute en cp1 después de comprobar los endpoints de web. El ejemplo usa el namespace default y el nombre de prueba web.lab.test. Mantenga TCP 80 accesible únicamente desde la red de prueba. Verifique que el IngressClass traefik exista, que el controlador esté disponible y que el pod de ServiceLB esté listo en el nodo elegido. Si esos componentes están deshabilitados, complete primero su instalación o utilice la prueba interna del Service.

```bash
k3s kubectl get ingressclass traefik
k3s kubectl -n kube-system rollout status deploy/traefik --timeout=180s
k3s kubectl -n kube-system get pods -o wide
k3s kubectl -n default create ingress web-lab --class=traefik \
  --rule='web.lab.test/*=web:80' --dry-run=client -o yaml | k3s kubectl apply -f -
k3s kubectl -n default describe ingress web-lab
```

Desde un cliente con ruta privada hacia un VPS que aloje un pod listo de svclb-traefik, use su IP en esta prueba. La opción --resolve envía la cabecera Host correcta sin modificar el DNS del cliente.

```bash
read -rp "IP privada del nodo de entrada: " ENTRADA
curl --resolve "web.lab.test:80:${ENTRADA}" -i http://web.lab.test/
```

Resultado esperado: HTTP 200 y respuesta de nginx. Repita con una segunda IP que tenga un pod de ServiceLB listo. Si hay 404, revise host, ruta y clase del Ingress. Si no se establece la conexión TCP, revise reglas privadas, puerto 80 y ubicación de ServiceLB. Esta prueba usa HTTP dentro de la red privada. Para acceso público se necesita un dominio propio, un certificado TLS y una política de entrada definida.

[Servicios de red y Traefik en K3s](https://docs.k3s.io/networking/networking-services)

## 10. Acceso estable y prueba del balanceador

Configure el frontend privado del proveedor en TCP 6443 y tres destinos privados en ese mismo puerto. Habilite una comprobación de salud por destino. Use un registro DNS que resuelva hacia el frontend y configure ese nombre en --tls-san desde la instalación. La comprobación TCP acredita que el puerto acepta conexiones. La ruta /readyz del API da una señal adicional sobre disponibilidad interna.

En un servidor sano, pruebe la conexión al nombre estable con el kubeconfig administrativo local. El parámetro --server modifica solo este comando. La CA y las credenciales se toman del kubeconfig.

```bash
read -rp "DNS del balanceador privado: " API
k3s kubectl --server="https://${API}:6443" get --raw="/readyz?verbose"
k3s kubectl --server="https://${API}:6443" get nodes
```

Durante la parada de un servidor, repita la lectura y una escritura por el mismo DNS desde otro servidor sano. Compare con una conexión directa a cp2. Si el acceso directo funciona y el frontend falla, revise destinos, intervalos de salud y reglas de entrada del balanceador. Registre cuánto tarda en retirar el destino caído.

## 11. Respaldo verificable y recuperación del servicio

Antes del snapshot cree un recurso testigo con una marca única. Registre su valor y la hora UTC en el acta. Copie el snapshot al almacenamiento externo usando el canal administrativo del equipo y compare el SHA-256 en origen y destino. La prueba de restauración usa una red aislada y el token original.

```bash
marca=$(date -u +%Y%m%dT%H%M%SZ)
k3s kubectl create configmap "testigo-$marca" --from-literal=marca="$marca"
k3s etcd-snapshot save --name "prueba-$marca"
k3s etcd-snapshot ls
# Indique la ruta exacta devuelta por el comando anterior
read -rp "Archivo de snapshot: " SNAP
sha256sum "$SNAP"
```

En el primer servidor restaurado consulte el ConfigMap creado antes de la copia. Compruebe que la marca coincide y registre la antigüedad de la copia. Después de unir los demás servidores compruebe nuevamente la escritura. Los datos persistentes de las aplicaciones se prueban por separado.

```bash
k3s kubectl get configmap "testigo-$marca" -o jsonpath='{.data.marca}'
k3s kubectl get nodes -o wide
k3s kubectl get pods -A
```

Si el terminal de restauración es distinto, recupere el valor de marca del acta antes de ejecutar la consulta. Conserve el archivo de respaldo hasta que un segundo integrante confirme la restauración.

## 12. Registro de pruebas y cierre de la construcción

| Prueba | Registrar antes y después | Aceptar cuando |
| --- | --- | --- |
| API por DNS | Destino, fecha UTC y respuesta de readyz | El acceso continúa por un servidor sano. |
| Fallo de un votante | ConfigMap, hora, nodo intervenido | La escritura termina y se lee desde otro servidor. |
| Evacuación de agente | Pods, nodos, peticiones y eventos | Se conserva un endpoint sano y se registra toda interrupción. |
| Restauración | Hash, testigo, horas y versión | El testigo restaurado coincide con el anterior. |

Use nombres de archivos con fecha UTC y caso de prueba. El siguiente bloque captura una línea base en el servidor administrativo. Repítalo tras recuperar la plataforma. Revise los archivos antes de compartirlos.

```bash
caso="evidencia-$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -m 700 "$caso"
k3s --version > "$caso/version.txt"
k3s kubectl get nodes -o wide > "$caso/nodos.txt"
k3s kubectl get pods -A -o wide > "$caso/pods.txt"
k3s kubectl get events -A --sort-by=.lastTimestamp > "$caso/eventos.txt"
```

Para cerrar, confirme que ningún trabajador siga SchedulingDisabled, que dos pods web estén listos y que la sonda temporal haya terminado. Registre cualquier diferencia entre el plano de diseño y la ubicación real de los servidores.

## Referencias

- [Requisitos y puertos de K3s](https://docs.k3s.io/installation/requirements)

- [Alta disponibilidad con etcd integrado](https://docs.k3s.io/datastore/ha-embedded)

- [Copias de seguridad y restauración](https://docs.k3s.io/datastore/backup-restore)

- [Informe técnico de la Unidad II](https://ivanquispehuallpa.github.io/so2-proyecto-kubernetes/fuentes/Documento_Tecnico_II_Unidad.pdf)

- [Ensayo científico sobre la arquitectura de Kubernetes](https://ivanquispehuallpa.github.io/so2-proyecto-kubernetes/fuentes/Ensayo_Cientifico_Kubernetes_Architecture.docx)

- [Documentación de Service y EndpointSlices](https://kubernetes.io/docs/concepts/services-networking/service/)
