# Alta disponibilidad con Kubernetes

De las 6 VPS, cinco forman el clúster k0s y ejecutan una réplica de WordPress cada una. Cortez2 aloja el balanceador secundario y una réplica de MariaDB fuera del clúster. [Ver pruebas de WordPress](#pruebas-de-continuidad-de-wordpress)

Artículo IMRD · Sistemas Operativos II · Universidad Privada de Tacna

Arturo Sebastián Cutipa Flores · Carlos Raúl Jimenez Laura · Milagros Shadu Ludeña Bedoya · Cortez Apaza Sebastian Alejandro · Vilca Barrientos Luis Fernando · Quispe Huallpa Ivan

[Portal de entrega](https://ivanquispehuallpa.github.io/so2-proyecto-kubernetes/)

## Resumen

Se evaluó la capacidad de cinco nodos Kubernetes para entregar una página web cuando solo una de sus instancias permanecía disponible. El clúster k0s comprende tres controladores con etcd y dos trabajadores de aplicación. Un DaemonSet ejecutó nginx y un proceso de enlace HTTPS por nodo. Render atendió las peticiones externas sin depender de la selección manual de un servidor.

Se aplicó un diseño descriptivo de caso único con cinco escenarios consecutivos. En cada uno se conservaron un pod y un enlace disponibles, y se realizaron tres peticiones GET después de la estabilización. Se compararon el código HTTP, el origen y el identificador de cada respuesta.

Las 15 respuestas devolvieron HTTP 200 y coincidieron con el servidor esperado. La media fue de 403 ms y la mediana de 388 ms. Cada instancia pudo atender la página por separado. El ensayo excluyó la pérdida física simultánea de cuatro VPS y la medición de interrupciones durante las transiciones.

### Palabras clave

Kubernetes, k0s, disponibilidad web, DaemonSet, tolerancia a fallos, nginx.

### Abstract

A five-node k0s cluster served a stateless web page through independent outbound HTTPS connections. In five successive trials, a single pod remained available and handled three external requests. All 15 requests returned HTTP 200 and matched the expected origin. Median response time was 388 ms. The experiment evaluated individual serving capability after stabilization. It did not measure failover delays or simultaneous failure of four virtual machines.

[Datos del ensayo](https://ivanquispehuallpa.github.io/so2-proyecto-kubernetes/pruebas-continuidad.csv)

[Portal del proyecto](https://ivanquispehuallpa.github.io/so2-proyecto-kubernetes/)

## 1. Introducción

La disponibilidad de una interfaz web y la capacidad de gestionar sus réplicas son propiedades diferentes. En Kubernetes, la entrega de una respuesta puede depender de un proceso ya iniciado, mientras que una operación de escalado requiere modificar el estado deseado. Evaluarlas con el mismo indicador puede ocultar un fallo parcial del sistema.

### Antecedentes

Aqasizade y colaboradores [1] estudian distribuciones de Kubernetes bajo condiciones distintas de ejecución y virtualización. Su comparación ayuda a identificar variables que deben mantenerse constantes. En el presente caso se mantuvieron el software de la página, el servicio externo y la secuencia de petición. El servidor de origen cambió entre escenarios.

Koziolek y Eskandani [2] distinguen el rendimiento del plano de control del rendimiento de datos. Esa distinción fundamenta la elección de dos familias de indicadores. Las consultas /readyz describen la preparación del API. Las peticiones externas miden la respuesta que recibe el cliente de la página.

Abdollahi Vayghan y colaboradores [3] examinan aplicaciones con estado y requisitos de recuperación específicos. Para aislar el problema de enrutamiento, este ensayo emplea una página sin almacenamiento persistente ni sesiones de usuario.

### Pregunta de investigación

¿Puede cada servidor de la arquitectura atender por sí solo una petición externa de la página de continuidad cuando las otras cuatro instancias se retiran, y qué tiempos se observan después de estabilizar la selección?

El criterio primario fue la coincidencia entre servidor previsto y servidor observado en las quince peticiones. El tiempo se trató como una variable descriptiva secundaria.

## 2. Métodos

### Diseño y muestra

Se realizó un estudio de caso sobre cinco VPS Debian conectados mediante WireGuard. Los tres controladores tenían una CPU virtual y cerca de 2 GiB de memoria cada uno. Los dos trabajadores disponían de dos CPU virtuales y 903 MiB de RAM visibles por máquina. Todos registraban kubelet en Kubernetes.

El objeto de estudio fue web-local, un DaemonSet con una instancia por nodo habilitado. Cada pod contenía un nginx sin privilegios y un segundo proceso que iniciaba conexiones HTTPS hacia Render. El Deployment prod/web permaneció operativo y separado del ensayo.

### Variables y trazabilidad

|Variable|Definición operacional|
|---|---|
|Origen previsto|Único nodo que conserva la etiqueta y el pod durante el turno.|
|Origen observado|Nombre devuelto en la cabecera X-UPT-Node.|
|Resultado|HTTP 200 con identificador de petición válido y origen coincidente.|
|Duración|Tiempo transcurrido en el cliente hasta recibir el cuerpo, redondeado a milisegundos.|
|Unidad de análisis|Una petición GET externa completada en el intervalo estable.|

### Tratamiento de datos

Se conservaron las quince observaciones sin eliminar valores extremos. Se calcularon mínimo, máximo, media aritmética y mediana. Las tres peticiones por escenario comparten entorno, por lo que no se asumió independencia estadística ni se calcularon garantías de servicio.

## 2.1. Protocolo y selección del destino

![Figura 1. Las consultas se efectuaron con selección automática del destino después de estabilizar cada turno.](diagramas/informe/fig12-muestreo.png)

Figura 1. Las consultas se efectuaron con selección automática del destino después de estabilizar cada turno. [Archivo de draw.io](diagramas/informe/fig12-muestreo.drawio)

Se habilitó el siguiente servidor antes de retirar los otros cuatro mediante la etiqueta upt-web. Se comprobó que el espacio continuidad contenía un solo pod y que Render declaraba un único enlace disponible. No había un filtro de destino activo en el panel.

En cada turno se enviaron tres solicitudes GET externas. El registro contiene tiempo UTC, nodo previsto, cantidad de pods, código HTTP, origen real, duración en milisegundos e identificador. Se exigió coincidencia entre el nodo previsto y el servidor de la respuesta.

Al cerrar el quinto escenario se restituyó la etiqueta en los cinco equipos y se comprobó el reparto automático. Los demás servicios del clúster permanecieron activos.

## 3. Resultados

![Figura 2. Tiempo de extremo a extremo en milisegundos, desde el cliente que ejecutó el ensayo.](diagramas/informe/fig07-resultados-pruebas.png)

Figura 2. Tiempo de extremo a extremo en milisegundos, desde el cliente que ejecutó el ensayo. [Archivo de draw.io](diagramas/informe/fig07-resultados-pruebas.drawio)

Las 15 solicitudes devolvieron HTTP 200. Cada una produjo un identificador distinto y coincidió con el único origen habilitado. La duración media fue 403 ms y la mediana 388 ms. El mínimo fue 345 ms en bedoya y el máximo 469 ms en debian-ivan.

El ensayo se realizó el 11 de diciembre de 2026 entre las 22:48:33 y las 22:50:05 de Lima. El CSV usa UTC y por ello muestra el día 12. Los intervalos entre turnos incluyen la preparación de cada instancia.

Las mediciones se iniciaron después de cada transición. No cuantifican solicitudes perdidas durante un apagado ni permiten prometer un porcentaje anual de disponibilidad.

[Descargar las 15 mediciones y sus identificadores](https://ivanquispehuallpa.github.io/so2-proyecto-kubernetes/pruebas-continuidad.csv)

## 3.1. Distribución de los tiempos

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

## 4. Discusión

La respuesta desde los tres controladores demuestra que la tolerancia del DaemonSet permitió alojar la página junto a los componentes del plano de control. Los dos servidores de aplicación también atendieron como destinos únicos. La selección automática alcanzó el origen esperado en las quince solicitudes.

### Interpretación frente a la literatura

En [1] se modifican elementos del entorno para estudiar su impacto en el rendimiento. Aquí se mantuvo k0s y variaron los servidores y sus trayectos hasta Render. Los datos describen esta instalación y no permiten ordenar distribuciones de Kubernetes según su rendimiento.

El criterio de separación entre control y tráfico de [2] ayuda a interpretar las observaciones. Un GET correcto refleja la capacidad de un proceso para entregar contenido. Verificar si el clúster admite una escritura durante un fallo requeriría otra operación, observada en el mismo intervalo y con una medición de la mayoría de etcd.

El problema de la persistencia planteado en [3] sigue abierto. La respuesta contiene un identificador efímero. Una aplicación con sesiones de matrícula tendría que demostrar que una operación confirmada antes de un fallo continúa disponible y no se duplica al reintentarla.

### Amenazas a la validez

Las consultas se hicieron por bloques en un orden fijo y con un solo cliente. No se midieron la transición entre destinos, la pérdida de DNS del proveedor, la caída del servicio externo ni el reinicio del proceso superviviente. Un siguiente ensayo debería alternar el orden y mantener tráfico continuo desde dos ubicaciones independientes.

## 5. Conclusiones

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

Se evaluaron dos fallos por separado. La unidad de observación fue una solicitud de lectura. Se comprobó el contenido de la entrada además del código HTTP y se registró el nodo que respondió.

## Pruebas de continuidad de WordPress

![Pruebas de continuidad de WordPress](diagramas/informe/fig14-ensayos-wordpress.png)

[Editar en draw.io](diagramas/informe/fig14-ensayos-wordpress.drawio)

El 12 de diciembre de 2026 se retiró el pod de WordPress de debian-ivan. Las otras cuatro VPS atendieron 10 de 10 solicitudes externas con HTTP 200. La imagen estática también respondió 200. Al reponer el pod quedaron cinco réplicas listas.

Una primera prueba durante el despliegue devolvió un 502. Se añadieron comprobaciones de salud en Apache y se excluyó Huallpa del balanceador secundario.

Se detuvo solo MariaDB en Huallpa. Con curl --resolve se dirigió el mismo dominio a Cortez2 desde el cliente. Las 5 de 5 lecturas HTTPS devolvieron HTTP 200, la entrada «Kubernetes en 5 nodos» y X-WordPress-DB con valor respaldo. El logotipo respondió 200 por separado.

X-WordPress-Node identificó, en orden, a Bedoya, Ivan, Shadu, Vilca y Bedoya. Tras reiniciar la primaria se verificaron cinco pods listos, ambos hilos de replicación activos y un retraso de 0 s en ese instante.

Quedan pendientes la conmutación automática en No-IP y la prueba con Huallpa apagada. El respaldo depende de Vilca, puede tener retraso y las subidas locales no se comparten. El ensayo de nginx (15/15) se midió por separado.
