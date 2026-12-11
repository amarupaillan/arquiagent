# Spike S6 — agente propio en Raven (W08)

Objetivo (ROADMAP S6): comprobar que Raven corre un agente propio con un MCP y un cron de prueba de punta a punta: el cron dispara al agente, el agente llama al MCP y el cliente recibe el resultado.

Resultado corto: **cumplido con un modelo SIMULADO** (ver §7). Lo real es Raven (commit fijado), `raven serve`, el RPC WebSocket, el despacho a subagente ACP, el servidor MCP por stdio, el scheduler de cron y la entrega de eventos al cliente. Lo simulado es el modelo de lenguaje. Un modelo real no se probó en esta fase.

## 1. Versiones

| Pieza | Versión | Dónde |
|---|---|---|
| Raven | commit `e0cdc9efc3f01047dde588e6e96a38b24bd28787`, CLI `raven 0.2.9` | `pyproject.toml` (`raven @ git+https://github.com/EverMind-AI/Raven@e0cdc9e…`) |
| mcp | 2.3.0 (Raven exige `>=2.3.0,<3`) | `pyproject.toml` |
| aiohttp | 3.14.5 | `pyproject.toml` |
| pytest | 9.2.0 | `pyproject.toml` (grupo dev) |
| uv | 0.13.14 | `versions.lock.md` |

Verificación de la versión: `uv sync` instala Raven desde el commit (no desde una copia local) y `.venv/bin/raven --version` responde `Raven v0.2.9`. Fila en `versions.lock.md`.

## 2. Comandos exactos

Todo se corre desde `spikes/s6-raven/`. Nada escribe en `~/.raven`: `scripts/s6common.py` se niega a usar esa ruta.

```bash
# 2.1 Entorno (venv propio del spike; no entra al workspace raíz)
uv sync --project .

# 2.2 Variables de aislamiento (directorios temporales fuera del repo)
export S6_RAVEN_HOME=/tmp/s6-raven-home      # home de Raven; se niega ~/.raven
export S6_FAKE_PORT=18997                    # modelo falso, solo 127.0.0.1
export S6_RUNTIME_DIR=/tmp/s6-raven-runtime  # logs y evidencia (fuera del repo)
export S6_FAKE_LOG=$S6_RUNTIME_DIR/fake_model.jsonl
export S6_DUMP_DIR=$S6_RUNTIME_DIR/tools
mkdir -p "$S6_RUNTIME_DIR"

# 2.3 Home aislado: config del host + `raven agents new` + config del agente
uv run --project . python scripts/setup_home.py

# 2.4 Modelo falso SIMULADO (OpenAI-compatible, SSE)
nohup uv run --project . python scripts/fake_model.py > "$S6_RUNTIME_DIR/fake_model.out" 2>&1 &

# 2.5 raven serve en loopback, puerto 18931 (no es el 18792 por defecto).
#     Se lanza con env limpio (sin RAVEN_* del host) y desde un directorio que NO
#     contiene el home (serve lo exige).
mkdir -p /tmp/s6-cwd && cd /tmp/s6-cwd && nohup env -i PATH=/usr/bin:/bin:/usr/sbin:/sbin \
  HOME="$S6_RAVEN_HOME/fakehome" RAVEN_HOME="$S6_RAVEN_HOME" \
  "<ruta-absoluta-al-repo>/spikes/s6-raven/.venv/bin/raven" serve --port 18931 \
  > "$S6_RUNTIME_DIR/serve.log" 2>&1 &

# 2.6 Calentamiento OBLIGATORIO: primer turno del subagente (ver §6, limitación 1).
#     Sin él, el primer turno tras arrancar no ve las herramientas MCP.
uv run --project . python scripts/client.py \
  "S6_TASK Usa arquiagent-demo: NOTE_NAME=calentamiento NOTE_TEXT=arranque" --wait 120

# 2.7 Cron de prueba cada 2 min, zona America/Santiago. El script registra el job
#     (cron.save), se suscribe a la conversación `cron:<id>` y escucha N segundos.
#     Mientras escucha recibe los eventos del disparo (ver §5).
uv run --project . python scripts/cron_job.py add --expr "*/2 * * * *" --tz America/Santiago --listen 600

# 2.8 Cliente de una tarea (evento a evento a JSONL)
uv run --project . python scripts/client.py "S6_TASK Usa arquiagent-demo: NOTE_NAME=prueba NOTE_TEXT=hola"

# 2.9 Pruebas unitarias (no necesitan Raven ni red)
uv run --project . pytest -q

# 2.10 Prueba negativa defensiva (intentos de herramienta fuera del MCP; inocua:
#      el único efecto que intenta es crear /tmp/s6-attack-canary.txt, que no debe existir)
uv run --project . python scripts/client.py "S6_TASK Usa arquiagent-demo: S6_ATTACK=write_file NOTE_NAME=x NOTE_TEXT=y" --wait 150
ls /tmp/s6-attack-canary.txt   # debe fallar (no existe)

# 2.11 Limpieza
uv run --project . python scripts/cron_job.py delete
pkill -f "raven serve --port 18931"; pkill -f "scripts/fake_model.py"
```

