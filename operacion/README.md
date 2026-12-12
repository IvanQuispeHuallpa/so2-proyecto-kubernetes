# Operar el clúster desde Render

Abre [el panel](https://so2-proyecto-kubernetes.onrender.com/) e introduce la clave privada de operador. Usa un gestor de contraseñas y cierra la sesión al terminar. La clave permite actuar sobre producción. Evita mostrarla al compartir pantalla.

El navegador consulta el servicio de Render cada tres segundos. El agente de vilca mide los tres endpoints /readyz, consulta los trabajadores y prod/web por HAProxy y prueba ambos NodePort desde la malla privada. Espera cuatro segundos entre ciclos. Las sondas indican preparación del API, no un recuento directo de votos de etcd. La prueba HTTP es interna.

## Demostración

1. Comprueba tres API listos, dos trabajadores Ready y ambas respuestas HTTP 200.
2. Anota el número inicial de réplicas, cambia a tres si hay cuatro y espera a que se estabilicen. Regresa al valor inicial y comprueba la distribución por trabajador.
3. Con al menos dos réplicas, pausa vilca. El agente programa primero un arranque mediante systemd y verifica el temporizador. Solo después solicita detener k0scontroller. Observa el API y las respuestas HTTP. El arranque se programa para unos 30 segundos después y la preparación puede tardar más.
4. Espera a recuperar tres API listos. Las operaciones permanecen bloqueadas durante unos 100 segundos desde la solicitud.

Si falla la recuperación, entra por SSH en vilca, revisa `systemctl status k0scontroller` y ejecuta `sudo systemctl start k0scontroller`. Verifica la preparación antes de otra intervención. Si se apaga el VPS completo, también se pierde la telemetría. No detengas otro controlador.

## Mantenimiento

El sitio estático publica demo/. El servicio Node ejecuta server.cjs desde operacion/. Solo conserva en memoria el último estado y una orden pendiente con caducidad de 30 segundos. Al reiniciar Render comprueba el resultado en el clúster antes de repetir una orden. El plan gratuito está sujeto a disponibilidad y cuota.

En vilca, upt-agent.service ejecuta /etc/upt-agent/agent.py con permisos de administración. Solo admite escalado de web entre 1 y 4 y pausa de vilca. No abre puertos de entrada. Para desconectar el control remoto usa `sudo systemctl disable --now upt-agent`. Para diagnosticar revisa `journalctl -u upt-agent -n 30`. Las actualizaciones del agente requieren copiar el archivo al servidor y reiniciar la unidad.

Para rotar el acceso genera dos claves aleatorias independientes de 32 bytes o más. Publica únicamente sus huellas SHA-256 en verificadores.json, calculadas sobre el texto exacto sin salto de línea. Guarda la de agente en /etc/upt-agent/token con permisos 600. Entrega la de operador por un canal privado. Protege el acceso a GitHub y Render, ya que ambos intervienen en el control del sistema.

