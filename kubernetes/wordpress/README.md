# Demostración de WordPress en 6 VPS con 5 nodos k0s

La dirección pública es **https://huallpa.sytes.net/wordpress/**. Apache en Huallpa termina HTTPS y reparte las solicitudes por WireGuard a un pod de WordPress en cada nodo k0s. Apache usa el servicio wordpress-local para el pod de Huallpa y el NodePort 30181 para las otras cuatro VPS. La respuesta contiene la cabecera `X-WordPress-Node`, con el nombre de la VPS que atendió la solicitud. La raíz del dominio actualmente redirige a Roundcube.

| VPS | Función | IP privada |
| --- | --- | --- |
| huallpa.sytes.net | Control, WordPress, Apache y MariaDB primaria | 10.203.77.11 |
| vilca.sytes.net | Control, WordPress y enlace a Cortez2 | 10.203.77.12 |
| bedoya.sytes.net | Control y WordPress | 10.203.77.13 |
| debian-ivan | Worker y WordPress | 10.203.77.23 |
| debian-shadu | Worker y WordPress | 10.203.77.24 |

La tabla enumera los cinco miembros de Kubernetes. La sexta VPS se conecta mediante el túnel wp-ha.

## Respaldo instalado en Cortez2

Cortez2 es externo al clúster. Su Apache acepta HTTPS para el mismo nombre y distribuye las solicitudes entre Vilca, Bedoya, Ivan y Shadu a través de Vilca por WireGuard. El sitio de respaldo solo publica la ruta de WordPress. El cambio público de dirección en No-IP sigue pendiente. Antes de activarlo, considera que afecta también al correo y a Roundcube. El certificado copiado en Cortez2 vence el 3 de marzo de 2027. Hay que sincronizarlo al renovar.

La réplica MariaDB 11.8 en Cortez2 es asíncrona y de solo lectura. Al fallar la conexión TCP a la primaria, el código PHP usa el servicio interno wp-db-proxy de Vilca y marca la respuesta con la cabecera X-WordPress-DB. Las escrituras se suspenden. Vilca es una dependencia del camino de respaldo. Los manifiestos presuponen que ya existen los túneles, los procesos de reenvío, las dos bases y los sitios de Apache.

El 12 de diciembre de 2026 se detuvo la base primaria y se dirigieron cinco lecturas HTTPS a Cortez2 con resolución local del dominio. Las cinco mostraron la entrada «Kubernetes en 5 nodos» con HTTP 200 y la cabecera de respaldo. Las cuatro VPS restantes atendieron peticiones. El recurso estático de WordPress también devolvió 200. Tras reanudar la primaria se verificaron los dos procesos de replicación y cero segundos de retraso. Queda pendiente el ensayo con la VPS completa apagada y resolución pública normal.

## Preparación

Desde una sesión administrativa del clúster k0s, comprueba que los cinco nodos estén listos y tengan capacidad para reservar 192 MiB y 100 millicores cada uno. Verifica que el NodePort 30181 esté libre.

```bash
k0s kubectl get nodes -o wide
k0s kubectl describe nodes
k0s kubectl get svc -A
k0s kubectl get storageclass
k0s kubectl apply -f kubernetes/wordpress/namespace.yaml
```

La demo usa una instancia de MariaDB exclusiva en Huallpa, accesible en la red privada por el puerto 3309. Para reproducirla prepara MySQL o MariaDB accesible desde los cinco pods. Crea una base y un usuario exclusivos para WordPress. Para tolerar una falla de infraestructura, usa un servicio con conmutación automática y configura la verificación TLS de acuerdo con el proveedor antes de publicar.

