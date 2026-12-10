# Kubernetes de alta disponibilidad en cinco VPS

Proyecto de Sistemas Operativos II de la Universidad Privada de Tacna. El diseño de la Unidad III distribuye tres servidores K3s con etcd y dos agentes. El despliegue y las mediciones en los VPS están pendientes.

[Abrir el sitio del proyecto](https://ivanquispehuallpa.github.io/so2-proyecto-kubernetes/)

## Entregables

| Documento | Word | PDF |
| --- | --- | --- |
| Proyecto técnico | [Word](docs/Proyecto%20t%C3%A9cnico.docx) | [PDF](docs/Proyecto%20t%C3%A9cnico.pdf) |
| Artículo IMRD | [Word](docs/Art%C3%ADculo%20IMRD.docx) | [PDF](docs/Art%C3%ADculo%20IMRD.pdf) |
| Manual de despliegue | [Word](docs/Manual%20de%20despliegue.docx) | [PDF](docs/Manual%20de%20despliegue.pdf) |
| Manual de usuario | [Word](docs/Manual%20de%20usuario.docx) | [PDF](docs/Manual%20de%20usuario.pdf) |

[Presentación en PowerPoint](docs/Presentacion.pptx) · [Biblioteca de 80 PDF](docs/referencias/)

## Archivos técnicos

- [Aplicación de demostración](kubernetes/demo.yaml) con dos réplicas y un servicio HTTP.
- [Políticas de seguridad](kubernetes/seguridad/) para el espacio de nombres de aplicaciones.

## Diseño previo de la Unidad II

El repositorio conserva el diseño anterior sobre Proxmox, sus diagramas, las estimaciones de costos y el laboratorio de simulación.

- [Diagramas](docs/diagramas/) y [presentación del diseño](docs/presentacion/).
- [Configuración de infraestructura](infra/) y [configuración de kubeadm](kubernetes/kubeadm/).
- [Laboratorio con kind](simulacion/).