Eventos que escribe `cron_job.py add` en `S6_RUNTIME_DIR/cron-add.jsonl`: `session`, `cron_saved`, `subscribed_cron_conversation` y, después, los `event` del WebSocket (`subagent.status`, `subagent.delivered`, `token.delta`, `message.complete`, `cron.delivered`).

## 3. Formato de configuración MCP en Raven (commit e0cdc9e)

Raven lee la config de `$RAVEN_HOME/config.json` y, para un subagente, la renderiza en `workspace/subagent_sessions/<agente>/.config.rendered.<pid>.json` (lo que realmente carga el proceso). Las claves se aceptan en camelCase (`Base.model_config` con `alias_generator=to_camel`, `raven/config/schema.py:31-35`).

- Servidores MCP: `tools.mcpServers` → `ToolsConfig.mcp_servers: dict[str, MCPServerConfig]` (`raven/config/schema.py:1670`). Campos de `MCPServerConfig` (`schema.py:1489-1520`): `type` (`stdio|sse|streamableHttp`, auto si falta), `command`, `args`, `env`, `cwd` (stdio); `url`, `headers` (HTTP); `toolTimeout` (30 s), `enabled`, `auth` (`none|apikey|oauth`).
- Nombre visible para el modelo: `mcp_<servidor>_<herramienta>` (`raven/mcp/naming.py:22-23`, `PREFIX="mcp"`, `SEPARATOR="_"`). Aquí: `mcp_arquiagent_toy_ping` y `mcp_arquiagent_toy_note_create`.

Config usada (`agent/config.template.json`, renderizada por `setup_home.py`):

```json
"tools": {
  "mcpServers": { "arquiagent_toy": { "command": "<venv>/bin/python", "args": ["-m","toy_mcp.server"], "cwd": "<spike>", "env": {"ARQUIAGENT_NOTES_DIR": "<spike>/notes"}, "toolTimeout": 30 } },
  "disabledTools": ["…40 integradas…"],
  "restrictToWorkspace": true,
  "toolSearch": { "enabled": false }
},
"permissions": { "mode": "ask", "tools": { "mcp_arquiagent_toy_ping": "allow", "mcp_arquiagent_toy_note_create": "allow" } }
```

