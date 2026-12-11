# supabase/ · Base de datos, RLS y acceso (W09)

Esquema de ArquiAgent en Postgres (Supabase): migraciones, políticas RLS, buckets de Storage,
semilla de desarrollo, configuración de Auth y las pruebas que demuestran cada permiso.
Fuente del esquema: `docs/DATA_MODEL.md`. Reglas de acceso: `docs/PLAN.md` A1 y A15.

## Contenido

| Ruta | Qué es |
|---|---|
| `migrations/` | Migraciones en orden. Todo el esquema inicial de DATA_MODEL, disparadores, RLS, rol de agente y Storage |
| `seed.sql` | Una organización y un proyecto de ejemplo. Idempotente. Sin datos reales ni secretos |
| `config.toml` | Auth con email y contraseña, registro deshabilitado, contraseña mínima de 12 |
| `tests/` | Pruebas Vitest de cada política (positiva y negativa), disparadores, semilla y tipos |
| `scripts/` | Arranque de PostgreSQL local y generador de tipos TypeScript |

Tipos generados para la web: `apps/web/lib/database.types.ts` (no editar a mano).

## Cómo se verifica

```sh
pnpm --filter @arquiagent/supabase test       # 176 pruebas de permisos e integridad
pnpm --filter @arquiagent/supabase gen:types  # regenera apps/web/lib/database.types.ts
```

Las pruebas arrancan un PostgreSQL 17 embebido (`embedded-postgres`, sin Docker) y aplican
`tests/fixtures/supabase-stub.sql` (simulación de `auth`, `storage` y roles de Supabase; nunca se
aplica a un proyecto real), luego las migraciones y la semilla. Cada prueba corre dentro de una
transacción que se revierte. Las identidades se simulan con `SET ROLE authenticated | anon | agent_role`
y `request.jwt.claims`; nunca con superusuario ni BYPASSRLS.

Entorno usado en W09: MCP `supabase` no disponible y `runner/flags/supabase-ready` ausente, por lo que
no se aplicó nada a un proyecto remoto. Migración verificada solo en local.

## Roles de base de datos

| Rol | Quién lo usa | Notas |
|---|---|---|
| `anon` | Visitantes sin sesión | Sin ningún privilegio en `public`. Nada se lee |
| `authenticated` | Navegador, con sesión de Supabase Auth | Lo que permite RLS según `membership.role` |
| `service_role` | Servidor de Next.js y workers | Tiene BYPASSRLS. Nunca llega al navegador ni a una migración |
| `agent_role` | `arquiagent-mcp` | NOLOGIN, sin superusuario, sin BYPASSRLS. Ver abajo |

## Matriz de permisos (propuesta; pendiente de confirmar con el dueño)

| Acción | viewer | architect | operator | admin |
|---|:-:|:-:|:-:|:-:|
| Leer datos de su organización | sí | sí | sí | sí |
| Crear/editar proyectos | no | no | sí | sí (borrar: solo admin) |
| Crear planos, trazos, intenciones | no | sí | no | sí |
| Aceptar, editar o rechazar propuestas | no | sí | no | sí |
| Aprobar revisiones | no | sí | no | sí |
| Catálogo, assets, presupuesto, cola de render | no | no | sí | sí |
| Ver costos (vistas y `cost_ledger`, `budget`) | no | no | sí | sí |
| Gestionar membresías y organización | no | no | no | sí |

Cambios de rol propio: nadie puede crear, cambiar ni quitar su propia membresía (disparador
`membership_guard_own`). Sin sesión de usuario (migraciones, seed, service_role) el disparador no aplica.

## Inmutabilidad, aprobación y obsolescencia

- `revision`: `doc`, `ops`, `kind`, `seq`, `org_id`, `project_id`, `parent_id`, `based_on`, `created_by`
  y `created_at` no cambian nunca (disparador). `DELETE` y `TRUNCATE` se rechazan, incluso como superusuario.
  Consecuencia: borrar un proyecto con revisiones falla por la cascada. Ver decisiones pendientes.
- Los clientes solo tienen grant de `UPDATE (status)`. `stale` y los campos de aprobación los fija el servidor.
- Aprobar exige `auth.uid()` con rol `architect` o `admin` en la organización de la revisión.
  Un operador recibe 0 filas (su política no ve la fila para aprobar). Un agente no tiene `UPDATE`.
  `approved` es terminal.
- Obsolescencia: al aprobar un `plan` o `survey`, las escenas del mismo proyecto que se basaron en otra
  revisión de ese tipo (la anterior) quedan `stale = true`, y sus `render_job` en `queued` pasan a `stale`.
  Las que están en `running` no cambian.
