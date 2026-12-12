# Alta disponibilidad con Kubernetes

[Panel en vivo en Render](https://so2-proyecto-kubernetes.onrender.com/) · [Probar nginx](https://upt-k0s-control.onrender.com/web) · [Operación y recuperación](operacion/README.md)

Proyecto de Sistemas Operativos II de la Universidad Privada de Tacna. La plataforma utiliza **6 VPS**. Cinco forman el clúster k0s y ejecutan una réplica de WordPress por nodo. Cortez2 funciona como balanceador HTTPS secundario y réplica de MariaDB fuera del clúster.

[Abrir el sitio del proyecto](https://ivanquispehuallpa.github.io/so2-proyecto-kubernetes/)

## Estado de la implementación

| Componente | Implementación real |
| --- | --- |
| Distribución | k0s `v1.37.3+k0s.0` (Kubernetes `v1.37.3`) |
| Plano de control | 3 controladores con etcd: huallpa, vilca y bedoya |
| Trabajadores | debian-ivan y debian-shadu, etiqueta `rol=aplicacion` |
| Red privada | WireGuard `10.203.77.0/24`, malla completa de 5 nodos |
| Red de pods | kube-router, `10.244.0.0/16`, rutas directas por `wg0` |
| Acceso al API | NLLB en cada nodo + HAProxy en debian-ivan |
| WordPress | [Sitio público](https://huallpa.sytes.net/wordpress/) · 5 pods, Apache en Huallpa, respaldo de lectura en Cortez2 vía Vilca |
| nginx | `prod/web`, 4 réplicas de nginx en la última verificación, NodePort 30080 |
| Seguridad | PSA `restricted`, NetworkPolicy de denegación por defecto, PDB |
| Respaldo | `k0s backup` con etcd y PKI; restauración validada en data-dir aislado |

## Cómo funciona el sistema

- [Panel web](demo/) y [servicio de control](operacion/). El agente de vilca consulta el clúster por HTTPS y admite escalado de una a cuatro réplicas y pausa temporal del controlador local.
- [Continuidad web](kubernetes/continuidad/). El DaemonSet web-local mantiene un nginx por nodo, incluidos los tres controladores. Render distribuye las peticiones de /web entre los cinco agentes disponibles. Aislar rutas solo cambia el destino del tráfico durante 30 segundos.
- [Pruebas automáticas](tests/). Ejecuta `node --test tests/panel.test.cjs` desde la raíz del repositorio. Las pruebas usan datos locales.

**Evidencias:** [docs/evidencias.md](docs/evidencias.md) · **Guía de implementación:** [docs/guia-implementacion.md](docs/guia-implementacion.md)

## Entregables

Para el aula virtual, entrega los dos archivos de la primera fila. El [informe técnico](docs/informe-tecnico.md) amplía el procedimiento y reúne los [catorce diagramas de la implementación](docs/diagramas/informe/).

| Documento | Word | PDF |
| --- | --- | --- |
| Alta disponibilidad con Kubernetes | [Word](docs/Alta%20disponibilidad%20con%20Kubernetes.docx) | [PDF](docs/Alta%20disponibilidad%20con%20Kubernetes.pdf) |
| Informe técnico del clúster | [Word](docs/Informe%20tecnico%20del%20cluster%20Kubernetes.docx) | [PDF](docs/Informe%20tecnico%20del%20cluster%20Kubernetes.pdf) |
| Artículo IMRD | [Word](docs/Art%C3%ADculo%20IMRD.docx) | [PDF](docs/Art%C3%ADculo%20IMRD.pdf) |
| Manual de despliegue | [Word](docs/Manual%20de%20despliegue.docx) | [PDF](docs/Manual%20de%20despliegue.pdf) |
| Manual de usuario | [Word](docs/Manual%20de%20usuario.docx) | [PDF](docs/Manual%20de%20usuario.pdf) |

[Presentación en PowerPoint](docs/Presentacion.pptx) · [Biblioteca de 80 PDF](docs/referencias/)

## Archivos técnicos

- [Definición del clúster k0s](kubernetes/k0sctl.yaml): tres controladores, dos trabajadores, NLLB, kube-router en el puerto 8099 y perfil de swap.
- [Aplicación de demostración](kubernetes/demo.yaml): Deployment de cuatro réplicas iniciales, Service NodePort y PodDisruptionBudget.
- [Ejemplo de WordPress](kubernetes/wordpress/README.md). El 12 de diciembre se obtuvieron 10/10 respuestas HTTP 200 al retirar un pod y 5/5 al detener MariaDB primaria y dirigir las lecturas a Cortez2 con resolución local. Quedan pendientes el cambio automático en No-IP y el apagado completo de Huallpa. [Resultados y límites](docs/evidencias.md#pruebas-de-continuidad-de-wordpress).
- [Políticas de seguridad](kubernetes/seguridad/networkpolicy-default-deny.yaml): namespace `prod`, denegación por defecto, DNS y egreso/ingreso mínimos.
- [Infraestructura del diseño previo](infra/): HAProxy y Keepalived de la Unidad II, conservados como referencia.

## Comprobación sin modificar el clúster

```bash
export KUBECONFIG=/root/kubeconfig-ha.yaml
k0s kubectl get nodes -o wide
k0s etcd member-list
k0s kubectl -n continuidad get ds,pods -o wide
k0s kubectl -n prod get deploy,svc,pdb,pods -o wide
curl -s -o /dev/null -w '%{http_code}\n' http://10.203.77.21:30080/
```

El detalle de la preparación de los VPS, la malla WireGuard, las pruebas de fallo y el respaldo está en la [guía de implementación](docs/guia-implementacion.md).

## Diseño previo de la Unidad II

El repositorio conserva el diseño anterior sobre Proxmox, sus diagramas, las estimaciones de costos y el laboratorio de simulación. En los cinco nodos de Kubernetes se sustituyó la VIP L2 por NLLB + HAProxy, kubeadm por k0s y Flannel por kube-router sobre WireGuard.

- [Diagramas](docs/diagramas/) y [presentación del diseño](docs/presentacion/).
- [Configuración de infraestructura](infra/) y [configuración de kubeadm](kubernetes/kubeadm/).
- [Laboratorio con kind](simulacion/).