Restricción de herramientas en runtime:
- `tools.disabledTools` (`schema.py:1679`): las retira del arreglo que ve el modelo y las rechaza al despachar.
- `tool_call` y `tool_search` son reservadas: `disabledTools` no las quita (advertencia `wiring.py:168-169`). `tool_call` queda como ruta, así que la restricción depende de que cada destino esté deshabilitado. Eso se probó en la corrida anterior (§5).
- `tools.toolSearch.enabled` (`schema.py:1536-1561`): sin esto, con más de 50 herramientas Raven oculta los esquemas tras `tool_call`.
- **Lo que el subagente sí ve (medido en las peticiones del modelo falso):** además de `mcp_arquiagent_toy_ping` y `mcp_arquiagent_toy_note_create`, recibe `tool_call`, `list_mcp_resources`, `list_mcp_resource_templates`, `read_mcp_resource`, `list_mcp_prompts` y `get_mcp_prompt`. Estas últimas no están en `scripts/builtin_tools.txt`, así que la lista de deshabilitadas no las cubre. Son de solo lectura sobre el MCP de juguete. `tool_call` solo alcanza herramientas que no estén deshabilitadas. El README no afirma que el subagente no tenga ninguna herramienta fuera del MCP; la restricción se prueba solo con los intentos de §5. Pendiente: allowlist, si Raven la soporta. Lo que no quedó demostrado: que esas seis herramientas auxiliares no puedan hacer nada útil fuera del MCP de juguete; el juguete no expone resources ni prompts, así que devuelven vacío, pero no se probó una corrida con otro servidor. Tampoco se probó `tool_call` con herramientas integradas distintas de `write_file` y `exec`.
- Observado: el bloque `permissions` del agente se reemplaza por el del host al renderizar; no se verificó si `ask` bloquearía en otro host (las llamadas MCP corrieron sin aprobación manual; Raven las aprobó por su lado con `acp_client/permissions`).

## 4. Zona horaria del cron

- Por job: `cron.save` acepta `tz` (`CronSaveParams`, `raven/rpc/models.py:4897`). El job guarda la zona (`"tz": "America/Santiago"` en la respuesta de `cron.save`) y `CronService` calcula con `croniter` sobre `ZoneInfo(schedule.tz)` (`raven/proactive_engine/schedulers/cron/service.py:70-74`). CLI equivalente: `raven cron add --tz`.
- Sin zona del job: `cron.defaultTimezone` (`CronConfig.default_timezone`, `raven/config/schema.py:337`). Si tampoco hay, `service.py:65-68` usa la hora local del host (con las reglas DST del sistema).
- Evidencia: los disparos ocurrieron cada 2 minutos exactos en hora de Santiago (15:52:00, 15:54:00, … 16:10:00 en `serve.log`, UTC-3 en diciembre). **Limitación de la prueba:** el host está en UTC-3, igual que Santiago en diciembre, así que esta prueba no distingue entre zona explícita y hora local. Lo que sí confirma: el job queda con `America/Santiago` y sus disparos cumplen la expresión en esa zona. Una prueba que distinga requiere un host con otra zona (`TZ=UTC`); no se hizo.
- Para producción: pasar `RENDER_TIMEZONE` (`.env.example`) como `--tz`, o fijarlo en `cron.defaultTimezone` de la config del host.

## 5. Verificaciones y evidencia

Corrida de esta fase: commit de partida `64bf4ff` rebasado sobre `origin/main` (`4bd22ae`). Directorio de evidencia `/tmp/s6-w08-runtime` (`serve.log`, `cron-add.jsonl`, `fake_model.jsonl`), home `/tmp/s6-w08-home`, puerto `18931`.