- Licencia: aprobar una escena exige que cada `nodes[].asset_id` sea un uuid de un `asset` de la misma
  organización con `license` no vacía. `materials` (`"asset:tex_41"`) aún no se valida; ver decisiones.

- Actor de decisión, en INSERT y en UPDATE: una propuesta distinta de `pending` (incluido `superseded`) exige `decided_by = auth.uid()` de architect o admin; `pending` exige `decided_by` y `decided_at` null. Un catálogo `confirmed` exige `confirmed_by = auth.uid()` de architect o admin; un borrador exige `confirmed_by` null. Un service_role o superusuario sin uid no puede marcar `superseded` ni confirmar (pendiente de decidir, ver PR).
- `catalog_item` confirmado es inmutable (disparador). Para cambiarlo se crea otro ítem. Excepción de admin con motivo: pendiente.
- `proposal` decidida (no `pending`) es inmutable (disparador).
- `render_batch.cap_usd` solo sube mientras el lote está en `queued` (disparador). Bajarlo siempre se permite.
- `revision.based_on` apunta a revisiones de la misma organización, proyecto y tipo (disparador al insertar).

## Costos

`authenticated` no tiene grant sobre `proposal.cost_usd`, `agent_task.cost_usd`, `render_job.est_cost_usd`,
`render_job.real_cost_usd`, `render_batch.cap_usd` ni `render_batch.total_cost_usd`. Los operadores y
admins leen esos valores por vistas con `security_barrier` (`proposal_costs`, `agent_task_costs`,
`render_job_costs`, `render_batch_costs`) que filtran por rol. `cost_ledger` y `budget` se filtran con RLS.

Consecuencia para la app: `select *` sobre esas tablas falla con permiso denegado. La app pide columnas explícitas.

### Datos de ejecución (job y agent_task)

`job` y `agent_task` guardan datos que no deben ver todos los miembros: `job.payload`, `job.result`, `job.error`, `agent_task.input`, `agent_task.progress`, `agent_task.raven_session` y `agent_task.cost_usd`.

- `authenticated` tiene grant de columnas solo sobre datos de estado (`job`: id, tipo, estado, intentos, fechas; `agent_task`: id, agente, estado, fechas).
- El detalle se lee por `job_details` y `agent_task_details`: vistas que el dueño `postgres` ejecuta con `security_barrier` y un filtro por rol (`architect`, `operator`, `admin`). Un viewer obtiene 0 filas.
- Pendiente: si `architect` debe leer `job_details.payload` y `job_details.result`. DATA_MODEL no lo fija y pueden contener costos. Hoy sí puede leerlos.
- Se usó la vista en lugar de `security_invoker` a propósito: `security_invoker` exigiría grants de tabla para `authenticated`, que es justo lo que se quita.

## Agente (`agent_role`)

Lee su organización con mínimo privilegio (D36, migración `20261211130000_agent_role_least_privilege.sql`): columnas técnicas de `project` (sin `client_name`, `address` ni `created_by`), `catalog_item` sin `price` ni `confirmed_by`, `cost_ledger` solo con `usd`, y nada de `org`, `stroke`, `source_allowlist`, `agent_task`, `agent_action_log`, `render_batch` ni `render_job`. Detalle en `services/arquiagent-mcp/README.md`. Escribe solo columnas y estados acotados:

- `proposal`: pendiente, `source` `agent:%`. No puede escribir `decided_by`, `decided_at`, `final_ops`, `cost_usd` ni `resulting_revision_id` (sin grant). `idem_key` es única por organización (D38, `20261211130100_proposal_idem_key.sql`).
- `asset`: siempre `provisional = true`; `license` solo `CC0`, `CC-BY-4.0` o `manufacturer`; `storage_path` debe empezar por el uuid de su organización (CHECK en la tabla).
- `catalog_item`: solo borrador, sin `confirmed_by` ni `price`. Confirmar lo hace un architect.
- `job`: solo `cad.import`, `scene.generate`, `scene.preview` y `asset.normalize`, en cola. `attempts` y `max_attempts` no son escribibles; los fija el esquema.
- `agent_action_log`.

Sin `UPDATE` ni `DELETE` en ninguna tabla. Sin `revision`, `membership` ni `budget`. Las referencias de cada fila (proyecto, revisión, asset, lote, `based_on`) deben ser de su misma organización (disparadores).

### Organización del servicio: vínculo por login

