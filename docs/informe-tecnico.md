# Informe técnico del clúster Kubernetes de alta disponibilidad

**Proyecto:** Alta disponibilidad con Kubernetes sobre cinco VPS Debian  
**Curso:** Sistemas Operativos II  
**Docente:** Dr. Renzo Taco Coayla  
**Integrantes:** Arturo Sebastián Cutipa Flores · Carlos Raúl Jimenez Laura · Milagros Shadu Ludeña Bedoya · Cortez Apaza Sebastian Alejandro · Vilca Barrientos Luis Fernando · Quispe Huallpa Ivan  
**Institución:** Universidad Privada de Tacna, Facultad de Ingeniería, Escuela de Ingeniería de Sistemas  
**Fecha de implementación y evidencias:** 11 de diciembre de 2026  
**Sitio del proyecto:** <https://ivanquispehuallpa.github.io/so2-proyecto-kubernetes/>

> **Nota sobre datos sensibles.** Este informe usa exclusivamente las direcciones privadas de la malla WireGuard (`10.203.77.0/24`). No incluye direcciones públicas de los VPS, contraseñas, claves privadas ni rutas de credenciales. Las direcciones públicas se sustituyen por descripciones como «IP pública de cortez2» y los secretos se mantienen fuera del repositorio y de la documentación versionada.

## Resumen ejecutivo

El proyecto implementa y valida un clúster de Kubernetes de alta disponibilidad sobre cinco servidores privados virtuales (VPS) con Debian 12 y Debian 13, contratados en un proveedor de nube. La solución usa **k0s v1.37.3+k0s.0** con **tres controladores** que ejecutan etcd y el API de Kubernetes, **dos trabajadores** que alojan las cargas, y una **malla WireGuard completa** que conecta los cinco nodos a través de Internet. Sobre esa base se desplegó una aplicación web de demostración con dos réplicas, publicación mediante NodePort, políticas de seguridad restrictivas y un procedimiento de respaldo con validación de restauración.

La decisión central fue separar el plano de control del plano de datos y construir la red del clúster sobre una malla cifrada punto a punto. Los controladores no ejecutan kubelet ni pods; los trabajadores usan kube-router y rutas directas por `wg0` para alcanzar las subredes de pods del otro nodo. El acceso administrativo se estabilizó con HAProxy en cortez2, mientras que cada trabajador usa el balanceo local (NLLB, Envoy) de k0s para llegar al API sin depender de una IP fija. La aplicación `prod/web` corre con dos réplicas de nginx sin privilegios, expuestas en el NodePort `30080`, con `PodDisruptionBudget` de `minAvailable: 1` y actualización progresiva `maxUnavailable: 0`.

Los resultados verificables son:

- **20 de 20 enlaces** de la malla WireGuard correctos; cada nodo ve a los otros cuatro.
- **3 de 3 miembros etcd** activos y `/readyz` con respuesta `ok`.
- **2 de 2 trabajadores** en estado `Ready`, con la aplicación **2/2** y HTTP **200** en ambos NodePort.
- **Tolerancia a fallos del plano de control**: se detuvieron vilca y después huallpa, de forma secuencial; el API siguió respondiendo por HAProxy y la aplicación no perdió réplicas.
- **Mantenimiento sin corte**: el drenaje de cortez2 con PDB respetó `minAvailable: 1`, reprogramó la réplica en vm-debian y mantuvo HTTP 200.
- **Seguridad efectiva**: Pod Security Admission `restricted` rechazó un pod privilegiado; la política de denegación por defecto bloqueó el egreso HTTP y el acceso al Service del API, manteniendo el DNS permitido.
- **Respaldo y restauración**: archivo de 769 KB con etcd y material PKI, SHA-256 registrado, restauración validada en un directorio aislado de 69 MB sin sobrescribir el estado real.

Las limitaciones se documentan sin ocultarlas: los nodos tienen 1 vCPU y alrededor de 1 GB de RAM; vm-debian está detrás de NAT y no recibe el NodePort por su IP pública; HAProxy es un punto único para el acceso administrativo; etcd solo tolera la caída de un controlador; y el respaldo aún no se almacena cifrado fuera de los VPS. El proyecto demuestra continuidad del plano de control y del servicio dentro de esos límites, no una promesa de disponibilidad de nivel producción.

## 1. Introducción

### 1.1 Contexto

La alta disponibilidad (HA) es la capacidad de un sistema de seguir prestando servicio cuando falla un componente. En Kubernetes, la HA combina dos problemas distintos: la continuidad del **plano de control**, que depende del quórum de etcd y de la disponibilidad del API, y la continuidad del **plano de datos**, que depende de que existan réplicas suficientes, programadas en nodos distintos y con un mecanismo de publicación estable.

El curso de Sistemas Operativos II plantea implementar esa continuidad sobre infraestructura real, no solo sobre un diagrama. El equipo disponía de cinco VPS Debian de recursos modestos, utilizados además para otros servicios del curso y del laboratorio. Esa restricción obligó a tomar decisiones de diseño diferentes a las de un clúster de producción: no había red privada del proveedor, no había balanceador de carga externo, no había almacenamiento compartido y la memoria de los trabajadores era inferior a 1 GB en un caso.

### 1.2 Problema

El problema técnico se puede formular así: **¿cómo construir un clúster Kubernetes con quórum de etcd, trabajadores separados y acceso administrativo estable sobre cinco VPS que no comparten una red privada, sin interrumpir los servicios que ya ejecutan y sin presupuesto para infraestructura adicional?**

La formulación incluye cuatro restricciones que condicionan la solución:

1. **Ausencia de red L2/L3 privada del proveedor.** Los VPS solo se ven por sus direcciones públicas, de modo que el clúster necesita una red superpuesta.
2. **Recursos limitados.** Los trabajadores tienen 1 vCPU y entre 900 MB y 1 GB de RAM; los controladores, 1 vCPU y unos 2 GB.
3. **Conviviencia con servicios existentes.** Vilca ejecuta poste.io; huallpa y bedoya ejecutan MariaDB, Apache, Squid o Docker; no se podía reinstalar el sistema operativo ni detener esos servicios.
4. **Direcciones públicas cambiantes o no reenviadas.** vm-debian está detrás de NAT y no recibe tráfico entrante por su IP pública, lo que impide publicar el NodePort desde ese nodo.

### 1.3 Objetivos

**Objetivo general.** Implementar un clúster Kubernetes de alta disponibilidad sobre cinco VPS Debian, con tres controladores etcd, dos trabajadores, red privada WireGuard, aplicación web replicada, acceso administrativo estable y controles de seguridad verificables.

**Objetivos específicos.**

- Construir una malla WireGuard de cinco nodos que transporte el tráfico del clúster y las rutas de pods.
- Desplegar k0s con tres controladores y dos trabajadores, verificando el quórum de etcd y el estado `Ready` de los nodos.
- Publicar la aplicación con dos réplicas, sondas, límites de recursos, PDB y una estrategia de actualización sin caída.
- Establecer un punto de acceso administrativo estable mediante HAProxy y balanceo local en los nodos.
- Aplicar defensa en profundidad: Pod Security Admission `restricted`, NetworkPolicy de denegación por defecto, RBAC mínimo y contexto de seguridad del contenedor.
- Ejecutar pruebas de fallo, mantenimiento, seguridad, publicación, respaldo y restauración, registrando evidencias reproducibles.
- Documentar la arquitectura, la operación, las limitaciones y el trabajo futuro con un nivel de detalle suficiente para reproducir el laboratorio.

### 1.4 Alcance

**Incluido en el alcance.**

- Aprovisionamiento lógico del clúster sobre los cinco VPS existentes.
- Malla WireGuard completa y direccionamiento privado.
- Plano de control k0s con etcd de tres miembros y NLLB.
- Dos trabajadores con kube-router, kube-proxy, konnectivity y CoreDNS.
- Aplicación de demostración `prod/web` y su publicación por NodePort.
- Seguridad de admisión, red y cargas.
- Respaldo de etcd y PKI, con validación de restauración en directorio aislado.
- Documentación, diagramas, manuales y presentación.

**Excluido del alcance.**

- Alta disponibilidad del proveedor, de la red pública o del enlace a Internet.
- Almacenamiento persistente compartido y stateful sets en producción.
- Balanceo geográfico, multi-región o multi-proveedor.
- Monitorización centralizada con retención histórica y alertas.
- Rotación automática de certificados y gestión externa de secretos.
- Restauración in-place sobre el clúster en producción.

### 1.5 Metodología

El trabajo siguió un ciclo de diseño, implementación y verificación:

1. **Levantamiento del inventario** de los cinco VPS, sus servicios previos, recursos y restricciones de red.
2. **Diseño de la topología** y de la red superpuesta, con direcciones privadas estables.
3. **Implementación por etapas**: preparación de hosts, WireGuard, clúster k0s, verificación, seguridad, aplicación, acceso y aceptación.
4. **Pruebas destructivas controladas**: caída de controladores, drenaje de un trabajador, rechazo de pods inseguros y bloqueo de egreso.
5. **Evidencia reproducible**: salidas de comandos, tablas de resultados y archivos de configuración en el repositorio.
6. **Documentación y publicación** en el sitio del proyecto.

Cada etapa dejó un criterio de salida verificable. La secuencia completa se representa en la Figura 6 y los resultados en la Figura 7.

## 2. Requisitos y criterios de aceptación

Los requisitos se formularon antes de la implementación y se evaluaron al final. La Tabla 1 resume el resultado.

**Tabla 1. Requisitos y criterios de aceptación.**

