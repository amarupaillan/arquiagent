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
2. **Argumentos:** modelos Pydantic con `extra=forbid` en el despachador. Por MCP, FastMCP descarta los campos no declarados antes de llegar al manejador; la prueba `test_mcp_path_cannot_smuggle_status_into_a_proposal` demuestra que no se aplican.
3. **Base:** cada llamada corre con el login del agente (`agent_role`, sin UPDATE/DELETE, RLS por organización). `tests/test_authz_boundary.py` intenta `update revision`, `update proposal`, `insert` de propuesta aceptada, `delete`, `truncate`, `membership`, `budget` y `render.dispatch`; todos fallan.
4. **Auditoría:** cada llamada (ok, rechazada o fallida) deja fila en `agent_action_log`, en transacción propia.
5. **Transporte:** HTTP con token (`Authorization: Bearer`). El servidor guarda solo el SHA-256 del token y compara en tiempo constante. Sin configuración completa, no arranca.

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

- Un proceso sirve un solo agente (un login de base por agente, como indica `supabase/README.md`).
- `proposal.create` no valida la forma de `ops` (eso es `ops-schema`/`plan-core`, pendiente); la app valida al aceptar.
- Sin `agent_task`/`raven-bridge` (W18) ni render (W27).
- La prueba de humo HTTP se hizo a mano (401 sin token, `initialize` con token); no hay prueba automática de transporte.
