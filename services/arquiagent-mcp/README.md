# services/arquiagent-mcp

Servidor MCP del dominio (W17, `docs/PLAN.md` A12). Los agentes de Raven leen proyectos, revisiones y catálogo, y dejan **propuestas pendientes**. No existe ninguna herramienta para aprobar, aceptar, publicar ni enviar: eso lo hace una persona desde la app.

## Herramientas

| Herramienta | Efecto | Notas |
|---|---|---|
| `project.list`, `project.get` | Lectura | Solo la organización del login |
| `revision.get` | Lectura | Documento y operaciones |
| `cost.summary` | Lectura | Gasto del mes por fuente |
| `catalog.search`, `catalog.get` | Lectura | |
| `proposal.create` | Escribe **pendiente** | `source = agent:<nombre>`; el estado lo fija la base |
| `question.ask` | Escribe **pendiente** | Pregunta al arquitecto como propuesta con `question` |
| `catalog.draft_create` | Escribe borrador | Sin precio, sin confirmación |
| `asset.register` | Escribe **provisional** | Licencia de lista cerrada: `CC0`, `CC-BY-4.0`, `manufacturer` |
| `cad.import`, `scene.generate`, `scene.preview` | Encola trabajo | Tipos permitidos por `agent_job_insert` |

Pendientes de A12, no implementados aquí: `revision.diff` y `plan.validate` (plan-core es TypeScript), `cad.export` (la política no permite a agentes encolarlo), `asset.search`, `asset.normalize`, `render.*` (W27). `catalog.draft_upsert` quedó como `catalog.draft_create`: la base solo concede INSERT, así que no hay upsert.

**No existen a propósito:** `revision.approve`, `proposal.accept`, `proposal.reject`, `delivery.publish`.

## Cómo se garantiza el límite

1. **Superficie:** el registro es una lista cerrada (`src/arquiagent_mcp/tools.py`). `tests/test_policy.py` fija el conjunto y prohíbe verbos de decisión en los nombres.
2. **Argumentos:** modelos Pydantic con `extra=forbid` en `AgentService.call`. Por MCP, FastMCP descarta en silencio los campos no declarados (no hay rechazo explícito); la prueba `test_mcp_path_cannot_smuggle_status_into_a_proposal` demuestra que no se aplican.
3. **Base:** cada llamada corre con el login del agente (`agent_role`, sin UPDATE/DELETE, RLS por organización). `tests/test_authz_boundary.py` intenta `update revision`, `update proposal`, `insert` de propuesta aceptada, `delete`, `truncate`, `membership`, `budget` y `render.dispatch`; todos fallan.
4. **Auditoría:** cada llamada (ok, rechazada o fallida) deja fila en `agent_action_log`, en transacción propia.
5. **Transporte:** HTTP con token (`Authorization: Bearer`). El servidor guarda solo el SHA-256 del token y compara en tiempo constante. Sin configuración completa, no arranca. Websocket y otros ámbitos sin token se cierran.
6. **Errores:** ninguna excepción interna llega al agente (solo "error interno"); la traza queda en el log del servidor. Argumentos con NUL o anidación excesiva se rechazan antes de tocar la base.
7. **Auditoría de argumentos:** se guardan completos si caben en 8 KB; si no, solo tamaño y claves.

## Configuración

Variables (ver `.env.example`):

| Variable | Dónde | Descripción |
|---|---|---|
| `AGENT_DATABASE_URL` | VPS | Conexión del login del agente (miembro de `agent_role`) |
| `ARQUIAGENT_MCP_TOKEN_SHA256` | VPS | SHA-256 hex del token del cliente |
| `ARQUIAGENT_MCP_AGENT` | VPS | Nombre del agente (`arquiagent-qa`, …) |
| `ARQUIAGENT_MCP_HOST`, `ARQUIAGENT_MCP_PORT` | VPS | Por defecto `127.0.0.1:8787`; Caddy expone el puerto |
| `ARQUIAGENT_MCP_TOKEN` | Raven | Token en claro del cliente (no se guarda en el servidor) |

Generar el hash: `printf '%s' "$TOKEN" | shasum -a 256`.

## Comandos

```sh
uv run python -m arquiagent_mcp                         # sirve en HTTP (requiere variables)
uv run pytest services/arquiagent-mcp                   # sin DB: las de base se omiten con motivo
ARQUIAGENT_TEST_DATABASE_URL=postgres://postgres@127.0.0.1:5432/postgres \
  uv run pytest services/arquiagent-mcp                 # PostgreSQL 17 con privilegio CREATE ROLE/DATABASE
```

## Limitaciones conocidas

- **Lectura más amplia que la intención (requiere decisión, migración de W09, PR #7):** el grant de tabla completa de `agent_role` deja leer `proposal.cost_usd`, `agent_task.input/raven_session/cost_usd`, `render_batch.cap_usd/total_cost_usd`, `render_job.error/settings` y `job.payload/result/error`. Las vistas `*_costs` y `*_details` existen para ocultarlas. No es escalada a decisión; sí exposición. Pendiente: restringir columnas en esa migración.
- **Referencias de job:** solo se verifican `project_id` (visible por RLS) y `payload.revision_id`. `asset_id` y otras referencias del payload no se validan: el worker debe volver a verificarlas.
- **Idempotencia:** la clave se guarda como `<org>:<clave>`. Misma clave en el mismo proyecto y tipo devuelve el trabajo existente; otro proyecto o tipo se rechaza. No compara el payload.
- **Commit ambiguo:** si Postgres confirma y la respuesta se pierde, el agente puede reintentar y duplicar una propuesta. Las propuestas no tienen clave de idempotencia.
- **Sin pool de conexiones:** dos conexiones por llamada (una más si se rechaza). Vigilar límites de conexiones con un agente abusivo.
- **Token:** generar con al menos 32 bytes aleatorios (`python3 -c 'import secrets;print(secrets.token_urlsafe(32))'`). El servidor no limita intentos: el límite de tasa va en Caddy.
- **Auditoría fuera de herramienta:** nombres desconocidos y JSON malformado no llegan al servicio y no quedan en `agent_action_log`. Un login sin organización tampoco puede auditarse y se rechaza sin ejecutar.
- `proposal.create` no valida la forma de `ops` (eso es `ops-schema`/`plan-core`, pendiente); la app valida al aceptar.
- Sin `agent_task`/`raven-bridge` (W18) ni render (W27).
- La prueba de humo HTTP se hizo a mano (401 sin token y con token malo, `initialize` con token); no hay prueba automática de transporte.