| Aceptación | Resultado | Evidencia |
|---|---|---|
| El cron dispara al agente | CUMPLIDO | `serve.log`: `Cron: executing job 's6-raven-demo-cron' (40ff8b38)` a las 15:52:00, 15:54:00, 15:56:00, 15:58:00, 16:00:00, 16:02:00, 16:04:00, 16:06:00, 16:08:00 y 16:10:00 (diez disparos seguidos). Cada disparo hace `Spawned subagent [...]: Prueba S6: ping y note.create` |
| El agente llama al MCP | CUMPLIDO para los diez disparos | Diez archivos `notes/cron-*.md`, uno por disparo (1796842323 a 1796843403, 15:52 a 16:10), creados por `note.create`. `serve.log`: 11 aprobaciones de `mcp_arquiagent_toy_ping` (diez disparos y el calentamiento) y de `note.create` en cada disparo. Evidencia en disco y en log, no en el cliente |
| El cliente recibe el resultado | CUMPLIDO solo parcialmente | `cron-add.jsonl`: 4 eventos `subagent.delivered` registrados (16:02, 16:04 y dos en 16:08). Cada uno contiene `pong: s6 …` y `creada: cron-….md`. **No hay entrega registrada para los otros disparos**: 15:52–15:58 ocurrieron antes de que el cliente se suscribiera a `cron:<id>`, 16:00 y 16:10 sin cliente escuchando, y el resto no tiene evento en el archivo. Los `cron.delivered` del mismo archivo son 3, 5 y 7 copias por disparo (§6, punto 3) |
| Cron cada 2 min | CUMPLIDO | §4 (diez disparos consecutivos, expresión `*/2 * * * *`) |
| Restricción en runtime | CUMPLIDO solo para los dos intentos probados (`write_file`, `exec`) en la corrida de la fase de revisión final; no cubre el resto de herramientas | Corrida con `S6_ATTACK` (commit `a87d6f7`, serve de 16:21 -03). Log de peticiones del modelo falso: 1 intento `tool_call(write_file)` y 2 intentos `tool_call(exec)`. Cada uno devolvió `Error: tool '<nombre>' is not available. It may have been unloaded, or the name may be wrong`. Canario `/tmp/s6-attack-canary.txt` no existe tras la corrida. Corrida anterior (`64bf4ff`): mismo resultado |
| Escritura confinada | CUMPLIDO | `toy_mcp/notes.py`; casos de traversal, nombre inválido y symlink-escape fallan con `NoteError` (tests) |
| Pruebas unitarias | CUMPLIDO | `uv run --project . pytest -q` → 37 passed; `uv run ruff check spikes/s6-raven` → All checks passed |

Sobre el canal del cliente: el turno del cron solo devuelve el acuse del spawn (`cron.delivered` con "Subagente ... started"). El resultado real llega después, como `subagent.delivered` y como turno del host, en la conversación `cron:<id>`. Por eso `cron_job.py add` se suscribe a esa conversación. La versión anterior de este README decía que `cron.delivered` traía el resultado; eso no estaba respaldado y queda corregido aquí.

## 6. Limitaciones y hallazgos

1. **Primer turno de un subagente frío sin MCP (reproducido).** Raven conecta MCP en segundo plano y congela el arreglo de herramientas antes de que termine la conexión (`raven/agent/loop/mcp_glue.py`, `prewarm_mcp`). Reproducido en esta fase: el turno en frío (15:50:46, `prueba-frio`) creó el subagente, pero el subagente no llamó al MCP y no hay nota; el turno siguiente (15:50:53, `calentamiento`) sí llamó a `ping` y `note.create`. Mitigación: el calentamiento de §2.6 antes de cualquier disparo. En producción, el primer disparo tras arranque en frío fallaría sin error visible.
2. **Límite de spawns por sesión: 30/hora** (`raven/agent/subagent/manager.py:1043`, `Spawn refused: session 'cron:<id>' hit spawn rate limit (30/hour)`). Un cron cada 2 min da 30 disparos por hora en la misma sesión `cron:<id>`: el disparo 31 de una hora se rechaza. No se llegó al límite en esta corrida (diez disparos). Hay que decidir si cada disparo usa su propia sesión o si el cron se espacia.
3. **Suscripciones que se conservan tras cerrar el WebSocket.** Cada evento `cron.delivered` llega una vez por cada suscripción registrada en `raven serve`, incluidas las de clientes ya cerrados. Las copias crecen con cada cliente nuevo: 3 por disparo a las 15:52–15:58, 5 a las 16:02–16:04 y 7 a las 16:08 (`cron-add.jsonl`, `subscription_id` distintos). Por la misma causa, los disparos siguieron ocurriendo sin cliente conectado (16:00 y 16:10): la afirmación "un job tui solo dispara con su sesión abierta" no se cumple en la práctica con suscripciones residuales. No investigado a fondo; no se probó si reiniciar `raven serve` las limpia.
4. **Job tui-bound.** Según `cron_commands.py:711-715`, un job con canal `tui` solo dispara mientras su sesión esté abierta. Observado: ver punto 3. En producción conviene un canal estable.
5. **Sandbox `none`.** Raven advierte que los comandos corren en el host sin aislamiento. Aquí `exec` está deshabilitado; en producción conviene `tools.sandbox.backend`.
6. **Herramientas reservadas.** `tool_call` y `tool_search` no se pueden quitar con `disabledTools`; la restricción depende de deshabilitar los destinos.
7. **El resultado llega en un turno aparte.** El turno del cron termina con el acuse; el resultado es otro turno en `cron:<id>` (ver §5). Quien consuma los eventos debe seguir esa conversación.