| ID | Requisito | Criterio de aceptación | Resultado |
| --- | --- | --- | --- |
| RF-01 | Plano de control con tres controladores y etcd | `k0s etcd member-list` muestra tres miembros y `/readyz` responde `ok` | Cumplido |
| RF-02 | Dos trabajadores listos | `kubectl get nodes` muestra cortez2 y vm-debian en `Ready` | Cumplido |
| RF-03 | Red privada entre los cinco nodos | Cada nodo alcanza a los otros cuatro; 20/20 enlaces | Cumplido |
| RF-04 | Aplicación replicada | `prod/web` con 2/2 pods `Running` y `Ready` | Cumplido |
| RF-05 | Publicación estable | NodePort 30080 responde HTTP 200 desde fuera del clúster | Cumplido |
| RF-06 | Acceso administrativo estable | kubectl funciona por HAProxy y por la IP WireGuard de un controlador | Cumplido |
| RF-07 | Tolerancia a fallo de un controlador | El API y la aplicación siguen disponibles tras detener un controlador | Cumplido |
| RF-08 | Mantenimiento sin corte | El drenaje de un trabajador respeta el PDB y mantiene 2/2 réplicas | Cumplido |
| RF-09 | Seguridad de admisión | Un pod privilegiado es rechazado por PSA `restricted` | Cumplido |
| RF-10 | Segmentación de red | La denegación por defecto bloquea egreso HTTP y API; el DNS funciona | Cumplido |
| RF-11 | Respaldo del estado | `k0s backup` genera un archivo con etcd y PKI, con hash registrado | Cumplido |
| RF-12 | Restauración validada | La restauración en directorio aislado reconstruye etcd, PKI y manifiestos | Cumplido |
| RNF-01 | No interrumpir servicios previos | poste.io, MariaDB, Apache, Squid y Docker siguen activos | Cumplido |
| RNF-02 | Recursos contenidos | La app usa 25m/32Mi por réplica y límites de 200m/96Mi | Cumplido |
| RNF-03 | Reproducibilidad | Configuración y comandos versionados en el repositorio | Cumplido |
| RNF-04 | Documentación | Informe, guía, evidencias, manuales y presentación publicados | Cumplido |

**Requisitos no funcionales de disponibilidad.** Se fijó como objetivo la continuidad ante el fallo de **un** controlador y ante el mantenimiento de **un** trabajador. No se prometió continuidad ante la caída simultánea de dos controladores, porque etcd pierde el quórum, ni ante la caída de los dos trabajadores, porque no quedaría capacidad de cómputo.

## 3. Visión general de la arquitectura

La solución se organiza en cuatro planos:

- **Plano de administración:** estación del administrador, kubeconfig y HAProxy en cortez2.
- **Plano de control:** tres controladores con API, scheduler, controller-manager y etcd.
- **Plano de datos:** dos trabajadores con kubelet, containerd, kube-router, kube-proxy y los pods.
- **Plano de red:** malla WireGuard `10.203.77.0/24`, pods `10.244.0.0/16` y services `10.96.0.0/12`.

La Figura 1 muestra la arquitectura general implementada.

![Figura 1. Arquitectura general del clúster: administración, plano de control, trabajadores y publicación de la aplicación.](diagramas/informe/fig01-arquitectura-general.png)

**Figura 1. Arquitectura general del clúster.** El administrador accede por HAProxy o por la malla; los controladores concentran el API y etcd; los trabajadores ejecutan las cargas y publican el NodePort. La malla WireGuard transporta todo el tráfico del clúster.

### 3.1 Principios de diseño

1. **Separar control y datos.** Los controladores no ejecutan kubelet ni pods. Esto reduce la superficie de ataque y evita que una carga con poca memoria compita con etcd.
2. **Usar la red como base de la confianza.** Todo el tráfico del clúster viaja por `wg0`; los puertos internos se abren solo al rango `10.203.77.0/24`.
3. **No depender de una IP fija para el API.** NLLB permite que kubelet y konnectivity lleguen a cualquier controlador; HAProxy ofrece un punto estable para el administrador.
4. **Mantener la aplicación sin estado y replicada.** Dos réplicas con PDB y dispersión suave permiten sobrevivir al mantenimiento de un trabajador.
5. **Aplicar seguridad por capas y verificar con pruebas negativas.** No basta con declarar políticas: se comprobó que rechazan lo que deben rechazar.
6. **Documentar los límites.** La honestidad sobre el NAT, la memoria y el punto único de HAProxy forma parte del diseño.

### 3.2 Flujo de una petición

Una petición externa sigue este recorrido:

1. El cliente envía HTTP al NodePort `30080` de cortez2.
2. kube-proxy aplica las reglas de iptables/conntrack y traduce el Service `web` a un pod.
3. Si el pod elegido está en cortez2, el tráfico llega por `kube-bridge`; si está en vm-debian, kube-router envía el paquete por `wg0`.
4. WireGuard cifra el paquete y lo entrega al peer de vm-debian, cuyo `AllowedIPs` incluye `10.244.1.0/24`.
5. La respuesta vuelve por el mismo camino, manteniendo el estado de conntrack.

La Figura 4 detalla este flujo y la Figura 2 muestra la malla que lo hace posible.

## 4. Infraestructura

### 4.1 Inventario de nodos

La Tabla 2 resume el inventario real. Los recursos se obtuvieron del sistema operativo y de la API de Kubernetes; el porcentaje de disco corresponde al momento del levantamiento.

**Tabla 2. Inventario de los cinco VPS.**

| Nodo | Rol | IP WireGuard | vCPU | RAM | Swap | Disco / uso | Sistema operativo | Servicios previos |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| huallpa | Controlador + etcd | `10.203.77.11` | 1 | ~1973 MiB | 1 GB | 15 GB / 48 % | Debian 13 (trixie) | MariaDB, Apache, Docker |
| vilca | Controlador + etcd | `10.203.77.12` | 1 | ~1973 MiB | ~1.5 GB | 49 GB / 14 % | Debian 13 (trixie) | poste.io (correo) |
| bedoya | Controlador + etcd | `10.203.77.13` | 1 | ~1967 MiB | 1 GB | 30 GB / 21 % | Debian 12 (bookworm) | MariaDB, Squid, Docker |
| cortez2 | Trabajador + HAProxy | `10.203.77.21` | 1 | ~960 MiB | ~2.5 GB | 25 GB / 33 % | Debian 12 (bookworm) | MariaDB, HAProxy |
| vm-debian | Trabajador (NAT) | `10.203.77.22` | 2 | ~903 MiB | 2 GB | 30 GB / 33 % | Debian 12 (bookworm) | poste.io |

Los nombres de nodo conservan el nombre del host y el sufijo de dominio interno del proveedor. En la API aparecen como `huallpa.sytes.net`, `vilca.sytes.net`, `bedoya.sytes.net`, `cortez2.sytes.net` y `vm-debian`; en este informe se usan los nombres cortos.

### 4.2 Recursos y presupuesto de memoria

Los trabajadores son el recurso más escaso. La capacidad y la memoria asignable reportadas por Kubernetes fueron:

- **cortez2:** 1 vCPU y 983 732 Ki de capacidad; 881 332 Ki asignables (~861 MiB).
- **vm-debian:** 2 vCPU y 925 204 Ki de capacidad; 822 804 Ki asignables (~803 MiB).

La aplicación solicita 32 MiB por réplica y limita 96 MiB. Con dos réplicas, el consumo garantizado es de 64 MiB, pero el uso real de nginx, CoreDNS, kube-router, kube-proxy, konnectivity y metrics-server es mayor. Por eso se añadió swap y se ajustó `vm.swappiness=10`, y por eso no se programaron cargas adicionales.

### 4.3 Swap y perfil de kubelet

Kubernetes prefiere nodos sin swap, pero en un laboratorio con menos de 1 GB de RAM es preferible tolerarla antes que provocar reinicios por falta de memoria. Se creó un archivo de swap en los cinco nodos y se añadió un perfil de kubelet:

```yaml
workerProfiles:
  - name: lab-swap
    values:
      failSwapOn: false
      memorySwap:
        swapBehavior: LimitedSwap
```

`LimitedSwap` permite que los pods usen swap de forma limitada, sin que el kubelet desactive el nodo por tener swap activa. El parámetro `vm.swappiness=10` reduce la tendencia del kernel a expulsar páginas de memoria al disco.

> **Lectura correcta del swap.** El swap no sustituye la RAM: aumenta la probabilidad de sobrevivir a un pico, a costa de latencia. Para producción se recomendaría al menos 2 vCPU y 4 GB de RAM por trabajador, sin swap.

### 4.4 Restricciones de la infraestructura

- **Sin red privada del proveedor.** Los VPS solo se comunican por sus IP públicas; la malla WireGuard es la red privada del clúster.
- **Sin balanceador externo.** No había un servicio de load balancer del proveedor ni una IP virtual compartida; HAProxy en cortez2 cubre el acceso administrativo.
- **vm-debian detrás de NAT.** Su IP pública no reenvía el NodePort; el tráfico entrante se publica por cortez2.
- **Servicios previos irrenunciables.** Vilca aloja correo y huallpa/bedoya alojan bases de datos y servicios web; el clúster tuvo que convivir con ellos.
- **Reloj y DNS del host.** Se mantuvo la sincronización horaria del sistema; etcd es sensible a desviaciones de reloj.

## 5. Diseño de la red

### 5.1 Direccionamiento

**Tabla 3. Plan de direccionamiento.**

| Red | CIDR | Uso |
| --- | --- | --- |
| Malla WireGuard | `10.203.77.0/24` | Nodos del clúster y tráfico de administración |
| Nodos | `10.203.77.11`–`10.203.77.13`, `.21`, `.22` | Direcciones estables de los cinco nodos |
| Pods | `10.244.0.0/16` | Subred global de pods |
| Pods cortez2 | `10.244.0.0/24` | Subred local del trabajador 1 |
| Pods vm-debian | `10.244.1.0/24` | Subred local del trabajador 2 |
| Services | `10.96.0.0/12` | Direcciones virtuales de Service |
| API ClusterIP | `10.96.0.1` | Service `kubernetes` |
| DNS ClusterIP | `10.96.0.10` | CoreDNS |
| Service web | `10.104.150.3` | Service `prod/web` |

