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
| `scene.generate`, `scene.preview` | implementada | Encolan trabajo (tipos permitidos por la política) |
| `cad.import` | implementada | Encola trabajo; `payload.path` debe ser `<organización>/<proyecto>/<archivo>` del agente |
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

## Decisiones pendientes

Ninguna cambia lo implementado; cada una exige decisión del dueño antes de cerrar el paquete.

1. **Privacidad:** ¿agentes externos pueden ver `revision.doc` y `project.settings` completos? Pueden contener datos de cliente (CONTEXT regla 7). Hoy `project.get` no devuelve `client_name` ni `address`.
2. **Login por agente:** ¿uno por agente o uno por servicio? Hoy un proceso sirve un agente.
3. **CAD:** `cad.export` a agentes (cambio de política de jobs en W09). Y el worker (W15) debe confinar `payload.path` dentro de la subcarpeta de la organización; hoy `cad_worker` resuelve dentro de `CAD_IMPORT_DIR` sin subcarpeta.
4. **Render (W27):** contrato de cola, topes y si `render.status` puede leer costos.
5. **plan-core:** `revision.diff` y `plan.validate`: exponer por servicio o portar a Python.
6. **A12:** enmendar `catalog.draft_upsert` → `catalog.draft_create` (sin UPDATE no hay upsert), o conceder UPDATE sobre borradores.
7. **Test W09:** aceptar el endurecimiento de `supabase/tests/agent-role.test.ts` (costos ocultos: `proposal.cost_usd`, `render_batch`).
8. **Reloj y exenciones de antigüedad:** `date -u` da 2026-12-09T21:20Z, pero PyPI marca `ruff` 0.17.7 con subida 2026-12-10T16:21Z y `datamodel-code-generator` 0.111.0 con 2026-12-10T01:54Z. Ambas quedan con `exclude-newer-package = { ... = false }`, práctica documentada en LEARNINGS. Decidir: revisar el reloj o fijar versiones anteriores al corte.
9. **Orden de merge:** la rama arrastra #7 (W09) y #14 (W15), abiertos. El PR incluye su diff hasta que se mergeen.
10. **Proveniencia y cadena de suministro:** transitivas de `mcp` (`httpx2`, `httpcore2`, `httpx2-jsfetch`, `truststore`, `pyjwt`, `mcp-types`, `sse-starlette`, `uvicorn`, `starlette`) sin auditoría de publicador. Recomendado `supply-chain-risk-auditor` antes de merge. `httpx2-jsfetch` marcador emscripten sin verificar.
11. **Efectos del lock:** además de `psycopg`, el lock baja `black` 26.12.0 → 26.10.1, `typeguard`, `argcomplete` y `platformdirs`; `mcp` trae ~25 paquetes externos nuevos.

## Limitaciones conocidas

- Lectura de `revision` completa (incluye `doc`); es el contrato de `revision.get`.
- `asset.register` verifica que el proyecto del `storage_path` exista y sea visible; no verifica que el objeto exista en Storage. Los workers deben verificarlo.
- Referencias de payload de job distintas de `project_id` y `revision_id` (p. ej. `asset_id`) no se validan: el worker las verifica.
- `cad.import`: el alcance por organización se valida al encolar; el worker todavía no lo verifica.
- Idempotencia: la clave se guarda como `<org>:<clave>`. Misma clave en el mismo proyecto y tipo devuelve el trabajo existente; otra cosa se rechaza. No compara el payload.
- Commit ambiguo: si Postgres confirma y la respuesta se pierde, el agente puede reintentar y duplicar una propuesta (sin clave de idempotencia en propuestas).
- Sin pool de conexiones: dos conexiones por llamada.
- El servidor no limita intentos de token: el límite de tasa va en Caddy.
- `catalog.draft_create` exige `source_url` si hay `dims_mm`. `asset.register` deja `license` y `sha256` declarados por el agente; quedan provisionales.
- Nombres de herramienta desconocidos y JSON malformado no llegan al servicio ni quedan en auditoría.
- `proposal.create` valida el esquema de cada op, no su coherencia con el plano (eso lo valida plan-core al aplicar).
