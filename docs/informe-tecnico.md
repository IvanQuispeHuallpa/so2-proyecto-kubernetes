# Alta disponibilidad con Kubernetes

De las 6 VPS, cinco forman el clúster k0s y ejecutan una réplica de WordPress cada una. Cortez2 aloja el balanceador secundario y una réplica de MariaDB fuera del clúster. [Ver pruebas de WordPress](#pruebas-de-continuidad-de-wordpress)

Informe técnico · Sistemas Operativos II · Universidad Privada de Tacna

Arturo Sebastián Cutipa Flores · Carlos Raúl Jimenez Laura · Milagros Shadu Ludeña Bedoya · Cortez Apaza Sebastian Alejandro · Vilca Barrientos Luis Fernando · Quispe Huallpa Ivan

[Portal de entrega](https://ivanquispehuallpa.github.io/so2-proyecto-kubernetes/)

## Resumen ejecutivo

Cinco de las seis VPS forman el clúster k0s. Huallpa, vilca y bedoya ejecutan el API de Kubernetes, etcd y kubelet. Debian-ivan y debian-shadu alojan cuatro réplicas de la aplicación escalable. Cada uno de los cinco servidores también ejecuta un nginx independiente para la página de continuidad.

### Qué se comprobó

Se dejó un solo pod de web-local por turno. Una vez estabilizado el destino, se enviaron tres solicitudes por nodo. Las quince devolvieron HTTP 200, identificaron al servidor esperado y presentaron identificadores distintos. La duración observada fue de 345 a 469 ms, con una mediana de 388 ms.

|Indicador|Resultado|Interpretación|
|---|---|---|
|Nodos registrados|5/5 Ready|Los cinco ejecutan kubelet.|
|Controladores|3 API listos|La mayoría de etcd requiere dos miembros.|
|Deployment prod/web|4/4 disponibles|Dos réplicas por trabajador en la captura.|
|DaemonSet web-local|5/5 restaurados|Una instancia por nodo habilitado.|
|Ruta pública /web|15/15 HTTP 200|Un único pod disponible en cada turno.|

### Alcance

Durante las pruebas permanecieron encendidos los cinco VPS. El resultado acredita que cada instancia pudo servir la página por sí sola. La pérdida simultánea de cuatro servidores, el tiempo de conmutación y la continuidad de las escrituras en etcd quedan fuera del ensayo.

[Portal del proyecto y documentos de entrega](https://ivanquispehuallpa.github.io/so2-proyecto-kubernetes/)

[Abrir la página pública de continuidad](https://upt-k0s-control.onrender.com/web)

## Problema y criterios de aceptación

Una organización puede seguir mostrando una página informativa mientras su equipo técnico recupera la capacidad de administrar la plataforma. Ese escenario exige separar la entrega de contenido de las operaciones que cambian el estado del clúster.

### Pregunta del proyecto

¿Puede cada uno de los cinco VPS atender una solicitud externa cuando las otras cuatro instancias de la página se retiran de la aplicación? La prueba debe identificar al servidor que respondió, de modo que una página almacenada en caché no se confunda con una respuesta reciente.

### Condiciones verificables

|Componente|Criterio para aceptar el ensayo|
|---|---|
|Registro|Cinco nombres distintos con estado Ready.|
|Distribución|Un pod de web-local por servidor antes y después del ensayo.|
|Selección|Un pod y un enlace disponible, sin fijar el destino desde Render.|
|Respuesta|Tres códigos 200 por turno, con origen esperado e identificador nuevo.|
|Recuperación|Cinco enlaces disponibles y selección automática al cerrar la prueba.|

### Límites del modelo

El contenido es una página sin estado. La supervivencia de una operación de pago o una matrícula requiere comprobar integridad, persistencia y duplicación de operaciones. La prueba de nginx no cubre esas propiedades.

## Relación con los artículos de referencia

La selección tomó tres publicaciones de la biblioteca de 80 artículos. El criterio fue su relación directa con la elección de la distribución, las variables de rendimiento y el límite de las aplicaciones sin estado. La selección es temática.

### Configuración del entorno

Aqasizade, Ataie y Bastam [1] comparan varias distribuciones, incluidos k0s y K3s, y estudian el efecto del entorno de ejecución. En el proyecto se mantuvo la distribución instalada y se registró la diferencia de CPU y memoria entre los dos grupos de nodos. Para afirmar una ventaja de k0s haría falta repetir el ensayo con otras distribuciones y recursos equivalentes.

### Métricas separadas

Koziolek y Eskandani [2] muestran que los resultados bajo carga varían entre el control y el procesamiento de datos. El proyecto separa la capacidad de atender /web de la administración por HAProxy. Un indicador de preparación no equivale a una medida de operaciones por segundo.

### Aplicaciones con estado

Abdollahi Vayghan y colaboradores [3] abordan la continuidad de servicios con estado. En esta prueba nginx produce una respuesta independiente para cada petición. La siguiente etapa para una aplicación con datos sería verificar la persistencia, el orden y la ausencia de duplicados tras una recuperación.

La lectura conjunta permite fijar el alcance del resultado. Se verificó la distribución de una página entre nodos heterogéneos. No se midieron escrituras transaccionales ni trabajo concurrente a gran escala.

## Evolución y separación de las pruebas

La arquitectura se modificó después de los primeros ensayos. Las observaciones anteriores conservan valor como antecedentes de diseño. No se atribuyen a las máquinas actuales ni se agregan al nuevo conjunto de solicitudes.

|Fase|Qué se verificó|Límite de comparación|
|---|---|---|
|Instalación inicial|Dos objetos Node y tres controladores dedicados. Serie interna de 40 GET.|Trabajadores reemplazados y otra ruta de red.|
|Registro de los cinco|Activación secuencial de kubelet con comprobaciones del API.|Reinicio de servicios individuales.|
|Migración|Ivan y Shadu, alias de acceso y cuatro réplicas en prod/web.|HTTP por red privada.|
|Página independiente|Un nginx por VPS, selección automática y 15 respuestas externas.|Un pod por turno con los cinco VPS encendidos.|

### Diferencias entre los datos

El registro histórico se obtuvo desde un servidor de la malla contra NodePort. En la prueba actual el cliente utiliza HTTPS por Render y recibe un identificador de la instancia. Los puntos de origen, el camino, el protocolo de acceso y la composición del clúster cambiaron. Restar sus medias no permite medir una mejora de rendimiento.

[Antecedentes de operación en la revisión anterior](https://github.com/IvanQuispeHuallpa/so2-proyecto-kubernetes/blob/ce70384/docs/evidencias.md)

[Serie interna histórica de 40 peticiones](https://ivanquispehuallpa.github.io/so2-proyecto-kubernetes/http-20261211.csv)

[Serie externa actual de 15 peticiones](https://ivanquispehuallpa.github.io/so2-proyecto-kubernetes/pruebas-continuidad.csv)

## Arquitectura del sistema

![Figura 1. Las tres rutas comparten servidores, pero tienen dependencias y criterios de salud propios.](diagramas/informe/fig01-arquitectura-general.png)

Figura 1. Las tres rutas comparten servidores, pero tienen dependencias y criterios de salud propios. [Archivo de draw.io](diagramas/informe/fig01-arquitectura-general.drawio)

### Decisión de diseño

El Deployment prod/web permite modificar el número de réplicas sobre los dos nodos de aplicación. El DaemonSet web-local coloca una instancia en cada servidor habilitado. Esta separación permite enseñar el escalado sin alterar la distribución de la prueba de continuidad.

El punto de entrada de /web está en Render. Cada pod abre una comunicación HTTPS saliente y obtiene peticiones destinadas únicamente a su nginx local. El servicio no necesita buscar un nuevo pod por el API para responder a cada solicitud.

### Dependencia compartida

La disponibilidad de Render, del DNS y de la salida a Internet del servidor superviviente sigue siendo necesaria. Los cinco enlaces llegan al mismo servicio externo.

## Inventario de los cinco nodos

La migración sustituyó los dos trabajadores anteriores por debian-ivan y debian-shadu. Cada nuevo trabajador dispone de dos CPU virtuales y aproximadamente 903 MiB visibles para el sistema operativo. El cambio priorizó la capacidad de proceso y el aislamiento de las cargas frente a otros servicios.

|Nodo|Función|vCPU|RAM MiB|wg0|
|---|---|---|---|---|
|huallpa|Control|1|1973|.11|
|vilca|Control|1|1973|.12|
|bedoya|Control|1|1967|.13|
|debian-ivan|Aplicación|2|903|.23|
|debian-shadu|Aplicación|2|903|.24|

Las direcciones corresponden al último octeto de 10.203.77.0/24. Los nombres completos de los controladores registrados terminan en .sytes.net. La memoria indicada es la memoria total visible, distinta de la que Kubernetes puede asignar a cargas.

### Cómo identificar los roles

~~~
k0s kubectl get nodes -o wide
k0s kubectl top nodes
k0s etcd member-list
~~~

Los tres nodos control-plane participan en la gestión del clúster. Conservan la restricción NoSchedule para las cargas ordinarias. El DaemonSet de continuidad tiene una tolerancia específica. Los dos nodos worker llevan la etiqueta rol=aplicacion para recibir las réplicas del Deployment.

### Capacidad de fallo

Cinco nodos registrados representan cinco máquinas del laboratorio. Las dependencias físicas del proveedor y la ubicación compartida de algunos servidores impiden deducir que correspondan a cinco zonas de disponibilidad independientes.

## Presupuesto de recursos

El DaemonSet incorpora dos contenedores por VPS. El contenedor nginx solicita 5 milésimas de CPU y 8 MiB de RAM. El proceso relay solicita 5 milésimas y 16 MiB. La suma solicitada por instancia es 10 milésimas de CPU y 24 MiB. Los valores representan reservas declaradas y no consumo medido.

|Carga|CPU solicitada|RAM solicitada|Límite RAM|
|---|---|---|---|
|nginx local|5 mCPU|8 MiB|32 MiB|
|relay local|5 mCPU|16 MiB|48 MiB|
|Un pod web-local|10 mCPU|24 MiB|80 MiB|
|Cinco pods locales|50 mCPU|120 MiB|400 MiB|
|Cuatro pods prod/web|100 mCPU|128 MiB|384 MiB|

### Efecto en los trabajadores

Un trabajador con dos réplicas de prod/web y una instancia de continuidad reserva para estas cargas 60 mCPU y 88 MiB. También necesita recursos para el sistema operativo, el motor de contenedores, la red y los componentes auxiliares. Ivan aloja además HAProxy.

### Control de saturación

Revisa la columna de memoria de kubectl top nodes y los eventos de programación antes de escalar. Un pod Pending puede indicar falta de capacidad o un selector sin coincidencias. Si hay reinicios, consulta el motivo del último estado y los límites del contenedor. La suma de límites no permite deducir el consumo real en un instante.

## Malla privada y rutas de pods

![Figura 2. Las direcciones de nodo, los alias de acceso y las subredes de pods cumplen funciones distintas.](diagramas/informe/fig02-malla-wireguard.png)

Figura 2. Las direcciones de nodo, los alias de acceso y las subredes de pods cumplen funciones distintas. [Archivo de draw.io](diagramas/informe/fig02-malla-wireguard.drawio)

Cada nodo tiene cuatro pares WireGuard. El conjunto forma diez pares únicos y veinte sentidos de comunicación. La dirección .21 sigue siendo la entrada administrativa de HAProxy en Ivan. La dirección .22 es un alias de Shadu. Las IP que devuelve kubectl para esos nodos son .23 y .24.

### Qué ocurre al reemplazar un nodo

La subred de pods pertenece al nodo registrado. Si se vuelve a crear, hay que consultar su nuevo podCIDR, revisar AllowedIPs en cada par y comprobar las rutas de retorno. Una prueba entre direcciones wg0 puede funcionar aunque falte una ruta de pods.

~~~
k0s kubectl get nodes -o custom-columns=NODE:.metadata.name,CIDR:.spec.podCIDR
~~~

## Verificar las rutas y el retorno

Habilita UDP 51820 entre pares en los filtros del proveedor y del host. En Ivan y Shadu se usaron direcciones privadas del proveedor para el enlace entre ambos. Cuando un extremo se encuentra detrás de NAT, el inicio de tráfico desde ambos lados ayuda a establecer el retorno.

~~~
systemctl enable --now wg-quick@wg0
ip -br address show wg0
wg show wg0 latest-handshakes
ip route show dev wg0
~~~

Desde cada nodo prueba las otras cuatro IP. La prueba completa comprende 20 sentidos. Un handshake antiguo se interpreta junto con el tráfico reciente. No compartas salidas que expongan identidades o direcciones públicas.

### Rutas de respaldo

Table = off evita que wg-quick instale rutas automáticas en competencia con kube-router. En la migración se observaron anuncios incompletos. Se configuraron rutas de respaldo con métrica 500 hacia las subredes remotas. Por ejemplo, desde Ivan hacia la red de pods de huallpa se utiliza la ruta siguiente.

~~~
ip route replace 10.244.3.0/24 via 10.203.77.11 dev wg0 metric 500
ip route get 10.244.3.2
~~~

Para persistirla, utiliza la instrucción PostUp correspondiente en la sección Interface de wg0.conf. Comprueba primero la subred asignada. No instales como remota la subred del propio nodo.

### Control tras un cambio

Verifica CoreDNS, el servidor de métricas y una petición HTTP entre equipos. Si solo falla una dirección de pod, comprueba la ruta y el permiso del par en ambos sentidos.

## Matriz de comunicaciones

|Flujo|Protocolo|Finalidad|
|---|---|---|
|Pares WireGuard|UDP 51820|Transporte privado cifrado.|
|Cliente a HAProxy|TCP 6443|Acceso administrativo por .21.|
|HAProxy a los API|TCP 6443|Conexión con un controlador preparado.|
|Miembros etcd|TCP 2380|Replicación entre los tres miembros.|
|Cliente local etcd|TCP 2379|Acceso al almacén de estado.|
|Métricas a kubelet|TCP 10250|Consulta autenticada de recursos.|
|Malla a prod/web|TCP 30080|Entrada interna por NodePort.|
|relay a Render|TCP 443|Enlace HTTPS iniciado desde el nodo.|
|relay a nginx|TCP 8080|Comunicación por loopback dentro del pod.|

### Verificación de un problema de conectividad

Distingue el puerto del servicio del puerto del contenedor. Un HTTP 200 en .23:30080 valida el acceso a prod/web, pero no comprueba el proceso relay. Del mismo modo, /web puede responder aunque el API administrativo haya perdido su entrada centralizada.

La tabla identifica los flujos principales del ensayo. Antes de cambiar un cortafuegos se deben revisar también los componentes habilitados por la versión instalada de k0s, la red del proveedor y las reglas de retorno. No se requiere publicar la interfaz local de nginx en Internet.

## Quórum y disponibilidad del API

![Figura 3. Un API preparado, una entrada alcanzable y una mayoría de etcd son condiciones diferentes.](diagramas/informe/fig03-plano-control.png)

Figura 3. Un API preparado, una entrada alcanzable y una mayoría de etcd son condiciones diferentes. [Archivo de draw.io](diagramas/informe/fig03-plano-control.drawio)

El agente de vilca consulta /readyz directamente en cada controlador y por la dirección .21 de HAProxy. Una respuesta ok por el balanceador confirma que al menos una conexión alcanzó un API preparado. La lista de miembros de etcd refleja la configuración y puede incluir procesos temporalmente apagados.

### Tolerancia del plano de control

Dos de los tres miembros de etcd forman mayoría. Si se pierde uno, los otros dos pueden confirmar operaciones mientras mantengan comunicación. Con un solo miembro no se pueden confirmar cambios. Un nginx ya iniciado podría seguir atendiendo peticiones durante ese intervalo si conserva su conexión saliente.

## Comprobaciones del plano de control

Las siguientes órdenes se ejecutan desde un controlador con acceso administrativo. Consulta cada extremo para distinguir entre la pérdida de un API y una avería en el camino hacia el balanceador.

~~~
for ip in 11 12 13 21; do
  echo "Comprobando $ip"
  k0s kubectl --server=https://10.203.77.$ip:6443 --request-timeout=5s get --raw=/readyz
done
k0s etcd member-list
~~~

### Comprobación de admisión

Una operación de prueba permite verificar la ruta de autenticación, autorización y admisión sin crear un objeto persistente. Se requiere permiso de creación en el espacio de nombres. La opción dry-run evita confirmar una escritura real en etcd.

~~~
k0s kubectl --server=https://10.203.77.21:6443 -n prod \
  create configmap prueba-upt-$(date +%s) --dry-run=server
~~~

### Interpretación conjunta

Si responde cada IP de control y falla .21, revisa HAProxy y la dirección de Ivan. Si únicamente falla un extremo, comprueba el proceso k0scontroller del equipo correspondiente y el retorno por WireGuard. Una lista de tres miembros no basta para diagnosticar la pérdida de mayoría.

La prueba de admisión no mide el tiempo de confirmación de una transacción. Para comprobar la persistencia haría falta crear, consultar y retirar un objeto autorizado en un entorno de ensayo.

## Dos servicios nginx con objetivos distintos

|Propiedad|Aplicación escalable|Página de continuidad|
|---|---|---|
|Espacio de nombres|prod|continuidad|
|Objeto|Deployment web|DaemonSet web-local|
|Distribución|Dos trabajadores|Cinco nodos habilitados|
|Estado observado|Cuatro pods disponibles|Cinco pods disponibles|
|Entrada|NodePort 30080|Render, ruta /web|
|Comprobación|Réplicas y HTTP interno|Origen, código e identificador|

### Por qué no se multiplican los nodos al escalar

El planificador puede colocar dos réplicas en el mismo trabajador. Si esa máquina deja de responder, ambas podrían perderse a la vez. La distribución por nodo del DaemonSet reduce esa dependencia para el contenido de continuidad.

### Cómo leer los resultados

El panel muestra 4/4 cuando el Deployment tiene las cuatro réplicas solicitadas disponibles. En otra sección, 5/5 indica que Render ve cinco enlaces habilitados. Durante el filtro de rutas, el segundo contador baja a 1/5 aunque Kubernetes aún informe de cinco pods.

~~~
k0s kubectl -n prod get deployment web
k0s kubectl -n continuidad get ds web-local
k0s kubectl -n continuidad get pods -o wide
~~~

[Manifiesto del DaemonSet](https://github.com/IvanQuispeHuallpa/so2-proyecto-kubernetes/blob/main/kubernetes/continuidad/daemonset.yaml)

## Recorrido de una solicitud externa

![Figura 4. La instancia receptora devuelve el identificador generado para esa petición concreta.](diagramas/informe/fig04-red-pods.png)

Figura 4. La instancia receptora devuelve el identificador generado para esa petición concreta. [Archivo de draw.io](diagramas/informe/fig04-red-pods.drawio)

### Del navegador al contenedor

El cliente consulta /web. Render elige un enlace que haya informado de una instancia sana. El proceso relay del pod recibe el identificador, realiza una consulta local en 127.0.0.1:8080 y devuelve la respuesta al servicio de Render. El contenido permite identificar el nodo mediante la cabecera X-UPT-Node y el texto de la página.

### Si un enlace no responde

Render intenta otro destino dentro de su plazo de espera. Cuando no obtiene una respuesta válida puede devolver HTTP 503. El navegador puede mostrar esa incidencia aunque el API de Kubernetes esté operativo.

[Consultar ahora /web](https://upt-k0s-control.onrender.com/web)

## Selección de enlaces en Render

El servicio de control conserva en memoria un registro de enlaces y peticiones pendientes. Cada proceso relay abre desde el pod una consulta HTTPS a /edge/poll. Si no hay trabajo, el servicio puede devolver una respuesta vacía y el enlace se renueva. Esta dirección de conexión evita exigir una IP pública entrante por cada nginx.

### Tiempos del código desplegado

|Parámetro|Valor|Interpretación|
|---|---|---|
|Consulta pendiente|6 s|El servidor libera la espera sin trabajo.|
|Vigencia del enlace|14,5 s|Una señal antigua deja de contar como disponible.|
|Espera por destino|2,2 s|Plazo para recibir el identificador esperado antes de intentar otro.|
|Bucle de selección|8,5 s|Presupuesto comprobado al comienzo de cada intento.|
|Filtro del panel|30 s|Duración programada de la selección de un solo destino.|

Estos parámetros son condiciones del algoritmo y no una garantía del tiempo de respuesta. Una petición que ya está esperando puede finalizar después de que se haya agotado el presupuesto del bucle.

### Manejo de errores

Al alcanzar doce solicitudes activas, el servidor puede responder 429. Cuando no se obtiene una respuesta válida se devuelve 503. Tras reiniciar el servicio se pierden los contadores en memoria y los agentes deben volver a conectarse.

[Código de selección y verificación](https://github.com/IvanQuispeHuallpa/so2-proyecto-kubernetes/blob/main/operacion/continuidad.cjs)

## Seguridad y límites de acceso

![Figura 5. Una visita a /web no requiere las credenciales de operación del clúster.](diagramas/informe/fig05-seguridad.png)

Figura 5. Una visita a /web no requiere las credenciales de operación del clúster. [Archivo de draw.io](diagramas/informe/fig05-seguridad.drawio)

El operador introduce su clave en el panel. El servicio comprueba el verificador antes de aceptar operaciones. Las instancias de continuidad usan claves distintas. El proceso relay monta solo el archivo asociado a su nodo y carece de token automático de la cuenta de servicio de Kubernetes.

### Durante la exposición

Inicia sesión antes de proyectar. Evita mostrar archivos de credenciales y salidas de Secrets. Cierra la sesión al terminar. La selección de un único destino afecta a todos los visitantes de /web durante el ensayo, por lo que debe anunciarse antes de activarla.

El agente de vilca conserva privilegios administrativos para las operaciones permitidas. Su mantenimiento y el acceso al repositorio de despliegue requieren un control especial.

## Políticas de la aplicación

El espacio prod aplica restricciones de seguridad y una política de denegación inicial. Las excepciones habilitan la resolución DNS por TCP y UDP hacia CoreDNS y el tráfico de entrada necesario para el contenedor web. Las reglas deben evaluarse sobre el puerto del contenedor y las etiquetas que seleccionan cada pod.

~~~
k0s kubectl -n prod get networkpolicy
k0s kubectl -n prod describe networkpolicy allow-web-ingress
k0s kubectl -n prod get pods --show-labels
~~~

### Diferencia con continuidad

El espacio continuidad aplica el perfil restricted. El manifiesto de web-local evita la ejecución como administrador, retira capacidades adicionales y configura el sistema de archivos raíz como solo lectura. Un volumen temporal permite a nginx escribir el PID y archivos de trabajo. El contenedor escucha únicamente en el loopback compartido del pod.

El perfil de seguridad de pods no sustituye las políticas de red. Las políticas del espacio prod no se heredan automáticamente en continuidad. Si se limita el tráfico saliente de este último espacio, se deben preservar las consultas de nombres del nodo y la conexión HTTPS hacia Render.

### Verificación de configuración

Revisa la etiqueta de seguridad del espacio y la cuenta de servicio antes de añadir componentes auxiliares. Una prueba con el panel operativo no demuestra que se hayan bloqueado todos los destinos no autorizados.

~~~
k0s kubectl get ns prod continuidad --show-labels
k0s kubectl -n continuidad describe ds web-local
~~~

## Orden de implementación

![Figura 6. La secuencia permite separar fallos de red, de administración y de publicación.](diagramas/informe/fig06-secuencia-implementacion.png)

Figura 6. La secuencia permite separar fallos de red, de administración y de publicación. [Archivo de draw.io](diagramas/informe/fig06-secuencia-implementacion.drawio)

La instalación parte de cinco máquinas Debian con acceso administrativo, hora sincronizada y salida HTTPS. Se prepara la malla y se comprueba cada par antes de construir el clúster. Las direcciones privadas se mantienen estables durante la instalación.

El servicio web de continuidad se despliega después de confirmar el estado de los cinco nodos. Su configuración necesita las claves individuales de los enlaces, el servicio de Render y la URL que utilizará el proceso relay. En una instalación independiente se deben sustituir las direcciones del laboratorio.

[Consultar los archivos de continuidad](https://github.com/IvanQuispeHuallpa/so2-proyecto-kubernetes/tree/main/kubernetes/continuidad)

## Preparación de los servidores Debian

Usa una sesión administrativa por equipo. Los comandos de sistema suponen privilegios de administrador. Antes de intervenir guarda una copia de la configuración de red y confirma una vía de recuperación del proveedor. Para un despliegue nuevo asigna nombres únicos y comprueba la hora.

~~~
hostname -f
nproc
free -m
df -h /var
timedatectl status
apt-get update
apt-get install -y wireguard-tools curl ca-certificates conntrack ipset socat iptables
~~~

### Recursos del laboratorio

Los dos nuevos trabajadores tienen 2 vCPU, un disco de 32 GB y 2 GiB de intercambio. El perfil lab-swap permite el arranque de kubelet con intercambio activo y configura LimitedSwap. La memoria de intercambio no aumenta la RAM asignable de los pods.

~~~
swapon --show
systemctl is-active systemd-timesyncd
~~~

### Preparación del equipo de administración

Prepara k0sctl, una clave SSH privada de administración y un archivo de configuración adaptado. Comprueba que las cuentas de destino pueden utilizar sudo según corresponda. Valida cada identidad SSH por un canal de confianza. Evita incluir contraseñas en archivos versionados.

[Plantilla de configuración del clúster](https://github.com/IvanQuispeHuallpa/so2-proyecto-kubernetes/blob/main/kubernetes/k0sctl.yaml)

## Configurar WireGuard

Genera un par de claves diferente en cada equipo nuevo. Conserva las claves existentes si se trata de una actualización. El siguiente ejemplo crea una pareja solo cuando no existe la clave privada de ese ejemplo.

~~~
install -d -m 700 /etc/wireguard
cd /etc/wireguard
umask 077
test -s upt.key || wg genkey > upt.key
wg pubkey < upt.key > upt.pub
~~~

### Ejemplo de interfaz para Ivan

Crea /etc/wireguard/wg0.conf con permisos 600. Sustituye los campos entre ángulos. El ejemplo contiene un par de los cuatro necesarios. Añade los de vilca, bedoya y Shadu con sus propias claves y direcciones.

~~~
[Interface]
Address = 10.203.77.23/24, 10.203.77.21/32
PrivateKey = <clave privada local>
ListenPort = 51820
MTU = 1420
Table = off
[Peer]
PublicKey = <clave pública de huallpa>
Endpoint = <extremo de huallpa>:51820
AllowedIPs = 10.203.77.11/32, 10.244.3.0/24
PersistentKeepalive = 25
~~~

En el primer arranque pueden no existir subredes de pods. Inclúyelas al verificar los valores reales de podCIDR. Los pares que apuntan a Ivan o Shadu deben incluir también el alias correspondiente.

## Construir el clúster con k0s

La versión ensayada fue v1.37.3+k0s.0. Para una instalación nueva, adapta kubernetes/k0sctl.yaml. Revisa cuentas, rutas de claves, nombres DNS y las direcciones incluidas en el certificado del API. El alias .21 debe figurar en los nombres alternativos para que los clientes validen HAProxy.

### Roles y direcciones

Los tres controladores usan controller+worker y el perfil lab-swap. Cada kubelet registra su IP privada con --node-ip. Cada controlador conserva su dirección propia de etcd y la restricción de programación de control-plane. Los otros dos equipos usan worker, el mismo perfil y la etiqueta rol=aplicacion.

~~~
k0sctl apply --config kubernetes/k0sctl.yaml --dry-run
k0sctl apply --config kubernetes/k0sctl.yaml
~~~

Revisa el plan antes de ejecutar la segunda línea. Estos comandos corresponden al equipo de administración con acceso a la malla. En un controlador ya instalado, usa la siguiente comprobación local.

~~~
k0s status
k0s kubectl get nodes -o wide
k0s kubectl -n kube-system get ds
k0s etcd member-list
~~~

### Condición para avanzar

Deben figurar tres control-plane y dos worker en Ready. Espera a que kube-proxy, kube-router y konnectivity-agent tengan cinco instancias listas. Si un perfil o una ruta no coincide, corrige ese equipo antes de continuar.

[Configuración de k0sctl](https://github.com/IvanQuispeHuallpa/so2-proyecto-kubernetes/blob/main/kubernetes/k0sctl.yaml)

## Transición de controladores dedicados

La primera versión exponía únicamente dos objetos Node. Los tres controladores ya ejecutaban el API y etcd, pero no registraban kubelet. Para conservar los datos de etcd se habilitó la función de trabajador sin reinstalar el clúster.

### Procedimiento ejecutado

1. Se comprobaron /readyz en los tres API y el acceso por HAProxy. Se conservó la unidad original de k0scontroller. Se trabajó en el orden bedoya, huallpa y vilca.

2. Mediante una extensión local de systemd se mantuvieron los argumentos originales de ExecStart y se añadieron las opciones siguientes, sustituyendo la IP por la del nodo correspondiente.

~~~
--enable-worker --profile=lab-swap --kubelet-extra-args=--node-ip=10.203.77.13
~~~

3. Después de recargar la unidad y reiniciar exclusivamente ese controlador se obtuvo su podCIDR. Se actualizó el par correspondiente en los demás VPS y se verificaron la salud y el servicio antes de intervenir el siguiente.

~~~
systemctl cat k0scontroller
k0s kubectl wait --for=condition=Ready node/bedoya.sytes.net --timeout=180s
k0s kubectl -n kube-system rollout status ds/kube-router
~~~

### Precaución de mantenimiento

La extensión 80-upt-worker.conf forma parte del entorno migrado. Si se regenera la unidad con k0sctl, revisa primero los argumentos efectivos. Evita duplicar el perfil o sobrescribir el archivo de incorporación de un controlador. No ejecutes un reinicio simultáneo de los tres.

## Sustitución de los trabajadores

La migración se realizó por superposición. Las máquinas nuevas se incorporaron mientras las anteriores continuaban atendiendo tráfico. Se verificó la huella del binario k0s y se entregó a cada nuevo nodo un token de trabajador con diez minutos de vigencia.

### Secuencia de corte

1. Se validaron los enlaces WireGuard de los equipos nuevos, incluso el retorno hacia las máquinas detrás de NAT. Ivan y Shadu se registraron como .23 y .24. Sus subredes se añadieron a los pares de la malla.

2. Se comprobó HAProxy en Ivan. Se habilitó la programación en los dos trabajadores nuevos y se bloquearon nuevas asignaciones en los salientes. Primero se evacuó el equipo que alojaba dos réplicas, CoreDNS y el servidor de métricas.

3. Se verificó que los volúmenes locales afectados correspondían a directorios temporales. Cuando CoreDNS recuperó la segunda réplica se evacuó el otro trabajador. Las cuatro réplicas web quedaron repartidas dos por equipo.

4. Se deshabilitó el servicio k0sworker anterior y se retiraron los objetos Node drenados. Los alias .21 y .22 se reasignaron a los servidores nuevos y se actualizaron los pares. Las IP públicas anteriores no se transfirieron.

### Verificación posterior

~~~
k0s kubectl get nodes
k0s kubectl get deployment -A
k0s kubectl -n prod get pods -o wide
k0s kubectl top nodes
~~~

La pérdida transitoria de métricas en bedoya se corrigió autorizando al pod de métricas desde su dirección privada. Esta regla debe volver a comprobarse si cambia la IP de ese pod.

## HAProxy en debian-ivan

Instala HAProxy en Ivan y comprueba que .21 está asociada a wg0. El ejemplo muestra las secciones de tráfico del API. Consérvalas junto a las secciones global y defaults de la instalación, con tiempos de espera definidos. Valida la sintaxis antes de activar cambios.

~~~
frontend k8s-api
    bind 10.203.77.21:6443
    bind 10.203.77.23:6443
    mode tcp
    default_backend k8s-controllers
backend k8s-controllers
    mode tcp
    balance roundrobin
    server huallpa 10.203.77.11:6443 check inter 3s rise 2 fall 2
    server vilca 10.203.77.12:6443 check inter 3s rise 2 fall 2
    server bedoya 10.203.77.13:6443 check inter 3s rise 2 fall 2
~~~

### Validación de la entrada administrativa

~~~
haproxy -c -f /etc/haproxy/haproxy.cfg
systemctl enable --now haproxy
systemctl reload haproxy
~~~

Configura la unidad para iniciarse después de wg-quick@wg0.service. Desde un controlador con credenciales administrativas verifica la ruta mediante el alias cubierto por el certificado.

~~~
k0s kubectl --server=https://10.203.77.21:6443 get --raw=/readyz
~~~

La respuesta esperada es ok. Las comprobaciones TCP de HAProxy detectan una conexión rechazada, pero no sustituyen el diagnóstico de /readyz ni la verificación del quórum.

## Publicar la aplicación escalable

Desde la raíz del repositorio, con kubectl configurado para el clúster objetivo, instala primero el espacio de nombres y sus políticas. Ejecuta el manifiesto de la aplicación tras comprobar la etiqueta de los dos trabajadores.

~~~
kubectl config current-context
kubectl get nodes -l rol=aplicacion
kubectl apply -f kubernetes/seguridad/networkpolicy-default-deny.yaml
kubectl apply -f kubernetes/demo.yaml
kubectl -n prod rollout status deployment/web
kubectl -n prod get service web
~~~

El manifiesto de referencia solicita dos réplicas. Para reproducir la captura final se escaló a cuatro. Aplicar de nuevo el manifiesto puede restaurar la cantidad declarada en el archivo.

~~~
kubectl -n prod scale deployment/web --replicas=4
kubectl -n prod get pods -o wide
kubectl -n prod get pdb web
~~~

### Distribución y mantenimiento

El selector rol=aplicacion restringe la carga a Ivan y Shadu. La regla de dispersión favorece una distribución equilibrada sin exigirla de forma absoluta. El presupuesto de interrupciones pide conservar al menos un pod en una expulsión voluntaria. No garantiza supervivencia ante una avería simultánea.

El Service publica el puerto 30080. Prueba las rutas desde la red privada y verifica el estado del contenedor antes de modificar el balanceador.

[Manifiesto de prod/web](https://github.com/IvanQuispeHuallpa/so2-proyecto-kubernetes/blob/main/kubernetes/demo.yaml)

## Preparar los servicios de Render

El repositorio contiene un sitio estático y un servicio Node.js. Para reproducir el sistema usa dominios propios y actualiza los orígenes permitidos antes de publicar. La instalación de clase utiliza la rama main y dos destinos independientes.

|Parámetro|Interfaz|Servicio de control|
|---|---|---|
|Directorio|demo desde la raíz|operacion|
|Comprobación|Verificar index.html, app.js y continuidad.js|node --check server.cjs|
|Publicación|Carpeta demo|node server.cjs|
|Dirección|so2-proyecto-kubernetes.onrender.com|upt-k0s-control.onrender.com|

### Claves y dominios

Genera credenciales aleatorias diferentes para el operador, el agente y cada uno de los cinco enlaces. Conserva los valores en un almacén privado. El servidor compara huellas SHA-256 del texto exacto sin salto de línea. Registra los verificadores de operación en verificadores.json y los cinco verificadores web en nodos.json.

Comprueba el origen permitido en server.cjs, la URL base en demo/app.js, la ruta pública del HTML y los destinos HTTPS de agent.py y relay.py. Una copia con claves distintas debe apuntar a su propio servicio.

### Orden de inicio

Publica primero el servicio de control, después los enlaces y por último la interfaz. Comprueba que las rutas protegidas rechazan una consulta sin clave. La ruta /web debe responder una vez que llegue el primer enlace válido.

[Código del servicio de control](https://github.com/IvanQuispeHuallpa/so2-proyecto-kubernetes/blob/main/operacion/server.cjs)

## Instalar el agente de administración

El agente de vilca consulta Kubernetes y envía telemetría al servicio de Render. El archivo de credencial pertenece exclusivamente al agente de administración. No uses en él la clave del operador ni las claves salientes de web-local.

### Identidad de los trabajadores

La interfaz admite los identificadores heredados de los dos equipos reemplazados. El agente desplegado consulta debian-ivan y debian-shadu por su nombre actual y también devuelve hostname. En una reinstalación verifica este mapeo antes de interpretar los datos.

### Instalación en vilca

Con el repositorio disponible, prepara fuera de Git el archivo de credencial y valida el destino HTTPS del agente. La ruta privada del siguiente ejemplo debe adaptarse al entorno.

~~~
install -d -m 700 /etc/upt-agent
install -m 600 /ruta/privada/agente /etc/upt-agent/token
install -m 600 operacion/agent.py /etc/upt-agent/agent.py
install -m 644 operacion/upt-agent.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now upt-agent
systemctl is-active upt-agent
journalctl -u upt-agent -n 20 --no-pager
~~~

### Validación

Compara los nombres del panel con kubectl get nodes. El agente consulta los API de control y los NodePort internos. Si deja de informar, el panel bloquea las acciones administrativas cuando los datos caducan. Los enlaces de web-local funcionan por separado.

## Configurar los cinco enlaces de nginx

En una estación administrativa con kubectl y acceso al repositorio entra en kubernetes/continuidad. Crea primero el espacio de nombres. El manifiesto completo añade el perfil de seguridad restricted y el DaemonSet.

~~~
cd kubernetes/continuidad
kubectl create namespace continuidad --dry-run=client -o yaml | kubectl apply -f -
kubectl -n continuidad create configmap web-code \
  --from-file=nginx.conf --from-file=relay.py \
  --dry-run=client -o yaml | kubectl apply -f -
~~~

### Secret web-auth

Prepara una carpeta privada fuera del repositorio con cinco archivos sin salto de línea. Cada archivo contiene una clave única y se llama exactamente igual que el objeto Node. Asocia la huella calculada a partir de sus bytes con el nombre abreviado que espera Render.

|Nombre de archivo|Identificador en nodos.json|
|---|---|
|huallpa.sytes.net|huallpa|
|vilca.sytes.net|vilca|
|bedoya.sytes.net|bedoya|
|debian-ivan|debian-ivan|
|debian-shadu|debian-shadu|

~~~
kubectl -n continuidad create secret generic web-auth \
  --from-file=/ruta/privada/solo-cinco-claves/ \
  --dry-run=client -o yaml | kubectl apply --server-side -f -
~~~

El directorio debe contener exclusivamente los cinco archivos. Evita enviar la salida intermedia del Secret a registros, grabaciones o capturas. Comprueba los nombres contra la salida real de kubectl.

## Desplegar web-local en los cinco nodos

Una vez preparados web-code y web-auth, aplica el manifiesto desde kubernetes/continuidad. Habilita solo los equipos previstos. La etiqueta adicional permite controlar la pertenencia a la aplicación sin retirar nodos del clúster.

~~~
kubectl apply --server-side -f daemonset.yaml
kubectl label nodes huallpa.sytes.net vilca.sytes.net bedoya.sytes.net \
  debian-ivan debian-shadu upt-web=enabled --overwrite
kubectl -n continuidad rollout status ds/web-local
kubectl -n continuidad get pods -o wide
~~~

### Lectura del resultado

El DaemonSet debe mostrar cinco pods deseados, actuales y listos. En la lista de pods cada fila indica 2/2 porque el pod contiene nginx y relay. Eso representa una sola instancia web con su proceso de comunicación.

La tolerancia control-plane permite que este DaemonSet se ejecute en los tres controladores. El selector upt-web=enabled evita instalar la carga en nodos adicionales sin autorización explícita.

### Prueba externa

~~~
curl -i --max-time 15 https://upt-k0s-control.onrender.com/web
~~~

Busca HTTP 200, la cabecera X-UPT-Node y el identificador de la respuesta. En una instalación distinta usa su propio dominio. Consulta también el panel, ya que un pod en Running puede tener problemas de autenticación al conectar con Render.

[Archivos del DaemonSet](https://github.com/IvanQuispeHuallpa/so2-proyecto-kubernetes/tree/main/kubernetes/continuidad)

## Observabilidad y diagnóstico por capas

El navegador solicita datos del panel aproximadamente cada tres segundos. El agente de vilca espera cuatro segundos entre ciclos de medición, además del tiempo que consumen las consultas. Una actualización del navegador puede mostrar la misma muestra dos veces.

|Señal|Origen|Qué indica|
|---|---|---|
|Ready|Estado del objeto Node|Preparación notificada por kubelet.|
|API listo|Solicitud /readyz|Preparación del API consultado.|
|Disponible|Deployment|Réplicas disponibles según Kubernetes.|
|En servicio|Render|Sondeo reciente y ruta habilitada.|
|HTTP 200|Cliente externo|Respuesta satisfactoria de esa solicitud.|

### Registro local

Consulta las líneas recientes del agente cuando el panel indique datos antiguos. Los registros de relay permiten distinguir fallos de autenticación y problemas de conexión. Comprueba la hora del host si el servicio rechaza marcas de tiempo.

~~~
journalctl -u upt-agent --since "10 minutes ago" --no-pager
k0s kubectl -n continuidad get events --sort-by=.metadata.creationTimestamp
k0s kubectl -n prod describe deployment web
~~~

### Ejemplo de diagnóstico

Si los cinco pods están listos pero el panel solo reconoce cuatro enlaces, identifica el nodo ausente y consulta su relay. La preparación local de nginx no comprueba por sí sola la salida HTTPS ni la validez de su credencial.

## Interpretación del panel de Render

![Figura 7. El indicador de disponibilidad de una capa no acredita la salud de las otras.](diagramas/informe/fig10-rutas.png)

Figura 7. El indicador de disponibilidad de una capa no acredita la salud de las otras. [Archivo de draw.io](diagramas/informe/fig10-rutas.drawio)

### Cuatro indicadores administrativos

API listos cuenta respuestas satisfactorias de /readyz. API por HAProxy evalúa el acceso por la dirección privada del balanceador. Réplicas disponibles compara la disponibilidad con la cantidad deseada en prod/web. Entradas HTTP 200 prueba dos rutas internas por NodePort.

### La sección de continuidad

El contador superior representa los enlaces que Render puede elegir. El texto Fuera de ruta indica una exclusión intencional. Sin enlace significa que faltan datos recientes o que nginx no respondió al sondeo. El número de respuestas se reinicia si Render vuelve a arrancar.

[Panel de operación](https://so2-proyecto-kubernetes.onrender.com/)

## Demostración con un solo destino

![Figura 8. El filtro temporal afecta a los visitantes de la página de prueba durante un máximo previsto de 30 segundos.](diagramas/informe/fig09-acceso-usuario.png)

Figura 8. El filtro temporal afecta a los visitantes de la página de prueba durante un máximo previsto de 30 segundos. [Archivo de draw.io](diagramas/informe/fig09-acceso-usuario.drawio)

1. Abre Continuidad web y comprueba 5/5. Selecciona el nodo que debe responder y pulsa Aislar 4 rutas. Confirma el cambio solo si es adecuado modificar la ruta para todos los visitantes.

2. Pulsa Probar HTTP. Comprueba el código 200 y que el origen coincida con el destino elegido. Abre /web en otra pestaña para mostrar una respuesta con su identificador.

3. Pulsa Restaurar rutas o espera a que termine el periodo de selección. Comprueba que vuelven las cinco rutas y repite con otro destino.

Este procedimiento mantiene los pods encendidos. El ensayo documentado en el CSV retiró realmente los otros cuatro pods de continuidad de forma temporal.

[Abrir el panel](https://so2-proyecto-kubernetes.onrender.com/)

## Cambiar la cantidad de réplicas

Anota la cantidad de réplicas del Deployment antes del ejercicio. Si ya está en cuatro, selecciona tres y pulsa Aplicar réplicas. Confirma la operación y espera hasta ver 3/3. Después vuelve a cuatro. Si partiste de dos, aumenta primero a tres y regresa a dos.

### Observación desde huallpa

En una segunda ventana SSH puedes observar la creación y terminación de pods. El comando siguiente actualiza la lista cada dos segundos. Sal con Ctrl+C. La salida del comando no modifica el sistema.

~~~
watch -n 2 'k0s kubectl -n prod get pods -o wide'
~~~

### Qué debes observar

Una réplica puede aparecer en Pending mientras Kubernetes elige un nodo, pasar a ContainerCreating y después a Running. Revisa READY para confirmar que el contenedor acepta solicitudes. Las cifras del panel pueden tardar unos segundos en coincidir.

~~~
k0s kubectl -n prod get deployment web
k0s kubectl -n continuidad get daemonset web-local
~~~

El número de instancias de web-local se mantiene en cinco mientras los nodos y sus etiquetas sigan disponibles. El escalado del panel solo cambia prod/web. Los dos puntos de entrada HTTP comprobados tampoco aumentan al crear más réplicas.

### Si el botón aparece deshabilitado

Espera a que finalice la operación anterior y revisa la hora de la telemetría. No repitas la orden si aparece un resultado incierto. Consulta el Deployment para comprobar primero qué cambio aceptó el clúster.

## Prueba de pausa de un controlador

Esta prueba es distinta de Aislar 4 rutas. Pausar vilca solicita una intervención real en el proceso k0scontroller y solo debe usarse durante una ventana coordinada. No se apaga el sistema operativo del VPS.

### Antes de confirmar

Verifica que las tres API están listas, que HAProxy responde, que los dos trabajadores están Ready y que hay al menos dos réplicas disponibles. Asegura acceso administrativo alternativo y comprueba que ningún otro controlador está en mantenimiento.

### Durante el ejercicio

Selecciona Pausar vilca y revisa la confirmación. El agente programa un arranque local para unos 30 segundos después y comprueba el temporizador antes de solicitar la parada. El indicador puede bajar a 2/3. Comprueba por separado el acceso por HAProxy y la respuesta de /web.

El agente se ejecuta en el mismo VPS. Si se apaga la máquina, la telemetría administrativa puede quedar desactualizada. La sección de continuidad utiliza enlaces independientes. No uses los últimos valores guardados como prueba del estado actual.

### Recuperación

Espera a que las tres API vuelvan a estar listas. El bloqueo de nuevas operaciones dura aproximadamente 100 segundos desde la solicitud. Si vilca no vuelve, avisa al administrador. Desde vilca puede revisar y recuperar el servicio con las órdenes siguientes.

~~~
systemctl status k0scontroller
sudo systemctl start k0scontroller
sudo k0s kubectl get --raw=/readyz
~~~

El conjunto de quince mediciones de continuidad no incluye esta intervención.

## Mantenimiento de un trabajador

Antes de drenar un equipo, comprueba la ubicación de las réplicas, las solicitudes de memoria y el presupuesto de interrupciones. Valora el efecto sobre HAProxy si se interviene Ivan. Mantén una sesión de administración directa en un controlador durante el mantenimiento.

~~~
k0s kubectl -n prod get pdb web
k0s kubectl get pods -A -o wide --field-selector spec.nodeName=debian-shadu
k0s kubectl describe node debian-shadu
~~~

### Secuencia de intervención

Un cordon impide nuevas asignaciones ordinarias. Un drain solicita la expulsión de pods gestionados y respeta los presupuestos de interrupciones. Revisa primero el resultado en modo de prueba. Los directorios emptyDir pueden contener datos que se perderían al expulsar un pod.

~~~
k0s kubectl drain debian-shadu --ignore-daemonsets --dry-run=server
~~~

La opción ignore-daemonsets deja fuera del drenaje los procesos del DaemonSet. Por eso un drenaje ordinario no reproduce la prueba con un solo nginx local. En una intervención real, revisa los volúmenes antes de autorizar su descarte.

### Cierre

Después de recuperar el nodo habilita la programación si se había bloqueado. Verifica que los pods requeridos vuelven a estar disponibles y revisa en qué equipo quedaron alojados. La distribución puede cambiar después de un drenaje.

~~~
k0s kubectl uncordon debian-shadu
k0s kubectl -n prod get pods -o wide
k0s kubectl -n continuidad get pods -o wide
~~~

## Verificación de la infraestructura

![Figura 9. Cada grupo de comprobaciones usa un origen, una ruta y un criterio diferentes.](diagramas/informe/fig11-verificacion.png)

Figura 9. Cada grupo de comprobaciones usa un origen, una ruta y un criterio diferentes. [Archivo de draw.io](diagramas/informe/fig11-verificacion.drawio)

Tras la migración se probaron desde cada VPS las direcciones .21, .22, .23 y .24 del NodePort 30080. Las veinte consultas devolvieron 200. Los alias duplican puntos de acceso, por lo que se trata de cuatro direcciones en dos equipos.

En la prueba del panel se seleccionaron por separado los cinco destinos de /web. Se obtuvo una respuesta correcta en cada uno. Después de restaurar el reparto, cinco solicitudes sucesivas llegaron a cinco orígenes distintos.

Los 20 accesos internos, las cinco selecciones del panel y los 15 GET con un único pod son conjuntos independientes. Solo el último se usa para el análisis de tiempos.

## Método del ensayo con un único pod

![Figura 10. Las consultas se efectuaron con selección automática del destino después de estabilizar cada turno.](diagramas/informe/fig12-muestreo.png)

Figura 10. Las consultas se efectuaron con selección automática del destino después de estabilizar cada turno. [Archivo de draw.io](diagramas/informe/fig12-muestreo.drawio)

Se habilitó el siguiente servidor antes de retirar los otros cuatro mediante la etiqueta upt-web. Se comprobó que el espacio continuidad contenía un solo pod y que Render declaraba un único enlace disponible. No había un filtro de destino activo en el panel.

En cada turno se enviaron tres solicitudes GET externas. El registro contiene tiempo UTC, nodo previsto, cantidad de pods, código HTTP, origen real, duración en milisegundos e identificador. Se exigió coincidencia entre el nodo previsto y el servidor de la respuesta.

Al cerrar el quinto escenario se restituyó la etiqueta en los cinco equipos y se comprobó el reparto automático. Los demás servicios del clúster permanecieron activos.

## Reproducir el ensayo de un pod

Esta operación modifica la disponibilidad real de web-local y se reserva para un laboratorio coordinado. La demostración habitual debe usar el filtro temporal del panel. Antes del ensayo confirma que existen cinco pods disponibles y que puedes restaurar las etiquetas desde otra sesión de administración.

### Ejemplo con huallpa como único origen

Desde un controlador comprueba que el panel esté en Distribución automática. Las siguientes órdenes retiran solo la etiqueta de continuidad de los otros cuatro nodos. El DaemonSet elimina los pods que dejan de coincidir.

~~~
k0s kubectl label nodes vilca.sytes.net bedoya.sytes.net \
  debian-ivan debian-shadu upt-web-
k0s kubectl -n continuidad get pods -o wide
~~~

Cuando solo permanezca el pod de huallpa y Render detecte solo ese enlace, realiza tres consultas externas. Registra cabecera, identificador, duración y hora. Si no queda una instancia saludable, restaura las etiquetas inmediatamente.

~~~
curl -i -w 'Duración (s) %{time_total}' https://upt-k0s-control.onrender.com/web
~~~

### Restauración obligatoria

~~~
k0s kubectl label nodes huallpa.sytes.net vilca.sytes.net bedoya.sytes.net \
  debian-ivan debian-shadu upt-web=enabled --overwrite
k0s kubectl -n continuidad rollout status ds/web-local
~~~

Para un nuevo turno confirma antes la disponibilidad del siguiente origen. El ensayo registrado tuvo un temporizador adicional de recuperación de las etiquetas y una restauración al salir. Mantén un mecanismo equivalente antes de intervenir.

## Resultados de los cinco escenarios

![Figura 11. Tiempo de extremo a extremo en milisegundos, desde el cliente que ejecutó el ensayo.](diagramas/informe/fig07-resultados-pruebas.png)

Figura 11. Tiempo de extremo a extremo en milisegundos, desde el cliente que ejecutó el ensayo. [Archivo de draw.io](diagramas/informe/fig07-resultados-pruebas.drawio)

Las 15 solicitudes devolvieron HTTP 200. Cada una produjo un identificador distinto y coincidió con el único origen habilitado. La duración media fue 403 ms y la mediana 388 ms. El mínimo fue 345 ms en bedoya y el máximo 469 ms en debian-ivan.

El ensayo se realizó el 11 de diciembre de 2026 entre las 22:48:33 y las 22:50:05 de Lima. El CSV usa UTC y por ello muestra el día 12. Los intervalos entre turnos incluyen la preparación de cada instancia.

Las mediciones se iniciaron después de cada transición. No cuantifican solicitudes perdidas durante un apagado ni permiten prometer un porcentaje anual de disponibilidad.

[Descargar las 15 mediciones y sus identificadores](https://ivanquispehuallpa.github.io/so2-proyecto-kubernetes/pruebas-continuidad.csv)

## Análisis de las mediciones

|Único origen|GET 1|GET 2|GET 3|Media (ms)|
|---|---|---|---|---|
|huallpa|381|373|359|371,0|
|vilca|388|365|373|375,3|
|bedoya|384|461|345|396,7|
|debian-ivan|432|469|403|434,7|
|debian-shadu|437|461|414|437,3|

Cada columna GET muestra la duración en milisegundos de una petición completa. La media global es la suma de los quince valores, 6045 ms, dividida entre 15. La mediana corresponde al octavo tiempo ordenado. Si se retira el valor máximo, la media pasa a 398,3 ms.

### Qué explica la dispersión

El mayor recorrido entre mínimo y máximo se observó en bedoya, con 116 ms de diferencia en tres intentos. Los dos nuevos trabajadores tuvieron medias superiores a 430 ms. El orden fijo de los turnos, las rutas de Internet y la disponibilidad del enlace saliente pueden influir en la medición. Tres muestras por destino no bastan para atribuir la diferencia al proveedor, la memoria o la CPU.

### Revisión de integridad

El archivo de resultados conserva el nombre esperado y el devuelto en campos distintos. Para reproducir el recuento, verifica que coincidan en cada fila, que HTTP tenga valor 200 y que no haya identificadores repetidos. Un HTTP 200 aislado no identifica al servidor.

[Archivo de resultados en CSV](https://ivanquispehuallpa.github.io/so2-proyecto-kubernetes/pruebas-continuidad.csv)

## Alcance y límites de la disponibilidad

|Escenario|Evidencia o expectativa|
|---|---|
|Solo un pod de continuidad|Ensayado en los cinco VPS, con tres respuestas correctas por origen.|
|Cuatro rutas excluidas|Ensayado desde Render. El tráfico se dirigió al destino seleccionado.|
|Un controlador detenido|Los ensayos históricos conservaron el acceso al API. La topología de trabajadores cambió después.|
|Pérdida completa de vilca|Se pierde su agente de gestión. Los demás enlaces de continuidad se comunican directamente con Render.|
|Pérdida de Ivan|Se pierde el HAProxy de entrada aunque otros API sigan preparados.|
|Cuatro VPS apagados|Sin ensayo físico. La continuidad requiere una instancia en ejecución, DNS, salida a Internet y Render.|

### Condiciones para sostener el servicio

Un pod de nginx que ya está iniciado puede atender solicitudes sin que Kubernetes escriba en etcd para cada visita. Si el pod necesita ser recreado mientras se ha perdido la mayoría, la recuperación deja de estar garantizada. Tampoco se ensayó una avería compartida de la región o del servicio de Render.

### Siguiente validación

Para medir la interrupción real se necesita una sonda continua desde fuera del clúster, un plan de recuperación independiente y un registro que incluya las transiciones. Conviene distinguir el tiempo de detección del tiempo de restauración.

## Respaldo y recuperación del estado

La configuración recuperable se distribuye entre Kubernetes, los sistemas operativos y Render. Una copia del almacén de Kubernetes resulta insuficiente para reconstruir por sí sola las direcciones de WireGuard o los servicios externos.

|Activo|Qué preservar|Cómo comprobarlo|
|---|---|---|
|Estado de Kubernetes|Respaldo de k0s y versión de restauración|Inspección en un entorno separado.|
|Red|Configuración privada, pares y rutas|Revisar las cuatro asociaciones por nodo.|
|Servicio web|Manifiestos y versiones de imágenes|Cinco pods de web-local y respuesta de /web.|
|Render|Código, dominios y verificadores|Ingreso de operador y cinco enlaces distintos.|
|Claves|Custodia cifrada fuera de Git|Comprobar huellas sin revelar los valores.|

### Antes de una intervención

Revisa el espacio disponible y el procedimiento de recuperación de la versión instalada. Protege la copia, ya que puede contener secretos del clúster. Un respaldo creado en el mismo VPS requiere una segunda copia protegida e independiente del host.

~~~
k0s backup --help
k0s restore --help
~~~

### Criterio de recuperación

En una restauración aislada verifica los recursos, las etiquetas y los permisos antes de conectarla a servicios compartidos. No reutilices las credenciales de producción en una réplica de prueba. El ensayo histórico en un directorio alternativo se conserva en la bitácora anterior.

[Registro previo a la migración](https://github.com/IvanQuispeHuallpa/so2-proyecto-kubernetes/blob/ce70384/docs/evidencias.md)

## Recuperación y cierre de incidentes

![Figura 12. Elegir la acción a partir del componente afectado reduce intervenciones innecesarias.](diagramas/informe/fig08-respaldo-restauracion.png)

Figura 12. Elegir la acción a partir del componente afectado reduce intervenciones innecesarias. [Archivo de draw.io](diagramas/informe/fig08-respaldo-restauracion.drawio)

Si /web pierde una ruta, comprueba primero el filtro del panel y el estado del pod. Si el nodo está disponible, revisa los registros de relay y la conectividad HTTPS. No reinicies el plano de control para resolver una simple exclusión de ruta.

Si dos controladores quedan indisponibles, suspende los cambios y recupera la mayoría antes de escalar. Conserva los datos de etcd y evita reinicializar miembros sin una estrategia de restauración validada.

Al finalizar registra la hora del primer fallo y la recuperación, el origen que respondió, el estado de los cinco nodos y el número de réplicas. Comprueba la respuesta pública además de la lectura del panel.

## Validación final y diagnóstico

|Síntoma|Comprobación inicial|Respuesta|
|---|---|---|
|Faltan nodos|get nodes y estado de k0s|Revisar identidad, perfil y dirección wg0.|
|Faltan pods web-local|Etiqueta y eventos del DaemonSet|Comparar nodos deseados con los habilitados.|
|Pod 2/2 sin enlace|Registros del proceso relay|Validar DNS, HTTPS y huella del nodo.|
|HTTP 503 en /web|Enlaces disponibles y filtro|Restaurar rutas y comprobar respuesta local.|
|Panel sin telemetría|Marca de tiempo y upt-agent|Comprobar vilca y el acceso por HAProxy.|
|Métricas incompletas|IP del pod metrics-server|Revisar el retorno y el acceso privado a kubelet.|

### Comandos de lectura desde un controlador

~~~
k0s kubectl -n continuidad get ds web-local
k0s kubectl -n continuidad get pods -o wide
k0s kubectl -n continuidad logs -l app=web-local -c relay --tail=5 --prefix
k0s kubectl -n prod get pods -o wide
k0s kubectl -n kube-system get ds
k0s kubectl top nodes
~~~

Al terminar exige cinco nodos Ready, cinco enlaces de continuidad disponibles, tres API preparados y la cantidad esperada de réplicas de prod/web. Si una comprobación falla, conserva la hora y el origen del fallo antes de intervenir.

## Conclusiones

Los cinco servidores pudieron atender de forma individual la página web de continuidad. El balanceador de Render eligió el único enlace disponible en cada turno y el cliente obtuvo quince respuestas correctas. Al recuperar la configuración se observaron cinco pods listos y tráfico repartido entre los cinco nombres.

### Implicaciones para el diseño

La decisión de mantener un Deployment escalable y un DaemonSet por nodo resuelve dos necesidades distintas. El primero permite cambiar la capacidad en los trabajadores. El segundo conserva una instancia local en cada VPS para servir una página sencilla sin consultar al API en cada visita.

El coste de esa independencia es mantener un proceso adicional por servidor y depender del servicio externo. Un incidente en Render o en la salida a Internet puede hacer inaccesible la página mientras las instancias nginx continúan activas.

### Límite de la conclusión

La evidencia respalda la atención individual de una página sin estado una vez estabilizada la ruta. Para sostener una afirmación sobre el apagado simultáneo de cuatro VPS falta ensayar la pérdida real de esas máquinas, incluida la falta de mayoría de etcd y la posible desaparición de DNS, balanceadores y agentes.

### Validación posterior

Se recomienda definir una ventana de intervención, configurar acceso de recuperación fuera de la malla y emitir peticiones continuas antes, durante y después del evento. Registrar el último éxito, el primer error y la recuperación sostenida permitiría estimar la interrupción percibida por el cliente.

[Consultar datos y documentos del proyecto](https://ivanquispehuallpa.github.io/so2-proyecto-kubernetes/)

## Glosario para interpretar el laboratorio

|Término|Uso en este proyecto|
|---|---|
|Node|Objeto de Kubernetes asociado a una máquina que registra kubelet.|
|Controlador|Servidor que mantiene el API, etcd y otros componentes de gestión.|
|Worker|Nodo dedicado a las cargas de aplicación, además de los servicios del sistema.|
|Pod|Unidad de ejecución. En web-local agrupa nginx y relay.|
|Deployment|Objeto que gestiona la cantidad de réplicas deseadas y las actualizaciones de prod/web.|
|DaemonSet|Objeto que asigna una instancia a cada nodo que cumple sus condiciones.|
|Quórum|Mayoría necesaria para confirmar cambios en etcd. En el laboratorio son dos miembros.|
|NodePort|Puerto de acceso al Service de Kubernetes que utiliza la ruta interna.|
|Alias|Dirección adicional de una interfaz. No es otro servidor.|
|Endpoint|Destino concreto de una consulta o una conexión.|
|Relay|Proceso del pod que transporta una solicitud de Render al nginx local y devuelve la respuesta.|
|Identificador|Valor nuevo generado por Render para relacionar una solicitud con la respuesta recibida.|
|Estado estable|Intervalo posterior a la preparación del destino en el que se efectuaron las tres consultas de cada turno.|
|Conmutación|Cambio de destino al perder una ruta disponible. Su duración no se deduce del tiempo de un GET estable.|

## Referencias y material reproducible

### Artículos consultados

[\[1\] H. Aqasizade, E. Ataie y M. Bastam. Kubernetes in Action: Exploring the Performance of Kubernetes Distributions in the Cloud.](https://ivanquispehuallpa.github.io/so2-proyecto-kubernetes/referencias/Referencias%20-%20Arturo/07%20-%20Kubernetes%20in%20Action%20-%20Exploring%20the%20Performance%20of%20Kubernetes%20Distributions%20in%20the%20Cloud.pdf)

[\[2\] H. Koziolek y N. Eskandani. Lightweight Kubernetes Distributions: A Performance Comparison of MicroK8s, k3s, k0s, and Microshift.](https://ivanquispehuallpa.github.io/so2-proyecto-kubernetes/referencias/Referencias%20-%20Luis/04%20-%20Lightweight%20Kubernetes%20Distributions%20-%20MicroK8s%2C%20k3s%2C%20k0s%20and%20Microshift.pdf)

[\[3\] L. Abdollahi Vayghan, M. A. Saied, M. Toeroe y F. Khendek. A Kubernetes Controller for Managing the Availability of Elastic Microservice Based Stateful Applications.](https://ivanquispehuallpa.github.io/so2-proyecto-kubernetes/referencias/Referencias%20-%20Ivan/01%20-%20A%20Kubernetes%20Controller%20for%20Availability%20of%20Stateful%20Microservices.pdf)

### Archivos del proyecto

[Portal de entrega y biblioteca de 80 artículos](https://ivanquispehuallpa.github.io/so2-proyecto-kubernetes/)

[Datos originales del ensayo de continuidad](https://ivanquispehuallpa.github.io/so2-proyecto-kubernetes/pruebas-continuidad.csv)

[Configuración del clúster k0sctl](https://github.com/IvanQuispeHuallpa/so2-proyecto-kubernetes/blob/main/kubernetes/k0sctl.yaml)

[DaemonSet, configuración de nginx y proceso de enlace](https://github.com/IvanQuispeHuallpa/so2-proyecto-kubernetes/tree/main/kubernetes/continuidad)

[Lógica de selección de las solicitudes](https://github.com/IvanQuispeHuallpa/so2-proyecto-kubernetes/blob/main/operacion/continuidad.cjs)

[Guía de implementación del proyecto](https://github.com/IvanQuispeHuallpa/so2-proyecto-kubernetes/blob/main/docs/guia-implementacion.md)

[Registro de verificaciones de la arquitectura actual](https://github.com/IvanQuispeHuallpa/so2-proyecto-kubernetes/blob/main/docs/evidencias.md)

### Servicios

[Panel de administración y demostración](https://so2-proyecto-kubernetes.onrender.com/)

[Página de continuidad para consultas externas](https://upt-k0s-control.onrender.com/web)


## WordPress en 6 VPS

![WordPress en 6 VPS](diagramas/informe/fig13-rutas-wordpress.png)

[Editar en draw.io](diagramas/informe/fig13-rutas-wordpress.drawio)

De las 6 VPS, cinco forman el clúster k0s y ejecutan una réplica de WordPress cada una. Cortez2 aloja el balanceador secundario y una réplica de MariaDB fuera del clúster.

Huallpa, Vilca y Bedoya integran el plano de control y necesitan dos votos para mantener el quórum de etcd. Los trabajadores son debian-ivan y debian-shadu. El Deployment separa los cinco pods mediante antiafinidad y permite ejecutarlos en los controladores.

En https://huallpa.sytes.net/wordpress/ Apache termina HTTPS en Huallpa. Usa wordpress-local para el pod local y el NodePort 30181 por WireGuard para los otros cuatro. La raíz del dominio redirige a Roundcube.

Cortez2 recibe HTTPS y distribuye las lecturas a través de Vilca hacia los cuatro nodos distintos de Huallpa. Si falla la conexión a MariaDB en Huallpa, WordPress usa wp-db-proxy en Vilca para leer la réplica asíncrona de MariaDB 11.8 en Cortez2. Se suspenden las escrituras.

El túnel wp-ha enlaza Cortez2 con Huallpa y Vilca. HAProxy en Vilca conecta wp-db-proxy con la réplica externa. El estado de etcd y la replicación de MariaDB se supervisan por separado.

## Pruebas de continuidad de WordPress

![Pruebas de continuidad de WordPress](diagramas/informe/fig14-ensayos-wordpress.png)

[Editar en draw.io](diagramas/informe/fig14-ensayos-wordpress.drawio)

El 12 de diciembre de 2026 se retiró el pod de WordPress de debian-ivan. Las otras cuatro VPS atendieron 10 de 10 solicitudes externas con HTTP 200. La imagen estática también respondió 200. Al reponer el pod quedaron cinco réplicas listas.

Una primera prueba durante el despliegue devolvió un 502. Se añadieron comprobaciones de salud en Apache y se excluyó Huallpa del balanceador secundario.

Se detuvo solo MariaDB en Huallpa. Con curl --resolve se dirigió el mismo dominio a Cortez2 desde el cliente. Las 5 de 5 lecturas HTTPS devolvieron HTTP 200, la entrada «Kubernetes en 5 nodos» y X-WordPress-DB con valor respaldo. El logotipo respondió 200 por separado.

X-WordPress-Node identificó, en orden, a Bedoya, Ivan, Shadu, Vilca y Bedoya. Tras reiniciar la primaria se verificaron cinco pods listos, ambos hilos de replicación activos y un retraso de 0 s en ese instante.

Quedan pendientes la conmutación automática en No-IP y la prueba con Huallpa apagada. El respaldo depende de Vilca, puede tener retraso y las subidas locales no se comparten. El ensayo de nginx (15/15) se midió por separado.