### 5.2 Malla WireGuard

Cada nodo tiene una interfaz `wg0` con su dirección `/24`, escucha en UDP `51820` y declara a los otros cuatro como peers. Las claves privadas se generaron en cada VPS y nunca salieron de él; solo se intercambiaron las claves públicas. La Figura 2 representa la malla.

![Figura 2. Malla WireGuard de cinco nodos con veinte rutas verificadas.](diagramas/informe/fig02-malla-wireguard.png)

**Figura 2. Malla WireGuard.** Diez enlaces físicos y veinte rutas dirigidas; cada nodo declara cuatro peers. Los trabajadores incluyen su subred de pods en `AllowedIPs`.

Parámetros usados en todos los nodos:

```ini
[Interface]
Address = 10.203.77.NN/24
ListenPort = 51820
PrivateKey = <clave-privada-local>
MTU = 1420
SaveConfig = false
Table = off
```

```ini
[Peer]
PublicKey = <clave-publica-del-peer>
AllowedIPs = 10.203.77.XX/32
Endpoint = IP_PUBLICA_DEL_PEER:51820
PersistentKeepalive = 25
```

En los peers que corresponden a trabajadores, `AllowedIPs` añade la subred de pods:

- cortez2: `10.203.77.21/32, 10.244.0.0/24`
- vm-debian: `10.203.77.22/32, 10.244.1.0/24`

### 5.3 Cryptokey routing y `Table = off`

WireGuard no es un túnel genérico: aplica **cryptokey routing**. Un paquete solo se acepta si la dirección de origen coincide con el `AllowedIPs` del peer que lo envía, y solo se envía a un peer si el destino está dentro de su `AllowedIPs`. Por eso no basta con que exista una ruta `10.244.1.0/24 via 10.203.77.22 dev wg0`; además, el peer de vm-debian debe permitir esa subred. Si `AllowedIPs` solo contiene la IP del nodo, los paquetes hacia los pods se descartan aunque la ruta exista.

`Table = off` evita que `wg-quick` cree rutas para los `AllowedIPs` y compita con kube-router. Las rutas de pods las instala kube-router, que conoce la topología del clúster. En cortez2 y vm-debian se observaron rutas como:

```text
10.244.0.0/24 dev kube-bridge proto kernel scope link src 10.244.0.1
10.244.1.0/24 via 10.203.77.22 dev wg0 proto 17
```

```text
10.244.0.0/24 via 10.203.77.21 dev wg0 proto 17
10.244.1.0/24 dev kube-bridge proto kernel scope link src 10.244.1.1
```

El `proto 17` identifica las rutas instaladas por kube-router. La combinación de rutas y `AllowedIPs` es lo que permite la comunicación pod a pod entre trabajadores.

### 5.4 Latencias medidas

La Tabla 4 registra las latencias de ida y vuelta dentro de la malla. Los valores son orientativos y dependen del enlace del proveedor y de la ubicación de los VPS.

**Tabla 4. Latencia entre nodos de la malla (ms).**

| Origen | vilca | bedoya | cortez2 | vm-debian |
| --- | --- | --- | --- | --- |
| huallpa | 33 | 34 | 33 | 128 |
| vilca | — | 2.8 | 0.7 | 119 |
| bedoya | 34 | — | 1.2 | 88 |
| cortez2 | 33 | 0.6 | — | 120 |
| vm-debian | 128 | 119 | 88 | — |

La latencia de vm-debian es la más alta, coherente con su ubicación y su NAT. Para la aplicación de demostración no representa un problema; para cargas sensibles a latencia habría que elegir nodos en la misma región.

### 5.5 Matriz de puertos

**Tabla 5. Puertos del clúster y exposición.**

| Puerto | Protocolo | Nodo | Origen permitido | Función |
| --- | --- | --- | --- | --- |
| 51820 | UDP | Todos | Peers de la malla | WireGuard |
| 22 | TCP | Todos | Administración | SSH |
| 6443 | TCP | Controladores | `10.203.77.0/24` | API de Kubernetes |
| 6443 | TCP | cortez2 | Internet y malla | HAProxy hacia el API |
| 9443 | TCP | Controladores | `10.203.77.0/24` | API de unión de k0s |
| 2379 | TCP | Controladores | `10.203.77.0/24` | Cliente de etcd |
| 2380 | TCP | Controladores | `10.203.77.0/24` | Réplica de etcd (Raft) |
| 8132 | TCP | Controladores | `10.203.77.0/24` | Konnectivity |
| 10250 | TCP | Trabajadores | `10.203.77.0/24` | Kubelet |
| 30080 | TCP | Trabajadores | Internet y malla | NodePort de la aplicación |
| 8099 | TCP | Trabajadores | Malla / local | Métricas de kube-router |
| 8404 | TCP | cortez2 | `127.0.0.1` | Estadísticas de HAProxy |

> **Alcance del firewall.** En huallpa y bedoya se configuró `ufw` para permitir los puertos del clúster solo desde `10.203.77.0/24`. En vilca, cortez2 y vm-debian la política de entrada ya era permisiva y se evitó añadir reglas que pudieran afectar los servicios existentes. La tabla expresa la exposición **necesaria** del clúster, no una auditoría de todas las reglas del host. Antes de productionizar se recomienda homogeneizar el firewall y auditar los servicios previos.

### 5.6 DNS y balanceo local

CoreDNS se ejecuta con dos réplicas, una por trabajador, y responde en `10.96.0.10`. La política `allow-dns-egress` permite a los pods de `prod` consultar ese servicio en UDP/TCP 53. El resto del egreso queda denegado por `default-deny-all`.

NLLB (Node Local Load Balancing) se habilita con `type: EnvoyProxy`. En los trabajadores, Envoy escucha en `127.0.0.1:7443` para el API y en `127.0.0.1:7132` para konnectivity. Así, kubelet y konnectivity-agent tienen un destino local estable aunque cambie el controlador disponible. En los controladores no hace falta: el API local escucha en `6443` y el servicio de unión de k0s en `9443`.

## 6. Diseño del clúster

### 6.1 Elección de k0s

Se evaluaron tres distribuciones:

**Tabla 6. Comparación de distribuciones evaluadas.**

| Criterio | kubeadm | K3s | k0s (elegida) |
| --- | --- | --- | --- |
| Instalación | Manual, muchos pasos | Muy simple | Simple y declarativa con k0sctl |
| Dependencias del host | containerd, kubelet, CNI | Binario único | Binario único, componentes embebidos |
| Alta disponibilidad | Requiere configuración manual | etcd embebido o externo | etcd embebido, 3 controladores |
| Balanceo local | No incluido | No incluido por defecto | NLLB con Envoy |
| Actualizaciones | Manuales | Scripts | `k0sctl apply` |
| Ajuste fino | Alto | Medio | Alto, con `ClusterConfig` |
| Adecuación al laboratorio | Alta, pero más operación | Alta | Alta, con menos piezas propias |

k0s ofreció el mejor equilibrio: un solo binario, etcd embebido, NLLB listo para usar y una definición declarativa que se puede versionar. k0sctl permitió aplicar la misma configuración a los cinco nodos y repetir el despliegue.

### 6.2 Plano de control y quórum

El plano de control tiene tres controladores con etcd. etcd usa el algoritmo Raft y requiere mayoría absoluta: con tres miembros, el quórum es **2 de 3**. Esto significa:

- Tolera la caída de **un** controlador.
- No tolera la caída de **dos** controladores.
- Durante la caída de uno, las escrituras siguen funcionando si los dos restantes se comunican.

La Figura 3 muestra la relación entre HAProxy, el API, etcd y NLLB.

![Figura 3. Plano de control: HAProxy, tres API, etcd con quórum y NLLB en trabajadores.](diagramas/informe/fig03-plano-control.png)

**Figura 3. Plano de control.** HAProxy balancea el acceso administrativo; cada controlador ejecuta API, scheduler, controller-manager y etcd; los trabajadores usan Envoy local para llegar al API.

Los miembros de etcd observados fueron:

```json
{"members":{
  "bedoya.sytes.net":"https://10.203.77.13:2380",
  "huallpa.sytes.net":"https://10.203.77.11:2380",
  "vilca.sytes.net":"https://10.203.77.12:2380"
}}
```

### 6.3 HAProxy

HAProxy se instaló en cortez2 y escucha en dos direcciones:

- `10.203.77.21:6443`, para el acceso por la malla.
- La IP pública de cortez2 en `6443`, para el acceso administrativo desde fuera.

El backend tiene los tres controladores en modo TCP, con `option tcp-check` y comprobaciones cada 3 segundos (`rise 2`, `fall 2`). Las estadísticas se publican solo en `127.0.0.1:8404`. La configuración completa está en `infra/haproxy/haproxy.cfg` y en el host de cortez2.

```text
frontend k8s-api
    bind 10.203.77.21:6443
    bind <IP_PUBLICA_CORTEZ2>:6443
    default_backend k8s-controllers

backend k8s-controllers
    mode tcp
    balance roundrobin
    option tcp-check
    tcp-check connect
    server c1-huallpa 10.203.77.11:6443 check inter 3s rise 2 fall 2
    server c2-vilca   10.203.77.12:6443 check inter 3s rise 2 fall 2
    server c3-bedoya  10.203.77.13:6443 check inter 3s rise 2 fall 2
```

HAProxy mejora la experiencia administrativa, pero es un **punto único** para ese camino. El plano de control sigue siendo accesible directamente por las IP WireGuard de los controladores y por NLLB desde los trabajadores. Para eliminarlo haría falta un segundo HAProxy con una IP virtual o un balanceador externo.