Crea fuera de Git un archivo privado con permisos `0600`, en formato `NOMBRE=valor`. Usa los mismos valores en los cinco pods para conservar la sesión al cambiar de réplica. [Variables de la imagen oficial de WordPress](https://hub.docker.com/_/wordpress)

| Variables requeridas | Contenido |
| --- | --- |
| `WP_PUBLIC_URL` | `https://huallpa.sytes.net/wordpress` sin barra final |
| `WORDPRESS_DB_HOST`, `WORDPRESS_DB_NAME`, `WORDPRESS_DB_USER`, `WORDPRESS_DB_PASSWORD` | Dirección privada y credenciales de la base |
| `WORDPRESS_AUTH_KEY`, `WORDPRESS_SECURE_AUTH_KEY`, `WORDPRESS_LOGGED_IN_KEY`, `WORDPRESS_NONCE_KEY` | Cuatro valores aleatorios distintos |
| `WORDPRESS_AUTH_SALT`, `WORDPRESS_SECURE_AUTH_SALT`, `WORDPRESS_LOGGED_IN_SALT`, `WORDPRESS_NONCE_SALT` | Otros cuatro valores aleatorios distintos |

```bash
k0s kubectl -n wordpress create secret generic wordpress-config \
  --from-env-file=/ruta/privada/wordpress.env --dry-run=client -o yaml |
  k0s kubectl apply --server-side -f -
```

La entrada de prueba utiliza una imagen incluida en WordPress. Las cargas de la biblioteca de medios quedan en discos efímeros por pod. Para compartir archivos subidos, monta un volumen ReadWriteMany en /var/www/html/wordpress/wp-content/uploads antes de utilizar esa función.

## Despliegue

```bash
k0s kubectl label nodes huallpa.sytes.net vilca.sytes.net bedoya.sytes.net \
  debian-ivan debian-shadu wordpress-demo=enabled --overwrite
k0s kubectl apply -k kubernetes/wordpress
k0s kubectl -n wordpress rollout status deployment/wordpress --timeout=5m
k0s kubectl -n wordpress get pods,svc -o wide
k0s kubectl -n wordpress get endpointslices -l kubernetes.io/service-name=wordpress
```

El resultado esperado es **5/5 pods listos en 6 VPS con 5 nodos k0s distintas**. Si una VPS queda fuera, las otras cuatro copias pueden atender. La quinta queda pendiente hasta que vuelva a haber cinco nodos elegibles. Si cambias el Secret, ejecuta `k0s kubectl -n wordpress rollout restart deployment/wordpress`.

## Publicación por el dominio

1. Permite TCP 30181 desde Huallpa por WireGuard en las otras VPS y permite el acceso local al NodePort en Huallpa.
2. Guarda una copia de la configuración de Apache. Sustituye CLUSTER_IP_LOCAL por la IP del servicio wordpress-local que muestra k0s kubectl -n wordpress get svc wordpress-local. Incluye [la plantilla](huallpa-apache.conf.example) dentro del virtual host HTTPS existente. Comprueba que la regla que redirige a Roundcube aplica únicamente a la raíz y coloca el proxy de `/wordpress/` antes de cualquier ruta de proxy general.
3. Comprueba que estén habilitados los módulos `proxy`, `proxy_http`, `proxy_balancer`, `lbmethod_byrequests` y `headers`. Valida con `sudo apache2ctl configtest` y recarga con `sudo systemctl reload apache2`.
4. Limita el acceso a `/wordpress/` a la IP del administrador durante el asistente inicial. Entra por `https://huallpa.sytes.net/wordpress/`, completa la instalación y habilita el acceso público cuando ya esté creada la cuenta de administración. Para la demo usa los enlaces permanentes simples, como `/wordpress/?p=123`.
5. Comprueba que la raíz sigue redirigiendo a Roundcube y que `/wordpress/` llega a WordPress.

## Demostración

1. Abre la entrada «Kubernetes en 5 nodos» y conserva la URL de la entrada y de la imagen que quieras probar.
2. Desde fuera del clúster, consulta cada URL varias veces con `curl -sS -D - -o /dev/null 'https://huallpa.sytes.net/wordpress/RUTA'`. Registra los códigos HTTP y los cinco valores de `X-WordPress-Node` en la respuesta de la entrada. En archivos estáticos consulta `X-WordPress-Route`.
3. En una ventana coordinada, ejecuta el ensayo de abajo para retirar solo el pod de WordPress de una VPS. Sigue consultando la entrada y la imagen durante el cambio. Registra la hora, el código HTTP y el nodo de cada respuesta, incluidos los errores.
4. Confirma que la entrada y la imagen se siguen sirviendo desde los nodos restantes. Restablece la réplica y comprueba que vuelven las cinco antes de repetir con otra VPS. Para medir una caída real de infraestructura, repite las mismas consultas mientras se detiene un worker en una ventana coordinada.

### Retirar una réplica de WordPress

Inicia las consultas externas en otra terminal. Cambia `node` para probar cada VPS por turno. La etiqueta afecta solo a la programación de WordPress.

```bash
(
  set -e
  node=debian-ivan
  pod=$(k0s kubectl -n wordpress get pods -l app=wordpress \
    --field-selector "spec.nodeName=$node" -o jsonpath='{.items[0].metadata.name}')
  test -n "$pod"
  trap 'k0s kubectl label node "$node" wordpress-demo=enabled --overwrite' EXIT
  k0s kubectl label node "$node" wordpress-demo-
  k0s kubectl -n wordpress delete pod "$pod"
  read -r -p 'Pulsa Entrar después de probar la entrada y la imagen: '
)
k0s kubectl -n wordpress rollout status deployment/wordpress --timeout=5m
k0s kubectl -n wordpress get pods -o wide
```

Si se pierde la sesión, vuelve a añadir la etiqueta con `k0s kubectl label node NOMBRE wordpress-demo=enabled --overwrite` y verifica que se recuperan los cinco pods. Conserva respaldos de la base y de los archivos subidos antes de operar con contenido real.
