# Continuidad de nginx en cinco VPS

El DaemonSet web-local ejecuta una instancia en cada nodo con la etiqueta upt-web=enabled. Tolera la reserva de los controladores. El despliegue prod/web mantiene su propio escalado y sus dos entradas NodePort. La prueba de continuidad corresponde a [la nueva ruta pública](https://upt-k0s-control.onrender.com/web).

Cada pod consulta a Render por HTTPS desde su propio nodo y resuelve el dominio mediante el DNS del sistema. Render genera un identificador por petición, selecciona un enlace disponible y espera a que el nginx local responda con ese identificador. Si se pierde un enlace intenta usar otro. El pod carece de credenciales del API de Kubernetes. Los cinco enlaces tienen claves individuales. La ruta pública sirve únicamente la página de prueba de nginx.

## Demostración

Abre el [panel](https://so2-proyecto-kubernetes.onrender.com/), inicia sesión y comprueba 5/5 en Continuidad web. Elige un destino, pulsa **Aislar 4 rutas** y comprueba el nombre de respuesta con **Probar HTTP**. Restaura el reparto o espera 30 segundos. La selección afecta a todos los visitantes de /web durante ese plazo. Las rutas se filtran en Render y las máquinas permanecen encendidas.

Para observar la ubicación desde un controlador:

```sh
k0s kubectl -n continuidad get pods -o wide
k0s kubectl -n continuidad get daemonset web-local
```

## Alcance de la evidencia

En el ensayo registrado se desactivó la selección de cuatro nodos del DaemonSet mediante su etiqueta. En cada turno se verificó que solo quedaba un pod y que Render solo detectaba ese enlace, sin selección manual. Se hicieron tres peticiones externas con identificadores distintos y se restauraron las cinco instancias. [Datos de las 15 peticiones](../../demo/pruebas-continuidad.csv).

El ensayo midió respuestas después de la transición. No midió el intervalo de detección, una caída física de cuatro VPS ni la recuperación con etcd sin mayoría. Un pod ya iniciado necesita conservar su sistema operativo, su red, su DNS y su salida HTTPS. El punto de entrada depende de Render y su cuota. Sin dos controladores no se pueden garantizar cambios en el clúster ni la recreación de pods. La telemetría de prod/web depende del agente de vilca.

## Mantenimiento

Las claves privadas no se incluyen en Git. El Secret web-auth del espacio continuidad contiene una entrada por nombre completo de nodo. El contenedor relay solo monta la entrada correspondiente a su nodo. Cada verificador de operacion/nodos.json es el SHA-256 del texto aleatorio de su clave sin salto de línea. Para rotar claves, coordina la actualización de verificadores y del Secret y reinicia progresivamente el DaemonSet. El ConfigMap web-code contiene nginx.conf y relay.py. Después de modificarlo reinicia el DaemonSet para recargar los procesos.