### 6.4 Componentes del clúster

La Tabla 7 resume los componentes observados en `kube-system` y su función.

**Tabla 7. Componentes del clúster y estado.**

| Componente | Réplicas | Imagen / versión | Función |
| --- | --- | --- | --- |
| CoreDNS | 2/2 | `coredns:1.14.7-k0s.2` | Resolución DNS de Services |
| kube-router | 2/2 (DaemonSet) | `kube-router:v2.11.2-iptables1.8.13-k0s.0` | CNI, rutas de pods y políticas de red |
| kube-proxy | 2/2 (DaemonSet) | `kube-proxy:v1.37.3` | Reglas de Service y NodePort |
| konnectivity-agent | 2/2 (DaemonSet) | `apiserver-network-proxy-agent:v0.37.2-k0s.0` | Túnel del API hacia kubelet |
| metrics-server | 1/1 | `metrics-server:v0.9.1-k0s.0` | Métricas de recursos |
| NLLB (Envoy) | Proceso local | Envoy en `127.0.0.1:7443` y `:7132` | Balanceo local del API |
| etcd | 3 miembros | etcd embebido en k0s | Estado del clúster |
| kube-apiserver | 3 | Kubernetes `v1.37.3` | API REST |
| scheduler / controller-manager | 3 | Kubernetes `v1.37.3` | Programación y reconciliación |

No se encontró una StorageClass: el laboratorio no usa volúmenes persistentes. La aplicación es sin estado y escribe solo en un `emptyDir` montado en `/tmp`.

### 6.5 kube-router y kube-proxy

kube-router cumple dos funciones: CNI y enrutamiento entre nodos. Asigna direcciones de la subred local, crea `kube-bridge` y publica las rutas de las subredes remotas. En vm-debian se cambió el puerto de métricas a `8099` porque poste.io ya ocupaba `:8080`; ese detalle fue uno de los problemas reales del despliegue y se documenta en la Tabla 10.

kube-proxy implementa los Services con iptables y conntrack, incluido el NodePort. Ambos DaemonSets se ejecutan solo en los trabajadores, porque los controladores no tienen kubelet.

### 6.6 Perfil de los trabajadores

Los trabajadores se unieron con:

- Etiqueta `rol=aplicacion`, usada por el `nodeSelector` de la aplicación.
- `--node-ip=10.203.77.21` y `--node-ip=10.203.77.22`, para que kubelet registre la IP de la malla y kube-router construya las rutas sobre `wg0`.
- Perfil `lab-swap` con `failSwapOn: false` y `LimitedSwap`.

Los controladores tienen `Workloads: false`: no ejecutan kubelet ni pods de usuario. Esto es intencional y se verificó con `k0s status`.

### 6.7 Flujo de tráfico de la aplicación

![Figura 4. Flujo de una petición HTTP: NodePort, Service, kube-proxy, kube-router y WireGuard.](diagramas/informe/fig04-red-pods.png)

**Figura 4. Flujo de una petición HTTP.** El NodePort entra por cortez2; kube-proxy elige un pod; si está en vm-debian, kube-router envía el paquete por `wg0` y WireGuard lo entrega al pod remoto.

El flujo es simétrico para la respuesta y depende de conntrack para conservar el estado. Si el pod local no está disponible, kube-proxy puede elegir el pod remoto sin intervención del cliente, siempre que el Service tenga endpoints sanos en ambos nodos.

## 7. Diseño de la aplicación

### 7.1 Especificación

La aplicación de demostración es nginx sin privilegios, con dos réplicas. La Tabla 8 resume su configuración.

**Tabla 8. Especificación de `prod/web`.**

| Elemento | Valor |
| --- | --- |
| Imagen | `nginxinc/nginx-unprivileged:1.27-alpine` |
| Réplicas | 2 |
| Puerto del contenedor | 8080 |
| Service | NodePort `30080` → `80` → `8080` |
| Estrategia | RollingUpdate, `maxUnavailable: 0`, `maxSurge: 1` |
| PDB | `minAvailable: 1` |
| Dispersión | `topologySpreadConstraints` con `ScheduleAnyway` |
| Solicitudes | CPU 25m, memoria 32Mi |
| Límites | CPU 200m, memoria 96Mi |
| Sondas | readiness HTTP `/` cada 5 s; liveness cada 15 s |
| Seguridad | non-root UID 101, seccomp `RuntimeDefault`, sin capacidades, FS de solo lectura |
| Token de ServiceAccount | No montado (`automountServiceAccountToken: false`) |

### 7.2 Sondas y ciclo de vida

La sonda de readiness comprueba `/` en el puerto `http` cada 5 segundos, con 2 segundos de retraso inicial y 3 fallos de tolerancia. La sonda de liveness hace lo mismo cada 15 segundos, con 10 segundos de retraso inicial. Si una réplica no responde, deja de recibir tráfico; si falla repetidamente la sonda de vida, el kubelet la reinicia.

La imagen `nginx-unprivileged` escucha en `8080` y escribe archivos temporales en `/tmp`. Por eso se monta un `emptyDir` en `/tmp` y el resto del sistema de archivos queda como solo lectura. Sin ese volumen, nginx fallaría al escribir el PID.

### 7.3 PDB y dispersión

El PDB `minAvailable: 1` garantiza que una operación voluntaria (drenaje o actualización) no deje la aplicación sin réplicas. La dispersión entre nodos usa `whenUnsatisfiable: ScheduleAnyway` en lugar de `DoNotSchedule`: con solo dos trabajadores, una dispersión estricta impediría reprogramar ambas réplicas en el nodo superviviente si el otro cae. Se prioriza la disponibilidad sobre la separación perfecta.

### 7.4 Estrategia de actualización

`maxUnavailable: 0` y `maxSurge: 1` hacen que el Deployment cree una réplica nueva antes de eliminar una antigua. Durante una actualización, el PDB y las sondas protegen la disponibilidad. En la prueba de rolling update, el NodePort respondió 200 durante todo el proceso y las réplicas terminaron repartidas entre los dos trabajadores.

### 7.5 Publicación

El Service es de tipo NodePort y expone `30080` en ambos trabajadores. El tráfico externo se publica por la IP pública de cortez2; la IP pública de vm-debian no reenvía el puerto por estar detrás de NAT. La comprobación interna devolvió 200 en ambos nodos y la comprobación externa devolvió 200 por cortez2.

## 8. Seguridad

### 8.1 Modelo de amenazas

Los activos a proteger son:

- El estado del clúster en etcd (incluido el registro de objetos y secretos).
- El material PKI (CA, certificados y claves).
- El API de Kubernetes.
- La aplicación y su tráfico.
- Los servicios previos de los VPS (correo, bases de datos, web).

Las amenazas consideradas fueron: pods mal configurados o comprometidos, acceso no autenticado al API, movimiento lateral entre namespaces, exfiltración por egreso, robo de credenciales, denegación de servicio por agotamiento de recursos y pérdida del nodo o del estado.

### 8.2 Defensa en profundidad

La Figura 5 resume siete capas de control y el resultado de las pruebas negativas.

![Figura 5. Siete capas de seguridad y resultados de las pruebas negativas.](diagramas/informe/fig05-seguridad.png)

**Figura 5. Defensa en profundidad.** Perímetro, transporte, identidad, admisión, red interna, carga y continuidad. Las pruebas confirman que las capas de admisión y red rechazan lo que deben rechazar.

**Tabla 9. Capas de seguridad implementadas.**

| Capa | Control | Implementación | Verificación |
| --- | --- | --- | --- |
| Perímetro | Firewall del host | Puertos del clúster solo desde la malla; API administrativo solo por cortez2 | Servicios previos intactos |
| Transporte | Cifrado | WireGuard nodo a nodo; TLS en el API y en HAProxy | API responde 401 sin credenciales |
| Identidad | Autenticación y RBAC | Kubeconfig administrativo; RBAC por defecto de Kubernetes | Consultas autorizadas funcionan |
| Identidad | Token de pod | `automountServiceAccountToken: false` | Sin token montado |
| Admisión | PSA `restricted` | Etiqueta en el namespace `prod` | Pod privilegiado rechazado |
| Red interna | NetworkPolicy | `default-deny-all`, DNS e ingreso web permitidos | Egreso HTTP y API denegados |
| Carga | Contexto del contenedor | Non-root, seccomp, sin capacidades, FS de solo lectura, límites | UID 101, `drop: ALL` |
| Continuidad | Sondas y PDB | readiness, liveness, `minAvailable: 1` | Drenaje sin corte |

### 8.3 Pod Security Admission

El namespace `prod` tiene la etiqueta:

```yaml
metadata:
  labels:
    pod-security.kubernetes.io/enforce: restricted
```

PSA evalúa los pods en el momento de la admisión. La prueba creó un pod con `privileged: true` y el API lo rechazó con un mensaje que enumeraba las violaciones: privilegios, escalada, capacidades, usuario root y seccomp. El pod nunca llegó a ejecutarse.

### 8.4 NetworkPolicy

El manifiesto `kubernetes/seguridad/networkpolicy-default-deny.yaml` crea el namespace y tres políticas:

- `default-deny-all`: deniega todo el ingreso y egreso en `prod`.
- `allow-dns-egress`: permite UDP/TCP 53 hacia CoreDNS.
- `allow-web-ingress`: permite TCP 8080 hacia los pods `app=web`.

La prueba con una sonda compatible con `restricted` confirmó que:

- `nslookup web.prod.svc.cluster.local` funciona (DNS permitido).
- `wget http://web.prod.svc.cluster.local/` falla por denegación (egreso HTTP bloqueado).
- `wget http://10.96.0.1:443/` falla por denegación (acceso al API bloqueado).

La sonda se eliminó al terminar. El resultado demuestra que la política no es solo declarativa: kube-router la aplica.

