# Alta disponibilidad con Kubernetes

De las 6 VPS, cinco forman el clúster k0s y ejecutan una réplica de WordPress cada una. Cortez2 aloja el balanceador secundario y una réplica de MariaDB fuera del clúster. [Ver pruebas de WordPress](#pruebas-de-continuidad-de-wordpress)

Manual de despliegue · Sistemas Operativos II · Universidad Privada de Tacna

Arturo Sebastián Cutipa Flores · Carlos Raúl Jimenez Laura · Milagros Shadu Ludeña Bedoya · Cortez Apaza Sebastian Alejandro · Vilca Barrientos Luis Fernando · Quispe Huallpa Ivan

[Portal de entrega](https://ivanquispehuallpa.github.io/so2-proyecto-kubernetes/)

## 1. Orden de implementación

![Figura 1. La secuencia permite separar fallos de red, de administración y de publicación.](diagramas/informe/fig06-secuencia-implementacion.png)

Figura 1. La secuencia permite separar fallos de red, de administración y de publicación. [Archivo de draw.io](diagramas/informe/fig06-secuencia-implementacion.drawio)

La instalación parte de cinco máquinas Debian con acceso administrativo, hora sincronizada y salida HTTPS. Se prepara la malla y se comprueba cada par antes de construir el clúster. Las direcciones privadas se mantienen estables durante la instalación.

El servicio web de continuidad se despliega después de confirmar el estado de los cinco nodos. Su configuración necesita las claves individuales de los enlaces, el servicio de Render y la URL que utilizará el proceso relay. En una instalación independiente se deben sustituir las direcciones del laboratorio.

[Consultar los archivos de continuidad](https://github.com/IvanQuispeHuallpa/so2-proyecto-kubernetes/tree/main/kubernetes/continuidad)

## 2. Inventario de los cinco nodos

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

## 3. Preparación de los servidores Debian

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

## 4. Malla privada y rutas de pods

![Figura 2. Las direcciones de nodo, los alias de acceso y las subredes de pods cumplen funciones distintas.](diagramas/informe/fig02-malla-wireguard.png)

Figura 2. Las direcciones de nodo, los alias de acceso y las subredes de pods cumplen funciones distintas. [Archivo de draw.io](diagramas/informe/fig02-malla-wireguard.drawio)

Cada nodo tiene cuatro pares WireGuard. El conjunto forma diez pares únicos y veinte sentidos de comunicación. La dirección .21 sigue siendo la entrada administrativa de HAProxy en Ivan. La dirección .22 es un alias de Shadu. Las IP que devuelve kubectl para esos nodos son .23 y .24.

### Qué ocurre al reemplazar un nodo

La subred de pods pertenece al nodo registrado. Si se vuelve a crear, hay que consultar su nuevo podCIDR, revisar AllowedIPs en cada par y comprobar las rutas de retorno. Una prueba entre direcciones wg0 puede funcionar aunque falte una ruta de pods.

~~~
k0s kubectl get nodes -o custom-columns=NODE:.metadata.name,CIDR:.spec.podCIDR
~~~

## 5. Configurar WireGuard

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

## 6. Verificar las rutas y el retorno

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

## 7. Construir el clúster con k0s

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

## 8. Transición de controladores dedicados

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

## 9. Sustitución de los trabajadores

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

## 10. HAProxy en debian-ivan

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

## 11. Publicar la aplicación escalable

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

## 12. Preparar los servicios de Render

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

## 13. Instalar el agente de administración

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

## 14. Configurar los cinco enlaces de nginx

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

## 15. Desplegar web-local en los cinco nodos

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

## 16. Recorrido de una solicitud externa

![Figura 3. La instancia receptora devuelve el identificador generado para esa petición concreta.](diagramas/informe/fig04-red-pods.png)

Figura 3. La instancia receptora devuelve el identificador generado para esa petición concreta. [Archivo de draw.io](diagramas/informe/fig04-red-pods.drawio)

### Del navegador al contenedor

El cliente consulta /web. Render elige un enlace que haya informado de una instancia sana. El proceso relay del pod recibe el identificador, realiza una consulta local en 127.0.0.1:8080 y devuelve la respuesta al servicio de Render. El contenido permite identificar el nodo mediante la cabecera X-UPT-Node y el texto de la página.

### Si un enlace no responde

Render intenta otro destino dentro de su plazo de espera. Cuando no obtiene una respuesta válida puede devolver HTTP 503. El navegador puede mostrar esa incidencia aunque el API de Kubernetes esté operativo.

[Consultar ahora /web](https://upt-k0s-control.onrender.com/web)

## 17. Validación final y diagnóstico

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

## 18. Verificación de la infraestructura

![Figura 4. Cada grupo de comprobaciones usa un origen, una ruta y un criterio diferentes.](diagramas/informe/fig11-verificacion.png)

Figura 4. Cada grupo de comprobaciones usa un origen, una ruta y un criterio diferentes. [Archivo de draw.io](diagramas/informe/fig11-verificacion.drawio)

Tras la migración se probaron desde cada VPS las direcciones .21, .22, .23 y .24 del NodePort 30080. Las veinte consultas devolvieron 200. Los alias duplican puntos de acceso, por lo que se trata de cuatro direcciones en dos equipos.

En la prueba del panel se seleccionaron por separado los cinco destinos de /web. Se obtuvo una respuesta correcta en cada uno. Después de restaurar el reparto, cinco solicitudes sucesivas llegaron a cinco orígenes distintos.

Los 20 accesos internos, las cinco selecciones del panel y los 15 GET con un único pod son conjuntos independientes. Solo el último se usa para el análisis de tiempos.

## 19. Reproducir el ensayo de un pod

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

## 20. Resultados de los cinco escenarios

![Figura 5. Tiempo de extremo a extremo en milisegundos, desde el cliente que ejecutó el ensayo.](diagramas/informe/fig07-resultados-pruebas.png)

Figura 5. Tiempo de extremo a extremo en milisegundos, desde el cliente que ejecutó el ensayo. [Archivo de draw.io](diagramas/informe/fig07-resultados-pruebas.drawio)

Las 15 solicitudes devolvieron HTTP 200. Cada una produjo un identificador distinto y coincidió con el único origen habilitado. La duración media fue 403 ms y la mediana 388 ms. El mínimo fue 345 ms en bedoya y el máximo 469 ms en debian-ivan.

El ensayo se realizó el 11 de diciembre de 2026 entre las 22:48:33 y las 22:50:05 de Lima. El CSV usa UTC y por ello muestra el día 12. Los intervalos entre turnos incluyen la preparación de cada instancia.

Las mediciones se iniciaron después de cada transición. No cuantifican solicitudes perdidas durante un apagado ni permiten prometer un porcentaje anual de disponibilidad.

[Descargar las 15 mediciones y sus identificadores](https://ivanquispehuallpa.github.io/so2-proyecto-kubernetes/pruebas-continuidad.csv)

## 21. Recuperación y cierre de incidentes

![Figura 6. Elegir la acción a partir del componente afectado reduce intervenciones innecesarias.](diagramas/informe/fig08-respaldo-restauracion.png)

Figura 6. Elegir la acción a partir del componente afectado reduce intervenciones innecesarias. [Archivo de draw.io](diagramas/informe/fig08-respaldo-restauracion.drawio)

Si /web pierde una ruta, comprueba primero el filtro del panel y el estado del pod. Si el nodo está disponible, revisa los registros de relay y la conectividad HTTPS. No reinicies el plano de control para resolver una simple exclusión de ruta.

Si dos controladores quedan indisponibles, suspende los cambios y recupera la mayoría antes de escalar. Conserva los datos de etcd y evita reinicializar miembros sin una estrategia de restauración validada.

Al finalizar registra la hora del primer fallo y la recuperación, el origen que respondió, el estado de los cinco nodos y el número de réplicas. Comprueba la respuesta pública además de la lectura del panel.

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

Antes de aplicar kubernetes/wordpress, configura los túneles, el reenvío en Vilca, Apache y la replicación. Sigue kubernetes/wordpress/README.md para crear los secretos. Reserva 100 mCPU y 192 MiB por nodo y verifica que el puerto 30181 esté libre.

## Pruebas de continuidad de WordPress

![Pruebas de continuidad de WordPress](diagramas/informe/fig14-ensayos-wordpress.png)

[Editar en draw.io](diagramas/informe/fig14-ensayos-wordpress.drawio)

El 12 de diciembre de 2026 se retiró el pod de WordPress de debian-ivan. Las otras cuatro VPS atendieron 10 de 10 solicitudes externas con HTTP 200. La imagen estática también respondió 200. Al reponer el pod quedaron cinco réplicas listas.

Una primera prueba durante el despliegue devolvió un 502. Se añadieron comprobaciones de salud en Apache y se excluyó Huallpa del balanceador secundario.

Se detuvo solo MariaDB en Huallpa. Con curl --resolve se dirigió el mismo dominio a Cortez2 desde el cliente. Las 5 de 5 lecturas HTTPS devolvieron HTTP 200, la entrada «Kubernetes en 5 nodos» y X-WordPress-DB con valor respaldo. El logotipo respondió 200 por separado.

X-WordPress-Node identificó, en orden, a Bedoya, Ivan, Shadu, Vilca y Bedoya. Tras reiniciar la primaria se verificaron cinco pods listos, ambos hilos de replicación activos y un retraso de 0 s en ese instante.

Quedan pendientes la conmutación automática en No-IP y la prueba con Huallpa apagada. El respaldo depende de Vilca, puede tener retraso y las subidas locales no se comparten. El ensayo de nginx (15/15) se midió por separado.
