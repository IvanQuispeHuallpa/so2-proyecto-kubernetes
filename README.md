# Alta disponibilidad con Kubernetes

Proyecto de Sistemas Operativos II de la Universidad Privada de Tacna. Los informes describen el diseño de alta disponibilidad, el despliegue y las pruebas previstas.

[Abrir el sitio del proyecto](https://ivanquispehuallpa.github.io/so2-proyecto-kubernetes/)

## Entregables

| Documento | Word | PDF |
| --- | --- | --- |
| Alta disponibilidad con Kubernetes | [Word](docs/Alta%20disponibilidad%20con%20Kubernetes.docx) | [PDF](docs/Alta%20disponibilidad%20con%20Kubernetes.pdf) |
| Artículo IMRD | [Word](docs/Art%C3%ADculo%20IMRD.docx) | [PDF](docs/Art%C3%ADculo%20IMRD.pdf) |
| Manual de despliegue | [Word](docs/Manual%20de%20despliegue.docx) | [PDF](docs/Manual%20de%20despliegue.pdf) |
| Manual de usuario | [Word](docs/Manual%20de%20usuario.docx) | [PDF](docs/Manual%20de%20usuario.pdf) |

[Presentación en PowerPoint](docs/Presentacion.pptx) · [Biblioteca de 80 PDF](docs/referencias/)

[Guía de implementación en cinco VPS](docs/guia-implementacion.md)

## Archivos técnicos

- [Aplicación de demostración](kubernetes/demo.yaml) con dos réplicas y un servicio HTTP.
- [Políticas de seguridad](kubernetes/seguridad/) para el espacio de nombres de aplicaciones.

## Diseño previo de la Unidad II

El repositorio conserva el diseño anterior sobre Proxmox, sus diagramas, las estimaciones de costos y el laboratorio de simulación.

- [Diagramas](docs/diagramas/) y [presentación del diseño](docs/presentacion/).
- [Configuración de infraestructura](infra/) y [configuración de kubeadm](kubernetes/kubeadm/).
- [Laboratorio con kind](simulacion/).