### 8.5 Identidad y secretos

La aplicación no monta el token de ServiceAccount, por lo que un compromiso del contenedor no entrega credenciales del API. El acceso administrativo usa un kubeconfig con privilegios, almacenado fuera del repositorio. Las claves de WireGuard se generaron en cada nodo y las privadas nunca se copiaron a otro host.

Las direcciones públicas y las contraseñas no se versionan. El repositorio incluye un archivo de exclusión local para los datos del proveedor y la documentación usa solo direcciones privadas. Esta decisión es parte del diseño de seguridad, no una omisión.

### 8.6 Riesgos residuales

- **HAProxy administrativo:** si cortez2 falla, el acceso por ese punto se pierde; el API sigue accesible por la malla.
- **Kubeconfig administrativo:** un kubeconfig con privilegios es un activo crítico; debe protegerse con permisos `600` y rotarse si se compromete.
- **Respaldo con claves:** el archivo de `k0s backup` contiene la CA y claves privadas; debe cifrarse antes de salir del VPS.
- **Firewall heterogéneo:** no todos los hosts tienen la misma política; una auditoría de puertos es trabajo futuro.
- **Imágenes:** no se implementó verificación de firmas ni escaneo de vulnerabilidades; se usó una imagen oficial y se fijó la etiqueta.

## 9. Implementación

### 9.1 Secuencia ejecutada

La implementación siguió ocho etapas, cada una con un criterio de salida. La Figura 6 las resume.

![Figura 6. Secuencia de implementación y puntos de control.](diagramas/informe/fig06-secuencia-implementacion.png)

**Figura 6. Secuencia de implementación.** Preparación, WireGuard, k0sctl, verificación, seguridad, aplicación, acceso y aceptación.

### 9.2 Preparación de los hosts

Se actualizaron los paquetes, se instalaron `wireguard-tools`, `k0s` y `k0sctl`, y se configuró el acceso SSH entre nodos. En huallpa se generó una clave Ed25519 para k0sctl y se distribuyó la parte pública a los otros cuatro nodos. En vm-debian se habilitó `sudo` sin contraseña para el usuario de despliegue.

Se creó swap en los cinco nodos, se ajustó `vm.swappiness=10` y se añadieron reglas de firewall para los puertos del clúster. Los servicios previos se dejaron intactos.

### 9.3 WireGuard

Se generaron las claves en cada nodo, se escribió `/etc/wireguard/wg0.conf` con modo `600` y se activó `wg-quick@wg0`. La verificación comprobó cuatro peers y cuatro handshakes por nodo, y conectividad con `ping` a las otras cuatro direcciones. El resultado fue 20/20 enlaces.

### 9.4 Construcción con k0sctl

El archivo `kubernetes/k0sctl.yaml` declara:

- Versión `v1.37.3+k0s.0`.
- Tres hosts con rol `controller` y sus direcciones WireGuard.
- Dos hosts con rol `worker`, etiqueta `rol=aplicacion` y `--node-ip`.
- etcd como almacenamiento.
- NLLB con Envoy.
- kube-router en el puerto de métricas `8099`.
- Perfil `lab-swap`.
- `sans` con las direcciones de la malla y `127.0.0.1`. Las IP públicas se omiten en el archivo versionado; cada instalación debe añadir las suyas antes de aplicar.

El despliegue se ejecutó con `k0sctl apply --config k0sctl.yaml`, seguido de `k0sctl kubeconfig` para generar el kubeconfig administrativo. La salida esperada se verificó con `k0s status`, `k0s etcd member-list` y `kubectl get nodes`.

### 9.5 Verificación del clúster

Los criterios de salida fueron:

- `k0s status` con `Role: controller` en huallpa, vilca y bedoya.
- `k0s status` con `Workloads: false` en los controladores.
- `k0s etcd member-list` con tres miembros.
- `kubectl get nodes` con dos trabajadores `Ready`.
- `/readyz` con `ok`.
- CoreDNS 2/2, kube-router 2/2, kube-proxy 2/2, konnectivity 2/2 y metrics-server 1/1.

### 9.6 Seguridad y aplicación

Se aplicó primero el manifiesto de seguridad para crear el namespace y las políticas, y después el manifiesto de la aplicación. El orden importa: la NetworkPolicy necesita el namespace y el Deployment necesita que el namespace exista. La aplicación se desplegó con `kubectl apply -f kubernetes/demo.yaml` y se esperó el rollout con `kubectl rollout status`.

### 9.7 Acceso administrativo

Se generaron dos kubeconfigs:

- `/root/kubeconfig-so2.yaml`, con el servidor en `https://10.203.77.11:6443`, para el acceso directo por la malla.
- `/root/kubeconfig-ha.yaml`, con el servidor en la IP pública de cortez2 en `6443`, para el acceso por HAProxy.

El segundo se usó para las pruebas de caída de controladores, porque obliga a pasar por el balanceador. El primero sirve como camino alternativo si HAProxy no está disponible.

### 9.8 Problemas reales y soluciones

**Tabla 10. Problemas encontrados durante la implementación.**

| Síntoma | Causa | Solución aplicada |
| --- | --- | --- |
| `k0sctl apply` fallaba al unir controladores con `connection refused` a `:9443` | `ufw` de huallpa bloqueaba el API de unión de k0s | Reglas `ufw` solo desde `10.203.77.0/24` |
| kube-router en vm-debian en `CrashLoopBackOff` y pods sin IP | poste.io ya escuchaba en `0.0.0.0:8080`, puerto de métricas de kube-router | `metricsPort: 8099` y reaplicación |
| Ping entre pods de nodos distintos fallaba | `AllowedIPs` de WireGuard solo contenía las IP de nodo | Añadir las subredes de pods y `Table = off` |
| CoreDNS con una réplica `Pending` | La réplica antigua ocupaba el otro nodo durante el rolling update | Se completó el rollout al quedar sano kube-router |
| NodePort no responde por la IP pública de vm-debian | NAT del proveedor sin reenvío de puertos | Publicación externa por cortez2 |
| La memoria de los trabajadores era insuficiente | 1 vCPU y ~900 MB, con varios DaemonSets | Swap, `swappiness=10`, límites y no programar más cargas |

Cada problema dejó una lección de diseño: el firewall debe abrir el API de unión, los puertos de métricas pueden colisionar con servicios previos, WireGuard necesita las subredes de pods en `AllowedIPs`, y la capacidad debe presupuestarse antes de desplegar.

## 10. Estructura del repositorio

El repositorio separa la definición del clúster, las políticas, la infraestructura de referencia, la simulación y la documentación. La Tabla 11 describe los directorios principales.

**Tabla 11. Estructura del repositorio y propósito.**

| Ruta | Contenido | Propósito |
| --- | --- | --- |
| `README.md` | Resumen, estado, entregables y reproducción rápida | Puerta de entrada al proyecto |
| `kubernetes/k0sctl.yaml` | Definición de los cinco hosts, etcd, NLLB, kube-router y swap | Reproducir el clúster |
| `kubernetes/demo.yaml` | Deployment, Service NodePort y PDB | Desplegar la aplicación |
| `kubernetes/seguridad/networkpolicy-default-deny.yaml` | Namespace `prod`, PSA y NetworkPolicies | Aplicar seguridad de red y admisión |
| `kubernetes/kubeadm/cluster-config.yaml` | Configuración del diseño previo con kubeadm | Referencia histórica |
| `infra/haproxy/haproxy.cfg` | Frontend y backend del API | Balanceo administrativo |
| `infra/keepalived/keepalived.conf` | VIP del diseño previo | Referencia de la Unidad II |
| `simulacion/` | Kind, script de Debian y README | Laboratorio local sin VPS |
| `docs/` | Informe, guía, evidencias, manuales, presentación y sitio | Documentación y publicación |
| `docs/diagramas/` | Diagramas del diseño y del informe | Material visual |
| `docs/referencias/` | Biblioteca de PDF de referencia | Sustento bibliográfico |

```text
so2-proyecto-kubernetes/
├── README.md
├── kubernetes/
│   ├── k0sctl.yaml
│   ├── demo.yaml
│   ├── seguridad/
│   │   └── networkpolicy-default-deny.yaml
│   └── kubeadm/
│       └── cluster-config.yaml
├── infra/
│   ├── haproxy/haproxy.cfg
│   └── keepalived/keepalived.conf
├── simulacion/
│   ├── README.md
│   ├── kind-cluster.yaml
│   ├── kind-minimo.yaml
│   └── instalar-debian.sh
└── docs/
    ├── index.html
    ├── informe-tecnico.md / .docx / .pdf
    ├── guia-implementacion.md
    ├── evidencias.md
    ├── diagramas/informe/*.png
    ├── Manual de despliegue.docx / .pdf
    ├── Manual de usuario.docx / .pdf
    ├── Presentacion.pptx
    └── referencias/
```

La documentación se publica como sitio estático en GitHub Pages. El sitio incluye el informe, la guía, las evidencias, los manuales y la presentación. La rama `gh-pages` contiene la versión publicada; la rama `main` conserva las fuentes.

## 11. Operación y mantenimiento

### 11.1 Comprobaciones diarias

Un operador debe revisar, como mínimo:

```bash
export KUBECONFIG=/root/kubeconfig-ha.yaml
k0s kubectl get --raw /readyz
k0s kubectl get nodes -o wide
k0s etcd member-list
k0s kubectl get pods -A -o wide
k0s kubectl -n prod get deploy,svc,pdb,pods -o wide
k0s kubectl -n prod get events --sort-by=.lastTimestamp | tail -20
```

Criterios de salud: `/readyz` en `ok`, dos trabajadores `Ready`, tres miembros etcd, app 2/2, PDB con al menos una disrupción permitida y ausencia de eventos repetitivos de `FailedScheduling`, `CrashLoopBackOff` o `Evicted`.

