# Spike S6 — agente propio en Raven (W08)

Objetivo (ROADMAP S6): comprobar que Raven corre un agente propio con un MCP y un cron de prueba de punta a punta: el cron dispara al agente, el agente llama al MCP y el cliente recibe el resultado.

Resultado corto: **cumplido con un modelo SIMULADO** (ver §4). Lo real es Raven (commit fijado), `raven serve`, el RPC WebSocket, el despacho a subagente ACP, el servidor MCP por stdio, el scheduler de cron y el rechazo de herramientas en runtime.

## 1. Versiones

| Pieza | Versión | Dónde |
|---|---|---|
| Raven | commit `e0cdc9efc3f01047dde588e6e96a38b24bd28787`, CLI `raven 0.2.9` | `pyproject.toml` (`raven @ git+https://github.com/EverMind-AI/Raven@e0cdc9e…`) |
| mcp | 2.3.0 (Raven exige `>=2.3.0,<3`) | `pyproject.toml` |
| aiohttp | 3.14.5 | `pyproject.toml` |
| pytest | 9.2.0 | `pyproject.toml` (grupo dev) |
| uv | 0.13.14 | `versions.lock.md` |

Verificación de la versión: `uv sync` instaló Raven desde el commit (no desde una copia local) y `.venv/bin/raven --version` responde `Raven v0.2.9`. Fila en `versions.lock.md`.

## 2. Comandos exactos

Todo se corre desde `spikes/s6-raven/`. Nada escribe en `~/.raven`.

```bash
# 2.1 Entorno (venv propio del spike; no entra al workspace raíz)
uv sync --project .

# 2.2 Variables de aislamiento (valores temporales fuera del repo)
export S6_RAVEN_HOME=/tmp/s6-raven-home      # home de Raven; se niega ~/.raven
export S6_FAKE_PORT=18997                    # modelo falso, solo 127.0.0.1
export S6_RUNTIME_DIR=/tmp/s6-raven-runtime  # logs y evidencia (fuera del repo)
export S6_FAKE_LOG=$S6_RUNTIME_DIR/fake_model.jsonl
export S6_DUMP_DIR=$S6_RUNTIME_DIR/tools
mkdir -p "$S6_RUNTIME_DIR"

# 2.3 Home aislado: config del host + `raven agents new` + config del agente
uv run --project . python scripts/setup_home.py

# 2.4 Modelo falso SIMULADO (OpenAI-compatible, SSE)
uv run --project . python scripts/fake_model.py > "$S6_RUNTIME_DIR/fake_model.out" 2>&1 &

# 2.5 raven serve en loopback, puerto 18931 (no es el 18792 por defecto).
#     Se lanza con env limpio (sin RAVEN_SUBAGENT ni otras RAVEN_* del host) y
#     desde un directorio que NO contiene el home (serve lo exige).
cd /tmp/s6-cwd && env -i PATH=/usr/bin:/bin:/usr/sbin:/sbin \
  HOME="$S6_RAVEN_HOME/fakehome" RAVEN_HOME="$S6_RAVEN_HOME" \
  "<ruta-absoluta-al-repo>/spikes/s6-raven/.venv/bin/raven" serve --port 18931

# 2.6 Calentamiento: primera conversación del proceso del subagente (ver §6, limitación 1)
uv run --project . python scripts/client.py \
  "S6_TASK Usa arquiagent-demo: NOTE_NAME=calentamiento NOTE_TEXT=arranque" --wait 60

# 2.7 Cron de prueba cada 2 min, zona America/Santiago. Mantiene la sesión abierta
#     mientras dura (un job con canal tui solo dispara con su sesión abierta).
uv run --project . python scripts/cron_job.py add --expr "*/2 * * * *" --tz America/Santiago --listen 400

# 2.8 Cliente de una tarea (evento a evento a JSONL)
uv run --project . python scripts/client.py "S6_TASK Usa arquiagent-demo: NOTE_NAME=prueba NOTE_TEXT=hola"

# 2.9 Limpieza
uv run --project . python scripts/cron_job.py delete
pkill -f "raven serve --port 18931"; pkill -f "scripts/fake_model.py"
```

