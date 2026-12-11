# services/arquiagent-mcp

Servidor MCP del dominio (W17, `docs/PLAN.md` A12). Los agentes de Raven leen proyectos, revisiones, catálogo, assets y gasto, y dejan **propuestas pendientes**. No hay herramienta para aprobar, aceptar, publicar ni enviar: eso lo hace una persona desde la app.

## Inventario A12 (19 herramientas, D38)

Estado exacto, fijado por `tests/test_policy.py` contra la tabla de `docs/PLAN.md` y el registro (`policy.A12_INVENTORY`).

| A12 | Estado | Detalle |
|---|---|---|
| `project.list`, `project.get` | implementada | Solo su organización. `project.get` filtra `settings` por lista blanca (D36) |
| `revision.get` | implementada | Documento y operaciones de la revisión (D36) |
| `revision.diff`, `plan.validate` | bloqueada | Espera el puente CLI de plan-core (W31, PR #17). D38 lo fija como puente de Node; D27 impide construir sobre esa rama sin mergear |
| `proposal.create` | implementada | Siempre `pending`; ops validadas contra `packages/ops-schema`; `idem_key` obligatoria (D38) |
| `question.ask` | implementada | Pregunta como propuesta pendiente; `idem_key` opcional |
| `catalog.search`, `catalog.get` | implementada | Sin `price` ni `confirmed_by` (D36) |
| `catalog.draft_create` | implementada | Solo borrador, sin precio ni confirmación (D38) |
| `asset.search` | implementada | Por nombre o tipo, solo de su organización |
| `asset.register` | implementada | El servidor calcula el SHA-256 del archivo; la licencia queda provisional (D39) |
| `scene.generate`, `scene.preview` | implementada | Encolan trabajo para `model-worker` |
| `cad.import` | implementada | `payload.path` debe ser `<organización>/<proyecto>/<archivo>` del agente |
| `render.estimate`, `render.enqueue`, `render.status` | bloqueada | W27: cola de render con topes, aún sin contrato |
| `cost.summary` | implementada | Gasto agregado del mes por fuente |

Nunca se exponen a agentes (D38, `policy.FORBIDDEN_TOOLS`): `cad.export` y `render.dispatch_batch`. No existen a propósito: `revision.approve`, `proposal.accept`, `proposal.reject`, `delivery.publish`, ni herramientas para emitir o revocar tokens.

## Privacidad (D36)

El agente lee el documento de la revisión y campos técnicos del proyecto, solo de su organización:

- `project`: `id, name, phase, settings, created_at`. Nunca `client_name`, `address` ni `created_by` (sin grant). De `settings` salen solo `escala`, `tolerancia_mm`, `capas`, `calibracion` (`p1`, `p2`, `distanceMm`, `distanceUnits`, `mmPerUnit`) y `fondo` (`tipo`, `ancho`, `alto`, `unidad`). `fondo.ruta`, `fondo.nombre` y toda clave nueva quedan fuera hasta agregarla a `policy.PROJECT_SETTINGS_WHITELIST` con su prueba.
- `catalog_item`: todo menos `price` (costo de proveedor) y `confirmed_by`. Tampoco puede insertar `price`.
- `cost_ledger`: solo `usd`, fuente y fecha, para el total mensual de `cost.summary`; sin `provider` ni `ref`.
- Sin lectura de `org`, `stroke`, `source_allowlist`, `agent_task`, `agent_action_log`, `render_batch` ni `render_job`.
- D48 precisa D36: "costos internos" son precios de costo y márgenes de equipos y cotizaciones, y el agente nunca los lee. `project.name` (etiqueta del proyecto) y `cost.summary` (gasto mensual agregado de la plataforma por fuente, sin proveedor ni referencia) sí se leen.

Migración: `supabase/migrations/20261211130000_agent_role_least_privilege.sql`.

## Autenticación de agentes (D37)

- **Un token por agente**: `aqm_<id>_<secreto>`. El id (32 hex) es público y sirve para buscar la fila y auditar; el secreto son 32 bytes aleatorios generados en el servidor. La base guarda solo el SHA-256 del token completo (`private.agent_token`, migración `20261211130200_agent_token.sql`). Vence a lo más a los 90 días, se puede revocar y emitir uno nuevo revoca el anterior del mismo agente.
- **Verificación**: el middleware `TokenAuth` llama a `private.agent_token_check`, que compara el hash en tiempo constante. `agent_role` no puede leer la tabla; solo ejecuta esa función.
- **Identidad**: el token define agente y organización. La organización debe ser la del login de base del servidor (vínculo de W09); si no, 401. Cada llamada audita el nombre del agente del token en `agent_action_log` y las propuestas quedan con `source = agent:<nombre>`.
- **Sesión**: la sesión MCP queda atada al token que la creó; otro token no puede usarla (404).
- **Límite de intentos (D37, D49)**: solo los intentos de adivinar cuentan por IP: 10 tokens desconocidos o malformados de una IP en 5 min la bloquean 15 min (429 con `Retry-After`). Un token real pero vencido, revocado o de otra organización recibe 401, queda en el log y cuenta solo para ese token, con el mismo límite (al décimo fallo, ese token recibe 429 sin consultar la base). Así un agente desactualizado no bloquea a los demás que comparten la IP. Una petición sin token recibe 401 y no cuenta. Todo en memoria del proceso. La IP sale de la conexión; detrás de Caddy, uvicorn usa `X-Forwarded-For` solo si la conexión viene de 127.0.0.1 o ::1.
- **Ráfagas**: las verificaciones van por turnos, 4 a la vez (`VERIFY_CONCURRENCY`), en hilos propios que no les quitan turno a las herramientas. Cada una vuelve a mirar los bloqueos justo antes de consultar la base: una ráfaga concurrente desde una IP, o con un mismo token, consulta la base a lo más 13 veces (10 fallos y 3 en curso) y el resto recibe 429.
- **Registro**: cada fallo queda en el log `arquiagent_mcp.auth` con motivo, IP e id público del token. Nunca el token, el secreto ni el hash. Si la base no responde, 503 sin contar fallo.

### Emitir y revocar tokens (solo en el servidor)

La CLI usa la conexión de administración (dueña de las tablas), que vive solo en el servidor de trabajo y nunca en Raven ni en git:

```sh
export ARQUIAGENT_ADMIN_DATABASE_URL='<conexión de administración>'
uv run python -m arquiagent_mcp.admin issue --org <uuid de la organización> --agent arquiagent-qa
uv run python -m arquiagent_mcp.admin list --org <uuid de la organización>
uv run python -m arquiagent_mcp.admin revoke --id <id del token>
```

`issue` imprime el token una sola vez en stdout (después del commit) y el resto en stderr. Pásalo directo al gestor de secretos del agente en Raven; no lo guardes en archivos ni en el historial. Ningún comando imprime hashes. `--days` acepta de 1 a 90 (por defecto 90): renueva antes del vencimiento.

## Assets (D39)

`asset.register` no recibe `sha256` ni `provisional`. El archivo ya debe estar en `<ARQUIAGENT_MCP_ASSET_DIR>/<organización>/<proyecto>/<archivo>`; el servidor resuelve enlaces, exige que quede dentro de la carpeta de la organización, que sea un archivo regular de a lo más 50 MB (D35), y calcula el SHA-256 leyéndolo. La fila queda `provisional = true` hasta que una persona confirma la licencia en la app; `agent_role` no puede cambiar `provisional` ni `license`. Sin `ARQUIAGENT_MCP_ASSET_DIR`, la herramienta se rechaza.

## Cómo se garantiza el límite

1. **Superficie**: lista cerrada en `src/arquiagent_mcp/tools.py`. `policy.py` prohíbe verbos de decisión en nombres y lista las herramientas prohibidas.
2. **Argumentos**: Pydantic con `extra=forbid` en `AgentService.call`. Ops validadas con `arquiagent_ops.OP_ADAPTER`. Por MCP, FastMCP descarta en silencio los campos no declarados; `test_mcp_path_cannot_smuggle_status_into_a_proposal` prueba que no se aplican.
3. **Base**: cada llamada corre con el login del agente (`agent_role`, RLS de su organización); el mínimo privilegio se prueba en PostgreSQL (`tests/test_permissions_db.py`, `supabase/tests/agent-role.test.ts`).
4. **Idempotencia**: `proposal.create` exige `idem_key`, única por organización (`20261211130100_proposal_idem_key.sql`). El reintento devuelve la misma propuesta (`duplicate: true`) solo si es la misma petición: mismo agente, proyecto, revisión y contenido (ops o pregunta). Con cualquier diferencia se rechaza, así un agente no puede ocupar la clave de otro ni se pierden ops regeneradas. Los trabajos guardan la clave como `<org>:<clave>`.
5. **Auditoría**: toda llamada que llega a validar deja fila en `agent_action_log` (ok, rechazada o error), en transacción propia. Argumentos completos solo si caben en 8 KB.
6. **Errores**: ninguna excepción interna llega al agente; la traza queda en el log del servidor.

## Configuración

| Variable | Dónde | Descripción |
|---|---|---|
| `AGENT_DATABASE_URL` | servidor | Login del servicio (miembro de `agent_role`, vinculado a una organización) |
| `ARQUIAGENT_MCP_HOST`, `ARQUIAGENT_MCP_PORT` | servidor | Por defecto `127.0.0.1:8787`; Caddy expone el puerto |
| `ARQUIAGENT_MCP_ASSET_DIR` | servidor | Área de assets ya descargados (`<org>/<proyecto>/<archivo>`); opcional |
| `ARQUIAGENT_ADMIN_DATABASE_URL` | servidor, solo para la CLI | Conexión de administración para emitir y revocar tokens; no la usa el proceso MCP |
| `ARQUIAGENT_MCP_TOKEN` | Raven, uno por agente | Token en claro del agente; nunca en el servidor MCP ni en git |

Caddy (lo configura W16):

- Si el servidor escucha en 127.0.0.1 (por defecto), el SDK activa la protección contra DNS rebinding y rechaza con 421 un `Host` que no sea local: el proxy debe reenviar el del destino (`reverse_proxy 127.0.0.1:8787 { header_up Host {upstream_hostport} }`). Si escucha en otra interfaz (por ejemplo `0.0.0.0` dentro de un contenedor), esa protección no se activa; el token sigue siendo obligatorio en cada petición.
- Los intentos de adivinar cuentan por IP. uvicorn toma la IP de `X-Forwarded-For` solo si la conexión viene de una IP de confianza (`FORWARDED_ALLOW_IPS`, por defecto 127.0.0.1). Si Caddy corre en otro contenedor, fija `FORWARDED_ALLOW_IPS` a la IP de Caddy; si no, todos los clientes comparten la IP del proxy y 10 tokens desconocidos o malformados de cualquiera bloquean a todos durante 15 min.

## Comandos

```sh
uv run python -m arquiagent_mcp                              # sirve HTTP (requiere variables)
uv run pytest services/arquiagent-mcp                        # sin DB: las de base se omiten con motivo
ARQUIAGENT_TEST_DATABASE_URL=postgres://postgres@127.0.0.1:5432/postgres \
  uv run pytest services/arquiagent-mcp                      # PostgreSQL 17 con privilegio CREATE ROLE/DATABASE
```

## Limitaciones conocidas

- `revision.diff` y `plan.validate` no están: esperan el puente CLI de plan-core (W31, PR #17). Se agregan en un PR posterior cuando ese puente esté en `main`.
- `render.*` espera a W27. `render.dispatch_batch` no se expone nunca (D38).
- Un proceso sirve una organización (un login de base por organización). Multi-organización exige un proceso por organización.
- El límite de intentos vive en memoria: un reinicio limpia los bloqueos y cada proceso cuenta por separado.
- Un token mal pegado (malformado) sí cuenta por IP (D49): si los agentes comparten IP, 10 peticiones de un agente con su token cortado bloquean a todos 15 min. Reiniciar el proceso limpia los bloqueos. Un proceso local que llame directo a 127.0.0.1 puede elegir con `X-Forwarded-For` la IP con que se le cuenta.
- Sin pool de conexiones: la verificación del token (a lo más 4 a la vez) y cada llamada abren su conexión. Suficiente para el piloto; el login del servicio lleva `connection limit` (ver `supabase/README.md`).
- Sin tope por agente: propuestas, preguntas, borradores, trabajos y sesiones MCP (el SDK acepta hasta 10.000 sesiones en total) no tienen cuota por token.
- `asset.register` no descarga archivos: otro paso (W19) los deja en el área de assets. Tampoco valida el tipo de archivo contra `kind`.
- Referencias de payload de job distintas de `project_id` y `revision_id` (p. ej. `asset_id`) no se validan: el worker las verifica.
- `cad.import`: el alcance por organización se valida al encolar. D40 exige que el worker (W15) también confine la ruta dentro de `<org_id>/`; hoy `cad-worker` resuelve dentro de `CAD_IMPORT_DIR` sin esa subcarpeta.
- Idempotencia de trabajos: compara tipo y proyecto, no el payload. `job.idem_key` es única en toda la base (W15): quien conozca el uuid de la organización y la clave podría ocuparla desde otra organización; el MCP rechaza el reintento sin revelar datos ajenos.
- `catalog.draft_create` exige `source_url` si hay `dims_mm`.
- Nombres de herramienta desconocidos y JSON malformado no llegan al servicio ni quedan en auditoría.
- `proposal.create` valida el esquema de cada op, no su coherencia con el plano (eso lo valida plan-core al aplicar).
