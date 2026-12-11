# infra

## App en este Mac (hoy)

```sh
infra/local-app.sh start    # arma la última versión guardada en git y la deja en el puerto 3000
infra/local-app.sh stop
infra/local-app.sh status
```

Se abre desde el iPad, en el mismo wifi, con la dirección que muestra `start`. Corre como servicio de macOS (launchd): sigue viva si se cierra la terminal o la sesión del agente, vuelve a partir si se cae y evita que el Mac se duerma. No parte sola después de reiniciarlo. El registro queda en `~/Library/Logs/arquiagent-app.log`.

Se sirve desde una copia en `~/.local/share/arquiagent/versions/<commit>`, porque macOS no deja que un servicio lea el Escritorio. Los cambios que se están programando no la tocan: entran cuando se guardan en git y se corre `start` de nuevo. Queda también la versión anterior.

Necesita `apps/web/.env.local` (dirección y clave pública de Supabase, `AI_PROVIDER=claude-cli`), la CLI `claude` con la sesión del dueño iniciada y tener instalados `node`, `pnpm` y `uv`.

## Servidor (en pausa, W16)

Docker Compose del VPS (Caddy, Raven, workers, arquiagent-mcp, raven-bridge) y despliegue.
