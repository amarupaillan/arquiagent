# services/arquiagent-mcp

Servidor MCP del dominio (W17, `docs/PLAN.md` A12). Los agentes de Raven leen proyectos, revisiones, catálogo, assets y gasto, y dejan **propuestas pendientes**. No hay herramienta para aprobar, aceptar, publicar ni enviar: eso lo hace una persona desde la app.

## Inventario A12 (21 filas)

Estado exacto, también fijado por `tests/test_policy.py` (`A12_INVENTORY`).

| A12 | Estado | Herramienta o motivo |
|---|---|---|
| `project.list`, `project.get` | implementada | `project.list`, `project.get` (sin `client_name` ni `address`) |
| `revision.get` | implementada | `revision.get` |
| `revision.diff` | bloqueada | Diff de documentos depende de la semántica de plan-core (TypeScript); sin contrato Python |
| `plan.validate` | bloqueada | Validaciones de plan-core (TypeScript); requiere exponer un servicio o portarlas |
| `proposal.create` | implementada | Ops validadas contra `packages/ops-schema`; siempre `pending` |
| `question.ask` | implementada | Pregunta como propuesta pendiente con `question` |
| `catalog.search`, `catalog.get` | implementada | |
| `catalog.draft_upsert` | renombrada | `catalog.draft_create`: la base solo concede INSERT, no hay upsert |
| `asset.search` | implementada | Búsqueda por nombre o tipo, solo de la organización |
| `asset.register` | implementada | Provisional, licencia de lista cerrada, `storage_path` `<org>/<proyecto>/<archivo>` |
| `scene.generate`, `scene.preview`, `cad.import` | implementada | Encolan trabajo (tipos permitidos por la política) |
| `cad.export` | bloqueada | La política de jobs de W09 no permite a agentes encolarlo; pregunta pendiente |
| `render.estimate`, `render.enqueue` | bloqueada | W27: sin contrato de cola ni topes; `render_job` no es escribible por agentes |
| `render.dispatch_batch` | bloqueada | Prohibido a agentes (`render.dispatch` no está en la política); lo aprueba una persona |
| `render.status` | bloqueada | W27: lectura de `render_*` retirada por mínimo privilegio; sin contrato |
| `cost.summary` | implementada | Gasto del mes por fuente (solo `cost_ledger.usd`) |

Ninguna de las bloqueadas está en el registro. Las herramientas de decisión **no existen a propósito**: `revision.approve`, `proposal.accept`, `proposal.reject`, `delivery.publish`.

## Permisos efectivos de `agent_role`

Migración `supabase/migrations/20261209120500_agent_role_least_privilege.sql` (W17, archivo nuevo sobre la de W09). Quita la lectura de tabla completa y concede solo columnas:

| Objeto | Lectura del agente |
|---|---|
| `project` | `id, org_id, name, phase, settings, created_at` (sin datos de cliente) |
| `proposal` | todas excepto `cost_usd` |
| `intent` | `id, project_id` |
| `job` | `id, org_id, project_id, type, status, idem_key, created_at` (sin payload, result ni error) |
| `cost_ledger` | `id, org_id, project_id, source, usd, at` (sin provider ni ref) |
| `revision`, `asset`, `catalog_item` | todas las columnas (sin cambio) |
| `org`, `stroke`, `source_allowlist`, `agent_task`, `agent_action_log`, `render_batch`, `render_job` | sin lectura |

Escritura (sin cambio de W09, filtrada por RLS): `proposal` solo pendiente y de agente; `asset` solo provisional con licencia cerrada; `catalog_item` solo borrador sin confirmar; `job` solo tipos permitidos en `queued`; `agent_action_log` solo de su organización. Sin UPDATE ni DELETE en ninguna tabla.

Cobertura: `tests/test_permissions_db.py` (lecturas denegadas y permitidas, inserciones con `provisional=false`, `status=confirmed`, otra organización) y `tests/test_authz_boundary.py`.

## Cómo se garantiza el límite