Pruebas: `uv run --project . pytest -q` → 36 passed (MCP, escritura confinada, validador de config, reglas del modelo falso).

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
- `tool_call` y `tool_search` son reservadas: `disabledTools` no las quita (advertencia `wiring.py:168-169`). `tool_call` queda como ruta, así que la restricción depende de que cada destino esté deshabilitado. Eso se prueba en §5.
- `tools.toolSearch.enabled` (`schema.py:1536-1561`): sin esto, con más de 50 herramientas Raven oculta los esquemas tras `tool_call`.
- Observado: el bloque `permissions` del agente se reemplaza por el del host al renderizar; no se verificó si `ask` bloquearía en otro host (las llamadas MCP corrieron sin aprobación).

## 4. Zona horaria del cron

- Por job: `cron.save` acepta `tz` (`rpc-schema/openrpc.json`), se guarda en el job (`"tz": "America/Santiago"` en la respuesta de `cron.save`), y `CronService` calcula con `croniter` sobre `ZoneInfo(schedule.tz)` (`raven/proactive_engine/schedulers/cron/service.py:70-74`). CLI equivalente: `raven cron add --tz` (`raven/cli/cron_commands.py:673-676`).
- Por defecto: `cron.defaultTimezone` (`CronConfig.default_timezone`, `raven/config/schema.py:329-337`, leído en `raven/config/live.py:242`). Si no hay zona, `service.py:65-68` usa la hora local del host. El host de la prueba está en -03, así que esta prueba no distingue entre zona explícita y hora local; sí confirma que el job queda con `America/Santiago`.
- Evidencia: `_execute_job` ocurrió a las 15:06:00.012 -03:00 (y a las 14:58:02 con el job anterior), ambos en punto cada 2 min, en hora de Santiago (diciembre, UTC-3).
- Para producción: `RENDER_TIMEZONE` (`.env.example`) debe pasar como `--tz`, o fijarse en `cron.defaultTimezone` de la config del host.

## 5. Verificaciones y evidencia

| Aceptación | Resultado | Evidencia |
|---|---|---|
| El cron dispara al agente | CUMPLIDO (con calentamiento previo) | `serve.log`: `Cron: executing job 's6-raven-demo-cron' (8b496e26)` 15:06:00.012; `Spawned subagent [98ba41c5]` 15:06:01.432 |
| El agente llama al MCP | CUMPLIDO | modelo falso: `mcp_arquiagent_toy_ping` y `mcp_arquiagent_toy_note_create` a las 15:06:03; archivo `notes/cron-1796839563.md` con el texto del job |
| El cliente recibe resultado/eventos | CUMPLIDO | `cron.delivered` (texto con el resultado del subagente) y `subagent.status` pending/running/completed en `runtime/cron-add.jsonl` |
| Cron cada 2 min | CUMPLIDO (2 disparos automáticos con nota) | `*/2 * * * *`. Job `a21777a8`: disparo 14:58:02, nota `cron-1796839084.md` (guardada en `/tmp/s6-raven-runtime/discarded-loop/`). Job `8b496e26`: disparo 15:06:00.012, nota `cron-1796839563.md`. Los disparos 15:00 (job `a21777a8`) y 15:02–15:04 no cuentan: fallos del fixture, ver §8. Los disparos 15:08 y 15:10 no se observaron: el job se borró a las 15:07:59 |
| Restricción en runtime | CUMPLIDO | `tool_call(write_file)` → `Error: tool 'write_file' is not available` (15:03:40); `tool_call(exec)` → `Error: tool 'exec' is not available` (15:04:32); canario `/tmp/s6-attack-canary.txt` NO creado. Esquema del subagente sin herramientas integradas (`tools/tools-*.json`) |
| Escritura confinada | CUMPLIDO | `toy_mcp/notes.py`; 12 casos de traversal/nombre inválido y symlink-escape fallan con `NoteError` (tests) |
| Pruebas | CUMPLIDO | `uv run --project . pytest -q` → 36 passed |

Mensaje de denegación: Raven responde con el error genérico `not available. It may have been unloaded, or the name may be wrong`, no con "deshabilitada". Que la causa sea la config está respaldado por el esquema del subagente (sin `exec` ni `write_file`) y porque la herramienta está en la lista de `disabledTools`; no hay un control positivo que la ejecute con la config abierta.

