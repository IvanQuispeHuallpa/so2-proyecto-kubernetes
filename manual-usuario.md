# Alta disponibilidad con Kubernetes

De las 6 VPS, cinco forman el clúster k0s y ejecutan una réplica de WordPress cada una. Cortez2 aloja el balanceador secundario y una réplica de MariaDB fuera del clúster. [Ver pruebas de WordPress](#pruebas-de-continuidad-de-wordpress)

Manual de usuario · Sistemas Operativos II · Universidad Privada de Tacna

Arturo Sebastián Cutipa Flores · Carlos Raúl Jimenez Laura · Milagros Shadu Ludeña Bedoya · Cortez Apaza Sebastian Alejandro · Vilca Barrientos Luis Fernando · Quispe Huallpa Ivan

[Portal de entrega](https://ivanquispehuallpa.github.io/so2-proyecto-kubernetes/)

## 1. Primer acceso y preparación

El panel muestra dos servicios. Para una demostración rápida, empieza por la página pública /web. No requiere iniciar sesión. La respuesta contiene una cadena de identificación, la palabra nginx y el nombre del nodo. Al recargar debe cambiar el identificador, aunque el servidor pueda repetirse.

[Abrir /web en el navegador](https://upt-k0s-control.onrender.com/web)

### Iniciar sesión

1. Abre el panel de la Universidad Privada de Tacna. Introduce la clave de operador en privado y pulsa Conectar. No compartas pantalla hasta que el campo se haya vaciado.

2. Espera a que el panel muestre una fecha reciente. Si Render está iniciando el servicio puede tardar en llegar la primera medición. La clave se conserva en memoria durante la sesión.

3. Comprueba el contador de Continuidad web. Para iniciar la prueba de un solo destino deben estar habilitadas las cinco rutas. En la sección de administración verifica las tres API y el acceso por HAProxy.

[Abrir el panel de Render](https://so2-proyecto-kubernetes.onrender.com/)

### Estado habitual al iniciar la exposición

|Lectura|Valor de referencia|
|---|---|
|Continuidad web|5/5 en distribución automática|
|API listos|3/3|
|API por HAProxy|Disponible|
|Réplicas disponibles|4/4 en la captura, varía con el escalado|
|Entradas HTTP 200|2/2 desde la malla privada|

El panel controla infraestructura real. Si la sesión ya muestra una prueba de otro operador, coordina su finalización antes de cambiar el destino.

[Sitio del proyecto](https://ivanquispehuallpa.github.io/so2-proyecto-kubernetes/)

## 2. Interpretación del panel de Render

![Figura 1. El indicador de disponibilidad de una capa no acredita la salud de las otras.](diagramas/informe/fig10-rutas.png)

Figura 1. El indicador de disponibilidad de una capa no acredita la salud de las otras. [Archivo de draw.io](diagramas/informe/fig10-rutas.drawio)

### Cuatro indicadores administrativos

API listos cuenta respuestas satisfactorias de /readyz. API por HAProxy evalúa el acceso por la dirección privada del balanceador. Réplicas disponibles compara la disponibilidad con la cantidad deseada en prod/web. Entradas HTTP 200 prueba dos rutas internas por NodePort.

### La sección de continuidad

El contador superior representa los enlaces que Render puede elegir. El texto Fuera de ruta indica una exclusión intencional. Sin enlace significa que faltan datos recientes o que nginx no respondió al sondeo. El número de respuestas se reinicia si Render vuelve a arrancar.

[Panel de operación](https://so2-proyecto-kubernetes.onrender.com/)

## 3. Dos servicios nginx con objetivos distintos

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

## 4. Demostración con un solo destino

![Figura 2. El filtro temporal afecta a los visitantes de la página de prueba durante un máximo previsto de 30 segundos.](diagramas/informe/fig09-acceso-usuario.png)

Figura 2. El filtro temporal afecta a los visitantes de la página de prueba durante un máximo previsto de 30 segundos. [Archivo de draw.io](diagramas/informe/fig09-acceso-usuario.drawio)

1. Abre Continuidad web y comprueba 5/5. Selecciona el nodo que debe responder y pulsa Aislar 4 rutas. Confirma el cambio solo si es adecuado modificar la ruta para todos los visitantes.

2. Pulsa Probar HTTP. Comprueba el código 200 y que el origen coincida con el destino elegido. Abre /web en otra pestaña para mostrar una respuesta con su identificador.

3. Pulsa Restaurar rutas o espera a que termine el periodo de selección. Comprueba que vuelven las cinco rutas y repite con otro destino.

Este procedimiento mantiene los pods encendidos. El ensayo documentado en el CSV retiró realmente los otros cuatro pods de continuidad de forma temporal.

[Abrir el panel](https://so2-proyecto-kubernetes.onrender.com/)

## 5. Cambiar la cantidad de réplicas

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

## 6. Prueba de pausa de un controlador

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

## 7. Resultados de los cinco escenarios

![Figura 3. Tiempo de extremo a extremo en milisegundos, desde el cliente que ejecutó el ensayo.](diagramas/informe/fig07-resultados-pruebas.png)

Figura 3. Tiempo de extremo a extremo en milisegundos, desde el cliente que ejecutó el ensayo. [Archivo de draw.io](diagramas/informe/fig07-resultados-pruebas.drawio)

Las 15 solicitudes devolvieron HTTP 200. Cada una produjo un identificador distinto y coincidió con el único origen habilitado. La duración media fue 403 ms y la mediana 388 ms. El mínimo fue 345 ms en bedoya y el máximo 469 ms en debian-ivan.

El ensayo se realizó el 11 de diciembre de 2026 entre las 22:48:33 y las 22:50:05 de Lima. El CSV usa UTC y por ello muestra el día 12. Los intervalos entre turnos incluyen la preparación de cada instancia.

Las mediciones se iniciaron después de cada transición. No cuantifican solicitudes perdidas durante un apagado ni permiten prometer un porcentaje anual de disponibilidad.

[Descargar las 15 mediciones y sus identificadores](https://ivanquispehuallpa.github.io/so2-proyecto-kubernetes/pruebas-continuidad.csv)

## 8. Validación final y diagnóstico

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

## 9. Cierre de la demostración

1. Pulsa Restaurar rutas y confirma el mensaje Distribución automática con cinco destinos. Prueba varias veces la página pública. El origen puede variar en función de las conexiones disponibles.

2. Devuelve el Deployment a la cantidad de réplicas que anotaste al inicio. Comprueba la disponibilidad de los dos NodePort y el estado de los controladores. Si hubo una pausa, espera la recuperación completa.

3. Descarga el registro de referencia desde Ensayo registrado. Los tiempos de ese archivo pertenecen a la prueba documentada. Para un nuevo experimento anota los tiempos de tu propia ejecución por separado.

4. Pulsa Cerrar sesión. Si trabajaste en una computadora compartida, cierra también la pestaña y evita guardar la clave en el navegador.

### Cómo reportar una incidencia

|Campo|Información útil|
|---|---|
|Momento|Fecha, hora, zona y última actualización visible.|
|Ruta|Panel, /web, API por HAProxy o NodePort.|
|Acción|Destino elegido, réplica solicitada o pausa iniciada.|
|Resultado|Código HTTP, nodo devuelto y mensaje del panel.|
|Recuperación|Acción que restableció el servicio y hora de cierre.|

Evita incluir cuentas SSH, claves, cookies o capturas del cuadro de acceso. La persona responsable debe poder distinguir entre un filtro activo, un enlace ausente y una caída del API.

[Descargar la evidencia en CSV](https://ivanquispehuallpa.github.io/so2-proyecto-kubernetes/pruebas-continuidad.csv)

[Biblioteca y manuales](https://ivanquispehuallpa.github.io/so2-proyecto-kubernetes/)


## WordPress en 6 VPS

![WordPress en 6 VPS](diagramas/informe/fig13-rutas-wordpress.png)

[Editar en draw.io](diagramas/informe/fig13-rutas-wordpress.drawio)

De las 6 VPS, cinco forman el clúster k0s y ejecutan una réplica de WordPress cada una. Cortez2 aloja el balanceador secundario y una réplica de MariaDB fuera del clúster.

Huallpa, Vilca y Bedoya integran el plano de control y necesitan dos votos para mantener el quórum de etcd. Los trabajadores son debian-ivan y debian-shadu. El Deployment separa los cinco pods mediante antiafinidad y permite ejecutarlos en los controladores.

En https://huallpa.sytes.net/wordpress/ Apache termina HTTPS en Huallpa. Usa wordpress-local para el pod local y el NodePort 30181 por WireGuard para los otros cuatro. La raíz del dominio redirige a Roundcube.

Cortez2 recibe HTTPS y distribuye las lecturas a través de Vilca hacia los cuatro nodos distintos de Huallpa. Si falla la conexión a MariaDB en Huallpa, WordPress usa wp-db-proxy en Vilca para leer la réplica asíncrona de MariaDB 11.8 en Cortez2. Se suspenden las escrituras.

Abre la dirección de WordPress y busca «Kubernetes en 5 nodos». En las herramientas del navegador abre Red, recarga la página y selecciona la solicitud del documento. Consulta X-WordPress-Node y X-WordPress-DB en las cabeceras de respuesta.

## Pruebas de continuidad de WordPress

![Pruebas de continuidad de WordPress](diagramas/informe/fig14-ensayos-wordpress.png)

[Editar en draw.io](diagramas/informe/fig14-ensayos-wordpress.drawio)

El 12 de diciembre de 2026 se retiró el pod de WordPress de debian-ivan. Las otras cuatro VPS atendieron 10 de 10 solicitudes externas con HTTP 200. La imagen estática también respondió 200. Al reponer el pod quedaron cinco réplicas listas.

Una primera prueba durante el despliegue devolvió un 502. Se añadieron comprobaciones de salud en Apache y se excluyó Huallpa del balanceador secundario.

Se detuvo solo MariaDB en Huallpa. Con curl --resolve se dirigió el mismo dominio a Cortez2 desde el cliente. Las 5 de 5 lecturas HTTPS devolvieron HTTP 200, la entrada «Kubernetes en 5 nodos» y X-WordPress-DB con valor respaldo. El logotipo respondió 200 por separado.

X-WordPress-Node identificó, en orden, a Bedoya, Ivan, Shadu, Vilca y Bedoya. Tras reiniciar la primaria se verificaron cinco pods listos, ambos hilos de replicación activos y un retraso de 0 s en ese instante.

Quedan pendientes la conmutación automática en No-IP y la prueba con Huallpa apagada. El respaldo depende de Vilca, puede tener retraso y las subidas locales no se comparten. El ensayo de nginx (15/15) se midió por separado.
