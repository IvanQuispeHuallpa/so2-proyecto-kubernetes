# Evidencias de disponibilidad

De las 6 VPS, cinco forman el clúster k0s y ejecutan una réplica de WordPress cada una. Cortez2 aloja el balanceador secundario y una réplica de MariaDB fuera del clúster. [Ver pruebas de WordPress](#pruebas-de-continuidad-de-wordpress)

[Proyecto y documentación](https://ivanquispehuallpa.github.io/so2-proyecto-kubernetes/)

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

## Verificación de la infraestructura

![Figura 1. Cada grupo de comprobaciones usa un origen, una ruta y un criterio diferentes.](diagramas/informe/fig11-verificacion.png)

Figura 1. Cada grupo de comprobaciones usa un origen, una ruta y un criterio diferentes. [Archivo de draw.io](diagramas/informe/fig11-verificacion.drawio)

Tras la migración se probaron desde cada VPS las direcciones .21, .22, .23 y .24 del NodePort 30080. Las veinte consultas devolvieron 200. Los alias duplican puntos de acceso, por lo que se trata de cuatro direcciones en dos equipos.

En la prueba del panel se seleccionaron por separado los cinco destinos de /web. Se obtuvo una respuesta correcta en cada uno. Después de restaurar el reparto, cinco solicitudes sucesivas llegaron a cinco orígenes distintos.

Los 20 accesos internos, las cinco selecciones del panel y los 15 GET con un único pod son conjuntos independientes. Solo el último se usa para el análisis de tiempos.

## Método del ensayo con un único pod

![Figura 2. Las consultas se efectuaron con selección automática del destino después de estabilizar cada turno.](diagramas/informe/fig12-muestreo.png)

Figura 2. Las consultas se efectuaron con selección automática del destino después de estabilizar cada turno. [Archivo de draw.io](diagramas/informe/fig12-muestreo.drawio)

Se habilitó el siguiente servidor antes de retirar los otros cuatro mediante la etiqueta upt-web. Se comprobó que el espacio continuidad contenía un solo pod y que Render declaraba un único enlace disponible. No había un filtro de destino activo en el panel.

En cada turno se enviaron tres solicitudes GET externas. El registro contiene tiempo UTC, nodo previsto, cantidad de pods, código HTTP, origen real, duración en milisegundos e identificador. Se exigió coincidencia entre el nodo previsto y el servidor de la respuesta.

Al cerrar el quinto escenario se restituyó la etiqueta en los cinco equipos y se comprobó el reparto automático. Los demás servicios del clúster permanecieron activos.

## Resultados de los cinco escenarios

![Figura 3. Tiempo de extremo a extremo en milisegundos, desde el cliente que ejecutó el ensayo.](diagramas/informe/fig07-resultados-pruebas.png)

Figura 3. Tiempo de extremo a extremo en milisegundos, desde el cliente que ejecutó el ensayo. [Archivo de draw.io](diagramas/informe/fig07-resultados-pruebas.drawio)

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


## WordPress en 6 VPS

![WordPress en 6 VPS](diagramas/informe/fig13-rutas-wordpress.png)

[Editar en draw.io](diagramas/informe/fig13-rutas-wordpress.drawio)

De las 6 VPS, cinco forman el clúster k0s y ejecutan una réplica de WordPress cada una. Cortez2 aloja el balanceador secundario y una réplica de MariaDB fuera del clúster.

Huallpa, Vilca y Bedoya integran el plano de control y necesitan dos votos para mantener el quórum de etcd. Los trabajadores son debian-ivan y debian-shadu. El Deployment separa los cinco pods mediante antiafinidad y permite ejecutarlos en los controladores.

En https://huallpa.sytes.net/wordpress/ Apache termina HTTPS en Huallpa. Usa wordpress-local para el pod local y el NodePort 30181 por WireGuard para los otros cuatro. La raíz del dominio redirige a Roundcube.

Cortez2 recibe HTTPS y distribuye las lecturas a través de Vilca hacia los cuatro nodos distintos de Huallpa. Si falla la conexión a MariaDB en Huallpa, WordPress usa wp-db-proxy en Vilca para leer la réplica asíncrona de MariaDB 11.8 en Cortez2. Se suspenden las escrituras.

Los resultados corresponden a lecturas externas. El recurso estático se comprobó aparte y no acredita la persistencia de archivos subidos.

## Pruebas de continuidad de WordPress

![Pruebas de continuidad de WordPress](diagramas/informe/fig14-ensayos-wordpress.png)

[Editar en draw.io](diagramas/informe/fig14-ensayos-wordpress.drawio)

El 12 de diciembre de 2026 se retiró el pod de WordPress de debian-ivan. Las otras cuatro VPS atendieron 10 de 10 solicitudes externas con HTTP 200. La imagen estática también respondió 200. Al reponer el pod quedaron cinco réplicas listas.

Una primera prueba durante el despliegue devolvió un 502. Se añadieron comprobaciones de salud en Apache y se excluyó Huallpa del balanceador secundario.

Se detuvo solo MariaDB en Huallpa. Con curl --resolve se dirigió el mismo dominio a Cortez2 desde el cliente. Las 5 de 5 lecturas HTTPS devolvieron HTTP 200, la entrada «Kubernetes en 5 nodos» y X-WordPress-DB con valor respaldo. El logotipo respondió 200 por separado.

X-WordPress-Node identificó, en orden, a Bedoya, Ivan, Shadu, Vilca y Bedoya. Tras reiniciar la primaria se verificaron cinco pods listos, ambos hilos de replicación activos y un retraso de 0 s en ese instante.

Quedan pendientes la conmutación automática en No-IP y la prueba con Huallpa apagada. El respaldo depende de Vilca, puede tener retraso y las subidas locales no se comparten. El ensayo de nginx (15/15) se midió por separado.