## 6. Limitaciones y hallazgos

1. **Primera conversación de un subagente frío sin MCP.** Raven conecta MCP en segundo plano y congela el arreglo de herramientas antes de que termine la conexión (`raven/agent/loop/mcp_glue.py`, `prewarm_mcp`: "a turn must not inherit this wait"). Se observó en cuatro arranques (14:36, 14:41, 14:43, 14:47, 14:54): la primera conversación solo ve `tool_call`. A partir de la segunda conversación del mismo proceso sí aparecen (14:45, 14:55, 15:06). Mitigación del spike: un turno de calentamiento (§2.6). En producción, el primer disparo tras arranque en frío fallaría sin error visible. Es necesario un calentamiento o un health check que dispare una conversación de prueba.
2. **Límite de spawns por sesión: 30/hora** (`raven/agent/subagent/manager.py:1042`, `Spawn refused: session 'cron:<id>' hit spawn rate limit (30/hour)`). Un cron cada 2 min da 30 disparos por hora en la misma sesión `cron:<id>`: en el límite exacto, el disparo número 31 se rechaza. Hay que decidir si cada disparo usa su propia sesión o si el cron se espacia.
3. **Suscripciones que se conservan tras cerrar el WebSocket.** Un evento `cron.delivered` llegó seis veces al mismo cliente, con seis `subscription_id` de clientes anteriores ya cerrados. Posible fuga de suscripciones en `raven serve`; no investigado a fondo.
4. **Job tui-bound.** Según `cron_commands.py:711-715`, un job con canal `tui` solo dispara mientras su sesión esté abierta; el spike mantiene el WebSocket abierto durante la ventana. En producción conviene un canal estable.
5. **Sandbox `none`.** Raven advierte que los comandos corren en el host sin aislamiento. Aquí `exec` está deshabilitado; en producción conviene `tools.sandbox.backend`.
6. **Herramientas reservadas.** `tool_call` y `tool_search` no se pueden quitar con `disabledTools`; la restricción depende de deshabilitar los destinos.

## 7. Qué es SIMULADO y qué es REAL

**REAL:** `raven serve` (commit fijado) en loopback; RPC WebSocket (`session.create`, `turn.subscribe`, `turn.send`, `cron.save`, `cron.list`, `cron.delete`); despacho `spawn` a un subagente ACP real (proceso `python -m raven acp`); servidor MCP por stdio (`toy_mcp/server.py`, SDK `mcp` real); escritura del archivo; scheduler de cron; rechazo de herramientas en runtime.

**SIMULADO:** el modelo de lenguaje. `scripts/fake_model.py` es un endpoint local OpenAI-compatible que decide con reglas deterministas qué herramienta llamar (`emit_session_title`, `spawn`, `ping`, `note.create`, y los intentos negativos con `S6_ATTACK`). No hay login, ni clave de API, ni llamada a proveedor. D25 (suscripción del dueño) no se usó: no se pidió un login interactivo y la tarea lo permitía con un fixture. La regla del host solo delega si el mensaje tiene `S6_TASK`, y la del subagente llama al MCP solo si se le ofrece. El modelo real debe elegir sin marcadores.

## 8. Incidentes durante la prueba (y cómo se trataron)

- Mis reglas del modelo falso tenían dos errores. (a) Contaban resultados de herramientas de turnos anteriores en sesiones persistentes (`cron:<id>`): el disparo de las 15:00 no delegó. (b) El retorno del subagente repite la tarea original y disparaba otro `spawn`: bucle de 30 spawns hasta el límite de Raven (15:02–15:04). Corregidos y con pruebas de regresión. Las notas del bucle se movieron a `/tmp/s6-raven-runtime/discarded-loop/` y el job de ese bucle se borró a las 15:04:01.
- Ninguno de los dos errores es de Raven: son de la simulación.

## 9. Pendiente para producción (no es parte de W08)

- Calentamiento o health check del subagente (limitación 1).
- Política de sesión o de espaciado del cron frente al límite de 30 spawns/hora.
- Canal estable para jobs de cron en vez de `tui`.
- `RENDER_TIMEZONE` → `--tz`.