### 11.2 Drenaje de un trabajador

El procedimiento probado fue:

```bash
k0s kubectl drain cortez2.sytes.net \
  --ignore-daemonsets --delete-emptydir-data --timeout=150s
k0s kubectl -n prod get pods -o wide
k0s kubectl -n prod get pdb web
```

El PDB impide que el drain elimine la última réplica. La réplica evacuada se reprograma en el otro trabajador y el Deployment vuelve a 2/2. Al terminar el mantenimiento:

```bash
k0s kubectl uncordon cortez2.sytes.net
k0s kubectl -n prod rollout status deploy/web --timeout=180s
```

Si el drain se bloquea, hay que revisar el PDB, los pods sin controlador y los volúmenes `emptyDir`. No se debe usar `--force` sin entender por qué falla la evacuación.

### 11.3 Actualización de la aplicación

Para cambiar la imagen:

```bash
k0s kubectl -n prod set image deploy/web \
  nginx=nginxinc/nginx-unprivileged:1.27-alpine
k0s kubectl -n prod rollout status deploy/web --timeout=180s
k0s kubectl -n prod rollout history deploy/web
```

Para volver a la versión anterior:

```bash
k0s kubectl -n prod rollout undo deploy/web
```

La estrategia `maxUnavailable: 0` crea la réplica nueva antes de retirar la antigua. Si la nueva no supera la sonda de readiness, el rollout se detiene y la versión anterior sigue atendiendo.

### 11.4 Alta de un trabajador

El procedimiento conceptual es:

1. Preparar el host (Debian, WireGuard, k0s, swap, SSH).
2. Generar su clave WireGuard y añadir su peer a los otros cuatro nodos, incluyendo su futura subred de pods en `AllowedIPs`.
3. Añadir el host a `k0sctl.yaml` con rol `worker`, etiqueta `rol=aplicacion` y `--node-ip`.
4. Ejecutar `k0sctl apply`.
5. Verificar `Ready`, las rutas de kube-router y la programación de pods.

La subred de pods se asigna por nodo; si cambia, hay que actualizar `AllowedIPs` en los demás peers. En producción esto se automatizaría con un agente de configuración.

### 11.5 Mantenimiento de controladores

Los controladores se mantienen **de uno en uno**. Antes de detener uno, se verifica que los otros dos estén sanos y que etcd tenga quórum. Durante el mantenimiento, HAProxy sigue enviando tráfico a los dos restantes. Al terminar, se comprueba `/readyz`, `etcd member-list` y el estado de los tres servicios.

No se debe detener un segundo controlador hasta que el primero haya vuelto y etcd haya recuperado el quórum. Con tres miembros, dos caídas simultáneas bloquean las escrituras.

### 11.6 Actualización de la plataforma

Una actualización de k0s debe planificarse con respaldo previo, ventana de mantenimiento y pruebas en un laboratorio. El orden recomendado es: respaldo, actualización de un controlador, verificación de quórum, repetición con los otros dos, y finalmente actualización de los trabajadores uno por uno. `k0sctl apply` con una versión nueva es el mecanismo previsto, pero no se ejecutó en este proyecto; se documenta como trabajo futuro.

### 11.7 Diagnóstico rápido

**Tabla 12. Guía de diagnóstico.**

| Síntoma | Comprobación | Acción probable |
| --- | --- | --- |
| Nodo `NotReady` | `k0s status`, `systemctl status k0sworker`, `journalctl -u k0sworker` | Revisar kubelet, containerd, disco y memoria |
| Pod `Pending` | `kubectl describe pod`, eventos | Revisar recursos, `nodeSelector`, taints y PDB |
| Pod `CrashLoopBackOff` | `kubectl logs`, `describe` | Revisar imagen, variables, probes y permisos |
| API no responde por HAProxy | `curl -k https://IP:6443/version`, `systemctl status haproxy` | Revisar backend, firewall y salud de controladores |
| etcd sin quórum | `k0s etcd member-list`, logs de etcd | Restaurar conectividad; no reiniciar a ciegas |
| Pods sin conectividad entre nodos | `ip route` (rutas 10.244) y `wg show` | Revisar rutas de kube-router y `AllowedIPs` |
| DNS falla | `kubectl -n kube-system get pods -l k8s-app=kube-dns` | Revisar CoreDNS y NetworkPolicy de DNS |
| NodePort no responde | `curl` a la IP del nodo, `kubectl get endpoints` | Revisar kube-proxy, Service y firewall |

## 12. Pruebas y evidencias

### 12.1 Método

Las pruebas se ejecutaron sobre el clúster real el 11 de diciembre de 2026. Cada prueba tuvo un comando, un resultado esperado y un resultado observado. Las salidas completas están en `docs/evidencias.md`; aquí se resume la matriz y se analizan los hallazgos.

### 12.2 Matriz de pruebas

**Tabla 13. Matriz de pruebas de aceptación.**

| # | Prueba | Comando o acción | Resultado esperado | Resultado observado |
| --- | --- | --- | --- | --- |
| 1 | Malla WireGuard | `wg show`, `ping` a los cuatro peers | 20/20 enlaces | 20/20, 4 peers por nodo |
| 2 | Quórum etcd | `k0s etcd member-list` | 3 miembros | 3 miembros |
| 3 | Salud del API | `kubectl get --raw /readyz` | `ok` | `ok` |
| 4 | Caída de vilca | `systemctl stop k0scontroller` en vilca | API y app disponibles | API por HAProxy, app 2/2, HTTP 200 |
| 5 | Caída de huallpa | Detener huallpa de forma secuencial | API disponible con 2 controladores | Consultas y pods visibles |
| 6 | Recuperación | `systemctl start k0scontroller` | 3/3 activos | 3/3, `/readyz` ok |
| 7 | Drenaje de cortez2 | `kubectl drain` con PDB | App 2/2, sin corte | 2/2 en vm-debian, HTTP 200 |
| 8 | Rolling update | `rollout restart` | Sin caída | HTTP 200 durante el proceso |
| 9 | PSA restricted | Pod privilegiado | Rechazo | `Forbidden` por PSA |
| 10 | NetworkPolicy DNS | `nslookup` desde sonda | Resolución correcta | `10.104.150.3` |
| 11 | NetworkPolicy egreso | `wget` al Service y al API | Denegado | Connection refused |
| 12 | NodePort interno | `curl` a `.21:30080` y `.22:30080` | 200 y 200 | 200 y 200 |
| 13 | NodePort externo | `curl` a la IP pública de cortez2 | 200 | 200 |
| 14 | API sin credenciales | `curl` a HAProxy `/version` | 401 | 401 |
| 15 | Respaldo | `k0s backup` | Archivo con etcd y PKI | 769 KB, SHA-256 registrado |
| 16 | Restauración | `k0s restore --data-dir /tmp` | etcd, PKI y manifiestos | 69 MB, 3 miembros, 2 Ready |

### 12.3 Caída de controladores

La prueba se hizo **de forma secuencial**: primero se detuvo vilca, se verificó el API y la aplicación, y después se detuvo huallpa. No se detuvieron dos controladores a la vez, porque eso habría eliminado el quórum y la prueba habría medido otra cosa.

Con vilca detenido, el API siguió respondiendo por HAProxy y el clúster conservó dos miembros etcd. La aplicación mantuvo 2/2 réplicas y el NodePort devolvió 200 en ambos trabajadores. Con huallpa detenido, las consultas desde vilca y bedoya siguieron funcionando y los pods de la aplicación eran visibles. Tras reiniciar, los tres controladores volvieron a `active` y etcd recuperó sus tres miembros.

**Lectura correcta.** Esta prueba demuestra tolerancia a la caída de **un** controlador, no de dos. Tampoco simula la pérdida del disco de etcd ni una partición de red; para eso haría falta un ensayo adicional con recuperación desde respaldo.

### 12.4 Drenaje, PDB y actualización

Antes del drenaje, el PDB mostraba `ALLOWED DISRUPTIONS: 1`. El drain puso el nodo en `cordon`, evacuó la réplica y la reprogramó en vm-debian. El Deployment volvió a 2/2 y el NodePort respondió 200 durante el proceso. Después del `uncordon` y el `rollout restart`, las réplicas se repartieron otra vez entre cortez2 y vm-debian.

La prueba confirma que el PDB no es un adorno: sin él, el drain podría haber evacuado ambas réplicas y dejar la aplicación sin servicio. También confirma que `ScheduleAnyway` permite convivir ambas réplicas en un solo trabajador cuando el otro está drenado.

### 12.5 Seguridad

La prueba de PSA creó un pod privilegiado y el API lo rechazó antes de ejecutarlo. La prueba de NetworkPolicy usó una sonda compatible con `restricted` y confirmó tres cosas: el DNS funciona, el egreso HTTP al Service está bloqueado y el acceso al API está bloqueado. La sonda se eliminó al terminar.

Estas pruebas son **negativas**: no buscan que algo funcione, sino que algo inseguro falle. Son más valiosas que una captura de pantalla de una política aplicada, porque demuestran que el control actúa en tiempo de ejecución.

### 12.6 Publicación

El NodePort respondió 200 en `10.203.77.21:30080` y `10.203.77.22:30080`. La prueba externa por la IP pública de cortez2 también devolvió 200. La IP pública de vm-debian no acepta el NodePort por el NAT del proveedor; esa es una limitación de infraestructura, no del Service.

El API a través de HAProxy devolvió 401 en `/version` sin credenciales, lo que confirma que TLS y autenticación están activos. Con el kubeconfig administrativo, las consultas devolvieron nodos y pods.

### 12.7 Respaldo y restauración

El respaldo se generó con `k0s backup --save-path /root/backups`. Antes se creó un ConfigMap testigo con la marca `20261211T182750Z` para comprobar que el estado restaurado incluía objetos del clúster. El archivo resultante fue de 769 KB y su SHA-256 quedó registrado.