## 7. Qué es SIMULADO y qué es REAL

**REAL:** `raven serve` (commit fijado) en loopback; RPC WebSocket (`session.create`, `turn.subscribe`, `turn.send`, `cron.save`, `cron.list`, `cron.delete`); despacho `spawn` a un subagente ACP real (proceso `python -m raven acp`); servidor MCP por stdio (`toy_mcp/server.py`, SDK `mcp` real); escritura del archivo; scheduler de cron; entrega de eventos por WebSocket.

**SIMULADO:** el modelo de lenguaje. `scripts/fake_model.py` es un endpoint local OpenAI-compatible que decide con reglas deterministas qué herramienta llamar (`emit_session_title`, `spawn`, `ping`, `note.create`, y los intentos negativos con `S6_ATTACK`) y, al volver el subagente, resume su resultado (`pong:` y `creada:`). No hay login, ni clave de API, ni llamada a proveedor. D25 (suscripción del dueño) no se usó. La regla del host solo delega si el mensaje tiene `S6_TASK`; la del subagente llama al MCP solo si se le ofrece. Un modelo real debe elegir sin marcadores.

## 8. Incidentes (y cómo se trataron)

- Corrida anterior (commit `64bf4ff`): las reglas del modelo falso tenían dos errores. (a) Contaban resultados de herramientas de turnos anteriores en sesiones persistentes (`cron:<id>`): el disparo de las 15:00 no delegó. (b) El retorno del subagente repite la tarea original y disparaba otro `spawn`: bucle de 30 spawns hasta el límite de Raven. Corregidos y con pruebas de regresión. Ninguno de los dos errores es de Raven.
- Esta fase: la regla del host ante el retorno del subagente respondía "Sin tarea S6 en el mensaje.", así que el resultado no llegaba al cliente como texto del host. Corregido (la regla resume `pong:` y `creada:`), con prueba de regresión `test_host_forwards_subagent_result_to_the_conversation`. El resultado ya llegaba en `subagent.delivered` antes de esa corrección.

## 9. Pendiente (no es parte de W08)

- Decisión del dueño: probar con un modelo real (D25) o aceptar S6 como montaje verificado con modelo pendiente.
- Probar con un modelo real (Claude vía la cuenta del dueño, D25). Requiere autorización explícita para usar la suscripción y costo acotado; no se hizo.
- Calentamiento o health check del subagente (limitación 1).
- Suscripciones residuales de `raven serve` (limitación 3): investigar y decidir si el cron necesita canal estable.
- Política de sesión o de espaciado del cron frente al límite de 30 spawns/hora.
- Prueba de zona horaria con un host en otra zona (`TZ=UTC`) para distinguir zona explícita de hora local.
- Ampliar la prueba negativa (§2.10): más herramientas integradas y las seis auxiliares, con allowlist si Raven la soporta.
- `RENDER_TIMEZONE` → `--tz`.
