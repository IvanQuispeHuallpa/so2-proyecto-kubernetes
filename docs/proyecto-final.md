# Alta disponibilidad con Kubernetes

De las 6 VPS, cinco forman el clúster k0s y ejecutan una réplica de WordPress cada una. Cortez2 aloja el balanceador secundario y una réplica de MariaDB fuera del clúster. [Ver pruebas de WordPress](#pruebas-de-continuidad-de-wordpress)

Proyecto final · Sistemas Operativos II · Universidad Privada de Tacna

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

## Malla privada y rutas de pods

![Figura 2. Las direcciones de nodo, los alias de acceso y las subredes de pods cumplen funciones distintas.](diagramas/informe/fig02-malla-wireguard.png)

Figura 2. Las direcciones de nodo, los alias de acceso y las subredes de pods cumplen funciones distintas. [Archivo de draw.io](diagramas/informe/fig02-malla-wireguard.drawio)

Cada nodo tiene cuatro pares WireGuard. El conjunto forma diez pares únicos y veinte sentidos de comunicación. La dirección .21 sigue siendo la entrada administrativa de HAProxy en Ivan. La dirección .22 es un alias de Shadu. Las IP que devuelve kubectl para esos nodos son .23 y .24.

### Qué ocurre al reemplazar un nodo

La subred de pods pertenece al nodo registrado. Si se vuelve a crear, hay que consultar su nuevo podCIDR, revisar AllowedIPs en cada par y comprobar las rutas de retorno. Una prueba entre direcciones wg0 puede funcionar aunque falte una ruta de pods.

~~~
k0s kubectl get nodes -o custom-columns=NODE:.metadata.name,CIDR:.spec.podCIDR
~~~

## Quórum y disponibilidad del API

![Figura 3. Un API preparado, una entrada alcanzable y una mayoría de etcd son condiciones diferentes.](diagramas/informe/fig03-plano-control.png)

Figura 3. Un API preparado, una entrada alcanzable y una mayoría de etcd son condiciones diferentes. [Archivo de draw.io](diagramas/informe/fig03-plano-control.drawio)

El agente de vilca consulta /readyz directamente en cada controlador y por la dirección .21 de HAProxy. Una respuesta ok por el balanceador confirma que al menos una conexión alcanzó un API preparado. La lista de miembros de etcd refleja la configuración y puede incluir procesos temporalmente apagados.

### Tolerancia del plano de control

Dos de los tres miembros de etcd forman mayoría. Si se pierde uno, los otros dos pueden confirmar operaciones mientras mantengan comunicación. Con un solo miembro no se pueden confirmar cambios. Un nginx ya iniciado podría seguir atendiendo peticiones durante ese intervalo si conserva su conexión saliente.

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

## Interpretación del panel de Render

![Figura 5. El indicador de disponibilidad de una capa no acredita la salud de las otras.](diagramas/informe/fig10-rutas.png)

Figura 5. El indicador de disponibilidad de una capa no acredita la salud de las otras. [Archivo de draw.io](diagramas/informe/fig10-rutas.drawio)

### Cuatro indicadores administrativos

API listos cuenta respuestas satisfactorias de /readyz. API por HAProxy evalúa el acceso por la dirección privada del balanceador. Réplicas disponibles compara la disponibilidad con la cantidad deseada en prod/web. Entradas HTTP 200 prueba dos rutas internas por NodePort.

### La sección de continuidad

El contador superior representa los enlaces que Render puede elegir. El texto Fuera de ruta indica una exclusión intencional. Sin enlace significa que faltan datos recientes o que nginx no respondió al sondeo. El número de respuestas se reinicia si Render vuelve a arrancar.

[Panel de operación](https://so2-proyecto-kubernetes.onrender.com/)

## Relación con los artículos de referencia

La selección tomó tres publicaciones de la biblioteca de 80 artículos. El criterio fue su relación directa con la elección de la distribución, las variables de rendimiento y el límite de las aplicaciones sin estado. La selección es temática.

### Configuración del entorno

Aqasizade, Ataie y Bastam [1] comparan varias distribuciones, incluidos k0s y K3s, y estudian el efecto del entorno de ejecución. En el proyecto se mantuvo la distribución instalada y se registró la diferencia de CPU y memoria entre los dos grupos de nodos. Para afirmar una ventaja de k0s haría falta repetir el ensayo con otras distribuciones y recursos equivalentes.

### Métricas separadas

Koziolek y Eskandani [2] muestran que los resultados bajo carga varían entre el control y el procesamiento de datos. El proyecto separa la capacidad de atender /web de la administración por HAProxy. Un indicador de preparación no equivale a una medida de operaciones por segundo.

### Aplicaciones con estado

Abdollahi Vayghan y colaboradores [3] abordan la continuidad de servicios con estado. En esta prueba nginx produce una respuesta independiente para cada petición. La siguiente etapa para una aplicación con datos sería verificar la persistencia, el orden y la ausencia de duplicados tras una recuperación.

La lectura conjunta permite fijar el alcance del resultado. Se verificó la distribución de una página entre nodos heterogéneos. No se midieron escrituras transaccionales ni trabajo concurrente a gran escala.

## Método del ensayo con un único pod

![Figura 6. Las consultas se efectuaron con selección automática del destino después de estabilizar cada turno.](diagramas/informe/fig12-muestreo.png)

Figura 6. Las consultas se efectuaron con selección automática del destino después de estabilizar cada turno. [Archivo de draw.io](diagramas/informe/fig12-muestreo.drawio)

Se habilitó el siguiente servidor antes de retirar los otros cuatro mediante la etiqueta upt-web. Se comprobó que el espacio continuidad contenía un solo pod y que Render declaraba un único enlace disponible. No había un filtro de destino activo en el panel.

En cada turno se enviaron tres solicitudes GET externas. El registro contiene tiempo UTC, nodo previsto, cantidad de pods, código HTTP, origen real, duración en milisegundos e identificador. Se exigió coincidencia entre el nodo previsto y el servidor de la respuesta.

Al cerrar el quinto escenario se restituyó la etiqueta en los cinco equipos y se comprobó el reparto automático. Los demás servicios del clúster permanecieron activos.

## Resultados de los cinco escenarios

![Figura 7. Tiempo de extremo a extremo en milisegundos, desde el cliente que ejecutó el ensayo.](diagramas/informe/fig07-resultados-pruebas.png)

Figura 7. Tiempo de extremo a extremo en milisegundos, desde el cliente que ejecutó el ensayo. [Archivo de draw.io](diagramas/informe/fig07-resultados-pruebas.drawio)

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

## Verificación de la infraestructura

![Figura 8. Cada grupo de comprobaciones usa un origen, una ruta y un criterio diferentes.](diagramas/informe/fig11-verificacion.png)

Figura 8. Cada grupo de comprobaciones usa un origen, una ruta y un criterio diferentes. [Archivo de draw.io](diagramas/informe/fig11-verificacion.drawio)

Tras la migración se probaron desde cada VPS las direcciones .21, .22, .23 y .24 del NodePort 30080. Las veinte consultas devolvieron 200. Los alias duplican puntos de acceso, por lo que se trata de cuatro direcciones en dos equipos.

En la prueba del panel se seleccionaron por separado los cinco destinos de /web. Se obtuvo una respuesta correcta en cada uno. Después de restaurar el reparto, cinco solicitudes sucesivas llegaron a cinco orígenes distintos.

Los 20 accesos internos, las cinco selecciones del panel y los 15 GET con un único pod son conjuntos independientes. Solo el último se usa para el análisis de tiempos.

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

El sexto servidor permite separar la entrada de respaldo del clúster. La continuidad de lectura exige que también estén disponibles la red privada y una copia de los datos.

## Pruebas de continuidad de WordPress

![Pruebas de continuidad de WordPress](diagramas/informe/fig14-ensayos-wordpress.png)

[Editar en draw.io](diagramas/informe/fig14-ensayos-wordpress.drawio)

El 12 de diciembre de 2026 se retiró el pod de WordPress de debian-ivan. Las otras cuatro VPS atendieron 10 de 10 solicitudes externas con HTTP 200. La imagen estática también respondió 200. Al reponer el pod quedaron cinco réplicas listas.

Una primera prueba durante el despliegue devolvió un 502. Se añadieron comprobaciones de salud en Apache y se excluyó Huallpa del balanceador secundario.

Se detuvo solo MariaDB en Huallpa. Con curl --resolve se dirigió el mismo dominio a Cortez2 desde el cliente. Las 5 de 5 lecturas HTTPS devolvieron HTTP 200, la entrada «Kubernetes en 5 nodos» y X-WordPress-DB con valor respaldo. El logotipo respondió 200 por separado.

X-WordPress-Node identificó, en orden, a Bedoya, Ivan, Shadu, Vilca y Bedoya. Tras reiniciar la primaria se verificaron cinco pods listos, ambos hilos de replicación activos y un retraso de 0 s en ese instante.

Quedan pendientes la conmutación automática en No-IP y la prueba con Huallpa apagada. El respaldo depende de Vilca, puede tener retraso y las subidas locales no se comparten. El ensayo de nginx (15/15) se midió por separado.