La restauración se validó en vilca con el servicio detenido y un `--data-dir /tmp/k0s-restore-test`, para no sobrescribir `/var/lib/k0s`. El directorio restaurado ocupó 69 MB y contuvo `etcd/member`, `pki`, `manifests` y `k0s.yaml` con `metricsPort: 8099` y NLLB. Después se reinició vilca y el clúster volvió a mostrar tres miembros etcd y dos trabajadores `Ready`.

> **No se hizo una restauración in-place.** El procedimiento completo de recuperación está documentado, pero una restauración sobre `/var/lib/k0s` de producción debe ensayarse en un laboratorio aislado antes de aplicarla. Este informe no afirma que se haya ejecutado.

### 12.8 Panel de resultados

![Figura 7. Panel de resultados de aceptación sobre el clúster real.](diagramas/informe/fig07-resultados-pruebas.png)

**Figura 7. Resultados de aceptación.** Doce indicadores principales; la única limitación abierta es la publicación externa por la IP de vm-debian.

### 12.9 Validez de las pruebas

Las pruebas se hicieron sobre un clúster real, pero con las siguientes limitaciones de validez:

- **Una sola ejecución.** No se repitieron las pruebas de fallo varias veces para medir variabilidad.
- **Cargas sintéticas.** La aplicación es nginx estático; no representa una carga con base de datos o sesiones.
- **Sin caos de red.** No se simuló partición de red, pérdida de paquetes ni latencia variable.
- **Sin fallo de disco.** No se probó la corrupción o pérdida del volumen de etcd.
- **Reloj y proveedor.** Los resultados dependen del proveedor y de la hora; una repetición puede variar en latencia.

Aun así, las pruebas cubren los riesgos principales del diseño: fallo de controlador, mantenimiento de trabajador, admisión, red, publicación y respaldo.

## 13. Capacidad y rendimiento

### 13.1 Presupuesto de recursos

**Tabla 14. Capacidad y consumo de los trabajadores.**

| Nodo | vCPU | RAM asignable | Solicitudes app | Límites app | Swap | Observación |
| --- | --- | --- | --- | --- | --- | --- |
| cortez2 | 1 | ~861 MiB | 25m / 32Mi por réplica | 200m / 96Mi | ~2.5 GB | HAProxy y DaemonSets comparten el nodo |
| vm-debian | 2 | ~803 MiB | 25m / 32Mi por réplica | 200m / 96Mi | 2 GB | NAT; poste.io comparte el host |

La aplicación, por sí sola, no ejerce presión: dos réplicas solicitan 50m de CPU y 64Mi de memoria. El consumo real incluye CoreDNS, kube-router, kube-proxy, konnectivity, metrics-server, el sistema operativo y los servicios previos. En vm-debian, poste.io es un vecino ruidoso que puede competir por memoria.

### 13.2 Latencia y throughput

No se ejecutó una prueba de carga sostenida. Las latencias de la malla (Tabla 4) van de 0.6 ms entre cortez2 y bedoya a 128 ms entre huallpa y vm-debian. Para una aplicación web estática, el cuello de botella probable es la CPU y la memoria, no la red. Para una carga con muchas conexiones, el NAT de vm-debian y la latencia de 88–128 ms serían relevantes.

### 13.3 Recomendaciones de capacidad

- **Producción mínima:** 3 trabajadores con 2 vCPU y 4 GB de RAM, sin swap, para tolerar el fallo de uno y absorber DaemonSets.
- **Plano de control:** 3 controladores con 2 vCPU y 4 GB, disco SSD y etcd en un volumen dedicado.
- **Aplicación:** mantener `requests` y `limits`; añadir HorizontalPodAutoscaler solo si metrics-server tiene datos estables.
- **Observabilidad:** Prometheus y Grafana con retención, y alertas de quórum, memoria, disco y errores 5xx.
- **Almacenamiento:** si se añaden cargas con estado, definir StorageClass y respaldo de volúmenes; no usar `emptyDir` para datos persistentes.

## 14. Respaldo y recuperación

### 14.1 Qué se protege

`k0s backup` genera un archivo tar.gz con:

- `etcd-snapshot.db`: el estado del clúster.
- `pki/`: CA, certificados y claves privadas.
- `manifests/`: manifiestos de componentes.
- `k0s.yaml`: configuración del clúster.

El respaldo incluye claves privadas. Eso lo hace potente para recuperar el clúster y peligroso si se filtra: debe cifrarse y almacenarse fuera de los VPS, con acceso restringido.

### 14.2 Evidencia del respaldo

**Tabla 15. Evidencia del respaldo.**

| Dato | Valor |
| --- | --- |
| Archivo | `k0s_backup_2026-12-11T13_27_49_000Z.tar.gz` |
| Tamaño | 769 KB |
| SHA-256 | `10e1cdf44a789a426662e30803df4279a5f9a6813fa9f462b7086b214f05bed6` |
| Testigo | ConfigMap `testigo-entrega` con marca `20261211T182750Z` |
| Restauración | 69 MB en `/tmp/k0s-restore-test` |

### 14.3 Procedimiento de restauración validado

```bash
systemctl stop k0scontroller
k0s restore /root/backups/k0s_backup_2026-12-11T13_27_49_000Z.tar.gz \
  --data-dir /tmp/k0s-restore-test \
  --config-out /tmp/k0s-restore-test/k0s.yaml
find /tmp/k0s-restore-test -maxdepth 2 -type d
systemctl start k0scontroller
```

El `--data-dir` aislado permitió inspeccionar el contenido sin tocar el estado real. La restauración reconstruyó etcd, PKI, manifiestos y configuración. Después del reinicio, el clúster conservó sus tres miembros y sus dos trabajadores.

### 14.4 Procedimiento de recuperación in-place (no ejecutado)

En un escenario real de pérdida del plano de control, el procedimiento sería:

1. Aislar el controlador afectado y confirmar que no hay quórum.
2. Detener k0s en el controlador a recuperar.
3. Restaurar el respaldo sobre `/var/lib/k0s` (o el `data-dir` configurado).
4. Iniciar k0s y verificar `etcd member-list` y `/readyz`.
5. Repetir en los demás controladores si el respaldo es completo.
6. Validar la aplicación y los objetos del clúster.

Este procedimiento **no se ejecutó** en producción. Antes de aplicarlo hay que ensayarlo en un laboratorio aislado, porque una restauración incorrecta puede dejar el clúster sin quórum o con certificados inconsistentes.

### 14.5 RPO y RTO

- **RPO (pérdida máxima de datos):** depende de la frecuencia del respaldo. Al ser manual, el RPO es el tiempo transcurrido desde el último `k0s backup`. Para producción se recomienda un respaldo automático cada hora o cada día, según el cambio.
- **RTO (tiempo de recuperación):** la restauración aislada tomó minutos y ocupó 69 MB. El RTO real depende de la descarga, el descifrado, la restauración y la validación; no se midió de extremo a extremo.

### 14.6 Brecha identificada

El respaldo se guarda en `/root/backups` del propio VPS. Si el VPS se pierde, el respaldo se pierde con él. La mejora prioritaria es copiar el archivo cifrado a un almacenamiento externo (otro proveedor, objeto S3 o una estación segura) y probar la restauración desde esa copia.

![Figura 8. Respaldo y restauración: contenido, validación y trabajo futuro.](diagramas/informe/fig08-respaldo-restauracion.png)

**Figura 8. Respaldo y restauración.** El respaldo incluye etcd y PKI; la validación se hizo en un directorio aislado. El almacenamiento externo cifrado queda como trabajo futuro.

## 15. Limitaciones y riesgos

**Tabla 16. Riesgos, impacto y mitigación.**

| Riesgo | Probabilidad | Impacto | Mitigación actual | Trabajo futuro |
| --- | --- | --- | --- | --- |
| Caída de dos controladores | Baja | Alto: sin quórum | Tercer controlador y monitoreo manual | Ensayar recuperación y alertas |
| Caída de un trabajador | Media | Medio: menos capacidad | Dos trabajadores, PDB y reprogramación | Tercer trabajador |
| Memoria insuficiente | Media | Alto: OOM y reinicios | Swap, límites y no programar más cargas | Ampliar RAM |
| vm-debian detrás de NAT | Alta | Medio: sin NodePort externo | Publicación por cortez2 | Balanceador externo o proxy |
| HAProxy como punto único | Media | Medio: sin acceso administrativo | Acceso directo por la malla | Segundo HAProxy con VIP |
| Respaldo solo local | Alta | Alto: pérdida total | Hash y validación | Copia externa cifrada |
| Firewall heterogéneo | Media | Medio: exposición | Reglas en huallpa y bedoya | Auditoría y política homogénea |
| Sin monitorización central | Alta | Medio: detección tardía | Comprobaciones manuales | Prometheus, Grafana y alertas |
| Kubeconfig comprometido | Baja | Alto: control total | Permisos y uso administrativo | Rotación y SSO |
| Imagen vulnerable | Media | Medio: compromiso del pod | Imagen oficial y no-root | Escaneo y firmas |

### 15.1 Limitaciones declaradas

- **Capacidad:** 1 vCPU y ~1 GB por trabajador; no es un entorno para cargas productivas.
- **NAT:** vm-debian no recibe tráfico entrante por su IP pública.
- **HAProxy:** punto único para el acceso administrativo, no para el plano de control.
- **etcd:** tolera un fallo, no dos.
- **Respaldo:** local, manual y con claves privadas; falta copia externa cifrada.
- **Observabilidad:** sin métricas históricas ni alertas.
- **Almacenamiento:** sin StorageClass ni volúmenes persistentes.
- **Actualizaciones:** el procedimiento está documentado, pero no se ejecutó una actualización de k0s.