La organización **no** sale de `app.org_id` ni de `set_config`: cualquier sesión puede fijar un GUC con `SET`, así que no es frontera de confianza. La organización sale de `private.agent_org_binding(role_name, org_id)`, buscada por `session_user` (el login con el que se conectó el servicio; `SET ROLE` no lo cambia). La tabla no tiene privilegios para ningún rol de app ni de agente. Sin fila para el login, la función devuelve null y no hay filas (falla cerrado).

Este login es la credencial del **proceso** `arquiagent-mcp`, no de cada agente: los agentes nunca lo reciben y se autentican ante el MCP con su propio token (ver "Tokens de agente"). Alta del login, uno por organización, por el operador (fuera de las migraciones; la contraseña vive en el gestor de secretos del servidor, dentro de `AGENT_DATABASE_URL`):

```sql
create role arquiagent_mcp_<org_corto> login password '<secreto del gestor>'
  connection limit 20 in role agent_role;
insert into private.agent_org_binding (role_name, org_id)
values ('arquiagent_mcp_<org_corto>', '<org uuid>');
```

`connection limit 20` acota las conexiones del proceso MCP (no usa pool): una ráfaga no agota las del proyecto de Supabase.

Límites que quedan:
- Quien tenga la contraseña de un login obtiene **su** organización y no puede cambiarla (no escribe la tabla ni cambia de login).
- Un login comprometido compromete su organización: rotar la contraseña y, si hace falta, quitar la fila del vínculo.
- `set_config` sigue concedido como siempre (PostgREST lo usa en `authenticated`). No es frontera y las políticas no lo leen.
- Un proceso de `arquiagent-mcp` sirve una sola organización por login. Multi-organización exige un login (y un proceso) por organización.

### Tokens de agente (D37)

`private.agent_token` (migración `20261211130200_agent_token.sql`) guarda un token por agente: id público, organización, nombre del agente, **solo el SHA-256** del token, creación, vencimiento (a lo más 90 días) y revocación. Un índice único permite un solo token vigente por agente y organización.

- Ningún rol de app ni de agente lee la tabla (RLS activo sin políticas y sin grants).
- `agent_role` solo ejecuta `private.agent_token_check(id, sha256)`: `security definer`, compara el hash en tiempo constante y devuelve agente, organización y estado (`ok`, `revoked`, `expired`, `other_org`). Con hash distinto o id desconocido no devuelve filas. `other_org`: el token es de otra organización que la del login que pregunta.
- `private.agent_token_issue` y `private.agent_token_revoke` solo los ejecuta el dueño de las tablas, desde la CLI de `services/arquiagent-mcp` (`python -m arquiagent_mcp.admin`). El token en claro lo genera la CLI y se muestra una sola vez; la base nunca lo recibe.

## Storage

Buckets privados (`sources`, `exports`, `scenes`, `renders`, `assets`, `snapshots`). Ruta obligatoria:
`<org_uuid>/<...>`. La organización sale del prefijo y se valida contra `membership`.

| Bucket | Lee | Escribe |
|---|---|---|
| sources, exports | miembros | architect, operator, admin (sources y exports) |
| scenes | miembros | architect, admin |
| assets | miembros | operator, admin |
| renders | miembros | nadie (lo escribe el worker de render) |
| snapshots | nadie | nadie (lo escribe el servidor) |

No hay UPDATE ni DELETE para usuarios. La retención (30 días de `snapshots`, últimas 10 escenas) es un
job pendiente, no una política.

## Semilla y usuarios

`seed.sql` crea una organización y un proyecto de ejemplo. La membresía de administración se crea solo si
existe el usuario `admin-ejemplo@ejemplo.invalid` en `auth.users`. Flujo de invitación: el operador invita
desde Auth (API admin con `service_role`, solo en servidor) y vuelve a correr la semilla. Sin
registro abierto (`config.toml`). La interfaz de login es de W11.

## Convenciones y excepciones

- `id uuid`, `org_id`, `created_at` en todas las tablas, salvo: `membership` y `source_allowlist` (PK compuesta),
  `budget` (PK `org_id`), `cost_ledger` y `agent_action_log` (`id bigint`). `render_batch` lleva `created_at`
  aunque DATA_MODEL no lo lista (convención).
- Unidades en milímetros. `check` en todos los campos con dominio cerrado o no vacío.
- Funciones de seguridad: `security definer` con `search_path = ''`, sin `execute` para `public` ni `anon`.
  Ninguna confía en `raw_user_meta_data` ni `raw_app_meta_data`. El rol sale de `membership`.
