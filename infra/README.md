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

**Sacarlo:** `infra/backup-db.sh`. Pide la dirección del "Session pooler" de Supabase y la contraseña de la base, y no guarda ninguna. Solo lee. Copia la base a `~/.local/share/arquiagent/backups/`, la restaura en una base temporal de este Mac y compara todas las tablas, fila por fila. Se puede usar la app mientras tanto.

| Archivo | Qué es |
|---|---|
| `.dump` y `.huella` | Respaldo comprobado. Van juntos: guarde los dos |
| `.sin-comprobar` | La copia salió, pero la prueba falló. **No es un respaldo**. Al lado quedan sus huellas (`.huella`, `.piezas`) y los mensajes (`.log`), para comprobarla después |

Tiene datos de clientes: no lo suba a git ni lo mande por correo.

**Volver atrás:** `infra/restore-db.sh <archivo.dump>`. Borra lo hecho después de ese respaldo: antes, cierre la app y saque otro. Muestra qué va a cambiar y pide escribir RESTAURAR. Si algo falla, la base queda como estaba.

- Vuelve los datos de ArquiAgent **y de Levanta**, que comparten la base.
- No toca las cuentas ni los archivos de Storage (fotos), y no deshace migraciones.

**Probar los dos** sin tocar nada real: `infra/test-backup.sh`.
