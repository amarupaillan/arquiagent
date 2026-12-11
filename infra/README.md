# infra

## App en este Mac (hoy)

```sh
infra/local-app.sh start    # compila y la deja andando en el puerto 3000
infra/local-app.sh stop
infra/local-app.sh status
```

Se abre desde el iPad, en el mismo wifi, con la dirección que muestra `start`. Sigue viva si se cierra la terminal y evita que el Mac se duerma, pero no parte sola después de reiniciarlo. El registro queda en `~/Library/Logs/arquiagent-app.log`.

Necesita `apps/web/.env.local` (dirección y clave pública de Supabase, `AI_PROVIDER=claude-cli`), la CLI `claude` con la sesión del dueño iniciada y `uv sync` hecho en la raíz (exporta el DXF y el PDF).

## Servidor (en pausa, W16)

Docker Compose del VPS (Caddy, Raven, workers, arquiagent-mcp, raven-bridge) y despliegue.