## 16. Trabajo futuro

1. **Respaldo externo cifrado.** Copiar cada respaldo a un almacenamiento fuera de los VPS, con cifrado y prueba de restauración periódica.
2. **Monitorización y alertas.** Prometheus, Grafana y Alertmanager; alertas de quórum, memoria, disco, reinicios y errores 5xx.
3. **Tercer trabajador.** Aumentar la capacidad y permitir dispersión estricta de las réplicas.
4. **HAProxy redundante.** Dos instancias con keepalived y una IP virtual, o un balanceador externo.
5. **Automatización de WireGuard.** Generar y distribuir `AllowedIPs` cuando cambie la subred de pods de un nodo.
6. **GitOps.** Argo CD o Flux para reconciliar los manifiestos y auditar cambios.
7. **Gestión de secretos.** Sealed Secrets o External Secrets, y rotación de credenciales.
8. **Políticas de red más finas.** Sustituir la denegación global por políticas por flujo y por namespace.
9. **Pruebas de caos.** Partición de red, latencia, pérdida de disco y caída de dos controladores.
10. **Actualización controlada de k0s.** Ensayar en laboratorio y documentar el procedimiento con versiones concretas.
11. **Endurecimiento del host.** CIS Benchmark, auditoría de puertos, SSH solo por clave y actualizaciones automáticas de seguridad.
12. **Persistencia.** Si se añaden cargas con estado, definir StorageClass, snapshots y respaldo de volúmenes.

## 17. Conclusiones

El proyecto demuestra que es posible construir un clúster Kubernetes de alta disponibilidad con quórum de etcd, trabajadores separados y seguridad verificable sobre cinco VPS de recursos modestos, sin red privada del proveedor y sin interrumpir los servicios existentes. La combinación de k0s, WireGuard, kube-router y HAProxy resolvió los tres problemas principales: la red, el quórum y el acceso estable.

Los resultados no son solo declarativos. La malla se verificó con 20/20 enlaces; el quórum, con tres miembros; la tolerancia a fallos, deteniendo controladores; el mantenimiento, drenando un trabajador con PDB; la seguridad, con pruebas negativas de PSA y NetworkPolicy; y la recuperación, con un respaldo y una restauración aislada. Cada prueba dejó una salida reproducible y una lección de diseño.

La principal enseñanza es que la alta disponibilidad es un **presupuesto de fallos**, no una etiqueta. Con tres controladores se tolera uno; con dos trabajadores se tolera uno; con un solo HAProxy no se tolera su caída para el acceso administrativo. Documentar esos límites es tan importante como implementar la solución, porque evita prometer más de lo que la infraestructura puede cumplir.

El trabajo deja una base reproducible y una hoja de ruta clara: respaldo externo, monitorización, tercer trabajador, HAProxy redundante y automatización. Con esas mejoras, el laboratorio podría evolucionar hacia un entorno de producción pequeño, siempre que se amplíen los recursos y se ensayen los procedimientos de recuperación.

## 18. Referencias

- Kubernetes. *Cluster Architecture*. <https://kubernetes.io/docs/concepts/architecture/>
- Kubernetes. *Deployments*. <https://kubernetes.io/docs/concepts/workloads/controllers/deployment/>
- Kubernetes. *Services*. <https://kubernetes.io/docs/concepts/services-networking/service/>
- Kubernetes. *Pod Disruption Budgets*. <https://kubernetes.io/docs/concepts/workloads/pods/disruptions/>
- Kubernetes. *Pod Security Admission*. <https://kubernetes.io/docs/concepts/security/pod-security-admission/>
- Kubernetes. *Network Policies*. <https://kubernetes.io/docs/concepts/services-networking/network-policies/>
- Kubernetes. *Swapping*. <https://kubernetes.io/docs/concepts/cluster-administration/swap-memory/>
- k0s project. *k0s documentation*. <https://docs.k0sproject.io/>
- k0s project. *k0sctl*. <https://github.com/k0sproject/k0sctl>
- k0s project. *Node Local Load Balancing*. <https://docs.k0sproject.io/stable/nllb/>
- WireGuard. *WireGuard: fast, modern, secure VPN tunnel*. <https://www.wireguard.com/>
- WireGuard. *wg-quick(8)*. <https://git.zx2c4.com/wireguard-tools/about/src/man/wg-quick.8>
- kube-router. *Documentation*. <https://www.kube-router.io/docs/>
- HAProxy. *Configuration Manual*. <https://docs.haproxy.org/>
- The Linux Kernel. *IP Sysctl: vm.swappiness*. <https://docs.kernel.org/admin-guide/sysctl/vm.html>
- NIST. *SP 800-123: Guide to General Server Security*. <https://csrc.nist.gov/pubs/sp/800/123/final>

## Anexo A. Comandos de reproducción

```bash
# Estado del clúster
export KUBECONFIG=/root/kubeconfig-ha.yaml
k0s kubectl get --raw /readyz
k0s kubectl get nodes -o wide
k0s etcd member-list
k0s kubectl get pods -A -o wide

# Aplicación y seguridad
k0s kubectl apply -f kubernetes/seguridad/networkpolicy-default-deny.yaml
k0s kubectl apply -f kubernetes/demo.yaml
k0s kubectl -n prod rollout status deploy/web --timeout=180s
k0s kubectl -n prod get deploy,svc,pdb,pods -o wide

# Publicación
curl -s -o /dev/null -w '%{http_code}\n' http://10.203.77.21:30080/
curl -s -o /dev/null -w '%{http_code}\n' http://10.203.77.22:30080/

# Mantenimiento
k0s kubectl drain cortez2.sytes.net --ignore-daemonsets --delete-emptydir-data --timeout=150s
k0s kubectl uncordon cortez2.sytes.net

# Respaldo
k0s backup --save-path /root/backups
sha256sum /root/backups/k0s_backup_*.tar.gz

# Restauración de validación (directorio aislado)
k0s restore /root/backups/k0s_backup_*.tar.gz \
  --data-dir /tmp/k0s-restore-test \
  --config-out /tmp/k0s-restore-test/k0s.yaml
```

## Anexo B. Extracto de la configuración del clúster

```yaml
apiVersion: k0sctl.k0sproject.io/v1beta1
kind: Cluster
metadata:
  name: so2-ha-lab
spec:
  k0s:
    version: v1.37.3+k0s.0
    config:
      spec:
        api:
          sans:
            - 10.203.77.11
            - 10.203.77.12
            - 10.203.77.13
            - 10.203.77.21
            - 127.0.0.1
        storage:
          type: etcd
        network:
          kuberouter:
            metricsPort: 8099
          nodeLocalLoadBalancing:
            enabled: true
            type: EnvoyProxy
        workerProfiles:
          - name: lab-swap
            values:
              failSwapOn: false
              memorySwap:
                swapBehavior: LimitedSwap
```

## Anexo C. Lista de verificación de aceptación

- [x] Los cinco nodos tienen WireGuard activo y cuatro peers.
- [x] Los 20 enlaces de la malla responden.
- [x] `k0s etcd member-list` muestra tres miembros.
- [x] `/readyz` responde `ok`.
- [x] Los dos trabajadores están `Ready`.
- [x] CoreDNS, kube-router, kube-proxy, konnectivity y metrics-server están sanos.
- [x] La aplicación tiene 2/2 réplicas.
- [x] El NodePort responde 200 en ambos trabajadores y por cortez2.
- [x] El API responde por HAProxy y por la malla.
- [x] La caída de un controlador no interrumpe el API.
- [x] El drenaje de un trabajador respeta el PDB.
- [x] PSA rechaza un pod privilegiado.
- [x] NetworkPolicy bloquea el egreso HTTP y el API, y permite DNS.
- [x] El respaldo incluye etcd y PKI, con hash registrado.
- [x] La restauración aislada reconstruye etcd, PKI y manifiestos.
- [x] Los servicios previos siguen activos.
- [x] La documentación y los diagramas están publicados.

## Anexo D. Glosario

| Término | Definición |
| --- | --- |
| **API server** | Servicio que expone la API REST de Kubernetes y valida las peticiones. |
| **CNI** | Interfaz de red de contenedores; en este proyecto la implementa kube-router. |
| **CoreDNS** | Servidor DNS del clúster que resuelve nombres de Services y pods. |
| **etcd** | Almacén clave-valor distribuido que guarda el estado del clúster. |
| **HAProxy** | Balanceador TCP/HTTP usado para el acceso administrativo al API. |
| **k0s** | Distribución de Kubernetes con componentes embebidos y un solo binario. |
| **k0sctl** | Herramienta declarativa para instalar y actualizar clústeres k0s. |
| **kube-proxy** | Componente que implementa Services y NodePort con iptables/conntrack. |
| **kube-router** | CNI y enrutador de pods; instala rutas y aplica NetworkPolicies. |
| **kubelet** | Agente del nodo que ejecuta y supervisa pods. |
| **NLLB** | Node Local Load Balancing; Envoy local que balancea el API en cada nodo. |
| **NodePort** | Tipo de Service que expone un puerto en cada nodo. |
| **PDB** | PodDisruptionBudget; limita las interrupciones voluntarias de pods. |
| **PKI** | Infraestructura de clave pública; CA, certificados y claves. |
| **PSA** | Pod Security Admission; valida los pods contra perfiles de seguridad. |
| **Quórum** | Mayoría necesaria para que etcd acepte escrituras; 2 de 3. |
| **RBAC** | Control de acceso basado en roles de Kubernetes. |
| **RPO / RTO** | Pérdida máxima de datos / tiempo objetivo de recuperación. |
| **WireGuard** | VPN moderna basada en criptografía de clave pública y cryptokey routing. |

---

**Fin del informe.** Las evidencias completas, la guía de implementación, los manuales y la presentación están disponibles en el sitio del proyecto y en el repositorio.