1. **Superficie:** lista cerrada en `src/arquiagent_mcp/tools.py`. `policy.py` prohíbe verbos de decisión en nombres.
2. **Argumentos:** Pydantic con `extra=forbid` en `AgentService.call`. Ops validadas con `arquiagent_ops.OP_ADAPTER`. Por MCP, FastMCP descarta en silencio los campos no declarados (no hay rechazo explícito); `test_mcp_path_cannot_smuggle_status_into_a_proposal` prueba que no se aplican.
3. **Base:** cada llamada corre con el login del agente; el mínimo privilegio se prueba en PostgreSQL.
4. **Auditoría:** toda llamada que llega a validar deja fila en `agent_action_log` (ok, rechazada, error o `error: internal`), en transacción propia. Args completos solo si caben en 8 KB.
5. **Transporte:** HTTP con token (`Authorization: Bearer`). Solo se guarda el SHA-256; comparación en tiempo constante. Sin configuración completa no arranca. Websocket y otros ámbitos sin token se cierran. `tests/test_http_e2e.py` prueba JSON-RPC real con token válido y 401 sin token o con token incorrecto.
6. **Errores:** ninguna excepción interna llega al agente; la traza queda en el log del servidor.

## Configuración

| Variable | Dónde | Descripción |
|---|---|---|
| `AGENT_DATABASE_URL` | VPS | Login del agente (miembro de `agent_role`) |
| `ARQUIAGENT_MCP_TOKEN_SHA256` | VPS | SHA-256 hex del token del cliente |
| `ARQUIAGENT_MCP_AGENT` | VPS | Nombre del agente (`arquiagent-qa`, …) |
| `ARQUIAGENT_MCP_HOST`, `ARQUIAGENT_MCP_PORT` | VPS | Por defecto `127.0.0.1:8787`; Caddy expone el puerto |
| `ARQUIAGENT_MCP_TOKEN` | Raven | Token en claro del cliente (no se guarda en el servidor) |

Generar el token: `python3 -c 'import secrets;print(secrets.token_urlsafe(32))'`; hash: `printf '%s' "$TOKEN" | shasum -a 256`.

## Comandos

```sh
uv run python -m arquiagent_mcp                              # sirve HTTP (requiere variables)
uv run pytest services/arquiagent-mcp                        # sin DB: las de base se omiten con motivo
ARQUIAGENT_TEST_DATABASE_URL=postgres://postgres@127.0.0.1:5432/postgres \
  uv run pytest services/arquiagent-mcp                      # PostgreSQL 17 con privilegio CREATE ROLE/DATABASE
```

## Preguntas para «Decisiones pendientes»

1. **Exposición de datos de cliente:** ¿un agente externo puede ver `client_name` y `address`? Hoy no (frontera conservadora).
2. **`cad.export` a agentes:** ¿se permite encolarlo? Requiere cambiar la política de jobs (W09).
3. **Herramientas bloqueadas de W27:** contrato de cola de render, topes y si `render.status` puede leer costos.
4. **`revision.diff` y `plan.validate`:** ¿exponer plan-core por servicio o portar la semántica a Python?
5. **Un login por agente o por organización:** hoy un proceso sirve un solo agente.

## Limitaciones conocidas

- Lectura de `revision` completa (incluye `doc`); es el contrato de `revision.get`.
- `asset.register` verifica que el proyecto del `storage_path` exista y sea visible; no verifica que el objeto exista en Storage. Los workers deben verificarlo.
- Referencias de payload de job distintas de `project_id` y `revision_id` (p. ej. `asset_id`) no se validan: el worker las verifica.
- Idempotencia: la clave se guarda como `<org>:<clave>`. Misma clave en el mismo proyecto y tipo devuelve el trabajo existente; otra cosa se rechaza. No compara el payload.
- Commit ambiguo: si Postgres confirma y la respuesta se pierde, el agente puede reintentar y duplicar una propuesta (sin clave de idempotencia en propuestas).
- Sin pool de conexiones: dos conexiones por llamada.
- El servidor no limita intentos de token: el límite de tasa va en Caddy.
- Nombres de herramienta desconocidos y JSON malformado no llegan al servicio ni quedan en auditoría.
- `proposal.create` valida el esquema de cada op, no su coherencia con el plano (eso lo valida plan-core al aplicar).
