# infra

## App en este Mac (hoy)

```sh
infra/local-app.sh start    # arma la última versión guardada en git y la deja en el puerto 3000
infra/local-app.sh stop
infra/local-app.sh status
```

Se abre desde el iPad, en el mismo wifi, con la dirección que muestra `start`. Conviene guardar la que termina en `.local`: la de números puede cambiar. Corre como servicio de macOS (launchd): sigue viva si se cierra la terminal o la sesión del agente, vuelve a partir si se cae y evita que el Mac se duerma. No parte sola después de reiniciarlo. El registro queda en `~/Library/Logs/arquiagent-app.log`.

Se sirve desde una copia en `~/.local/share/arquiagent/versions/<commit>-<configuración>`, porque macOS no deja que un servicio lea el Escritorio. Los cambios que se están programando no la tocan: entran cuando se guardan en git y se corre `start` de nuevo. Un cambio en `.env.local` también arma otra copia, sin tocar la que está en uso.

Queda guardada la última versión anterior que anduvo bien. Para volver a ella: `git switch --detach <commit>`, `infra/local-app.sh start` y después `git switch main`. `~/.local/share/arquiagent/started` dice cuáles han andado, de la más antigua a la más nueva.

Necesita `apps/web/.env.local` (dirección y clave pública de Supabase, `AI_PROVIDER=claude-cli`), la CLI `claude` con la sesión del dueño iniciada y tener instalados `node`, `pnpm` y `uv`.

## Demostración en este Mac

```sh
infra/demo.sh            # planos de ejemplo, sin IA
infra/demo.sh --ia       # con la IA de verdad, por la suscripción de este computador
infra/demo.sh --nuevo    # planos de ejemplo como nuevos
```

Se abre en `http://127.0.0.1:3461/planos` y se cierra con Ctrl+C. No usa la base ni las cuentas, y solo responde en este computador.

## Servidor (en pausa, W16)

Docker Compose del VPS (Caddy, Raven, workers, arquiagent-mcp, raven-bridge) y despliegue.

## Respaldo de la base

`infra/backup-db.sh` copia la base real a `~/.local/share/arquiagent/backups/`, la restaura en una base temporal de este Mac y compara los conteos. Solo lee. Pide la dirección del "Session pooler" de Supabase y la contraseña de la base; no guarda ninguna. No incluye los archivos de Storage.
